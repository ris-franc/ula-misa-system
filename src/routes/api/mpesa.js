const express = require('express');
const prisma = require('../../lib/prisma');
const { generateTicketCode } = require('../../lib/ticket');
const { sendTicketEmail, sendMerchEmail } = require('../../lib/mailer');
const router = express.Router();

/**
 * POST /api/mpesa/callback
 * Safaricom calls this once the customer accepts/cancels/times-out the STK
 * prompt. This is the single source of truth for marking an order paid —
 * never trust a "success" from the frontend alone.
 */
router.post('/callback', async (req, res) => {
  try {
    const body = req.body && req.body.Body && req.body.Body.stkCallback;
    if (!body) {
      return res.status(400).json({ ResultCode: 1, ResultDesc: 'Invalid callback payload' });
    }

    const { CheckoutRequestID, ResultCode, ResultDesc, CallbackMetadata } = body;

    let mpesaReceipt = null;
    let paidAmount = null;
    if (ResultCode === 0 && CallbackMetadata && Array.isArray(CallbackMetadata.Item)) {
      const find = (name) => CallbackMetadata.Item.find((i) => i.Name === name);
      mpesaReceipt = find('MpesaReceiptNumber') && find('MpesaReceiptNumber').Value;
      paidAmount = find('Amount') && find('Amount').Value;
    }

    const txn = await prisma.mpesaTransaction.findUnique({ where: { checkoutRequestId: CheckoutRequestID } });
    if (!txn) {
      // Nothing we recognize — still acknowledge so Safaricom stops retrying.
      return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    await prisma.mpesaTransaction.update({
      where: { checkoutRequestId: CheckoutRequestID },
      data: {
        status: ResultCode === 0 ? 'success' : 'failed',
        resultCode: ResultCode,
        resultDesc: ResultDesc,
        mpesaReceipt,
        rawCallback: JSON.stringify(req.body),
      },
    });

    const order = await prisma.order.findUnique({
      where: { checkoutRequestId: CheckoutRequestID },
      include: { ticketType: true },
    });
    if (!order) return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });

    if (ResultCode === 0) {
      // Payment succeeded — finalize the order.
      if (order.type === 'ticket' && order.ticketTypeId && order.ticketQty) {
        const codes = [];
        for (let i = 0; i < order.ticketQty; i++) {
          codes.push({
            ticketTypeId: order.ticketTypeId,
            orderId: order.id,
            code: generateTicketCode(),
            buyerName: order.buyerName,
            buyerPhone: order.buyerPhone,
          });
        }
        await prisma.ticket.createMany({ data: codes });
        await prisma.ticketType.update({
          where: { id: order.ticketTypeId },
          data: { sold: { increment: order.ticketQty } },
        });
      }

      if (order.type === 'shop') {
        const items = await prisma.orderItem.findMany({ where: { orderId: order.id } });
        for (const item of items) {
          await prisma.product.update({
            where: { id: item.productId },
            data: { stock: { decrement: item.quantity } },
          });
        }
      }

      const updatedOrder = await prisma.order.update({
        where: { id: order.id },
        data: { status: 'paid', mpesaReceipt },
        include: { event: true, ticketType: true, tickets: true, orderItems: { include: { product: true } } },
      });

      // Dispatch receipt & e-tickets email asynchronously
      try {
        if (updatedOrder.type === 'ticket') {
          await sendTicketEmail(updatedOrder);
        } else if (updatedOrder.type === 'shop') {
          await sendMerchEmail(updatedOrder);
        }
      } catch (emailErr) {
        console.error(`Error sending email for order #${order.id}:`, emailErr.message);
      }
    } else {
      await prisma.order.update({ where: { id: order.id }, data: { status: 'failed' } });
    }

    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } catch (err) {
    console.error('M-Pesa callback error:', err);
    // Still respond 200 so Safaricom doesn't hammer retries while you fix a bug.
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }
});

module.exports = router;
