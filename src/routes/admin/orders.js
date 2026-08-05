const express = require('express');
const prisma = require('../../lib/prisma');
const { generateTicketCode } = require('../../lib/ticket');
const { sendTicketEmail, sendMerchEmail } = require('../../lib/mailer');
const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const { type, status } = req.query;
    const where = {};
    if (type) where.type = type;
    if (status) where.status = status;
    const orders = await prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { orderItems: { include: { product: true } }, tickets: true, event: true, ticketType: true },
    });
    res.render('orders/index', { orders, filters: { type: type || '', status: status || '' } });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: Number(req.params.id) },
      include: { orderItems: { include: { product: true } }, tickets: true, event: true, ticketType: true },
    });
    if (!order) return res.status(404).send('Order not found');
    res.render('orders/show', { order });
  } catch (err) {
    next(err);
  }
});

// POST /admin/orders/:id/mark-paid - Mark order as bought / paid from dashboard & send receipt/tickets
router.post('/:id/mark-paid', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    const { mpesaReceipt, buyerEmail } = req.body;

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { ticketType: true, event: true, orderItems: { include: { product: true } }, tickets: true },
    });

    if (!order) return res.status(404).send('Order not found');

    const receiptRef = mpesaReceipt ? mpesaReceipt.trim() : `MANUAL-${Date.now().toString(36).toUpperCase()}`;
    const updateData = { status: 'paid', mpesaReceipt: receiptRef };
    if (buyerEmail && buyerEmail.trim()) {
      updateData.buyerEmail = buyerEmail.trim();
    }

    // Handle ticket order minting if not already created
    if (order.type === 'ticket' && order.ticketTypeId && order.ticketQty) {
      if (order.tickets.length === 0) {
        const ticketData = [];
        for (let i = 0; i < order.ticketQty; i++) {
          ticketData.push({
            ticketTypeId: order.ticketTypeId,
            orderId: order.id,
            code: generateTicketCode(),
            buyerName: order.buyerName,
            buyerPhone: order.buyerPhone,
          });
        }
        await prisma.ticket.createMany({ data: ticketData });
        await prisma.ticketType.update({
          where: { id: order.ticketTypeId },
          data: { sold: { increment: order.ticketQty } },
        });
      }
    }

    // Handle shop order stock update
    if (order.type === 'shop') {
      for (const item of order.orderItems) {
        await prisma.product.update({
          where: { id: item.productId },
          data: { stock: { decrement: item.quantity } },
        });
      }
    }

    // Update order status
    const updatedOrder = await prisma.order.update({
      where: { id: orderId },
      data: updateData,
      include: { ticketType: true, event: true, orderItems: { include: { product: true } }, tickets: true },
    });

    // Send email receipt / tickets over email
    try {
      if (updatedOrder.type === 'ticket') {
        await sendTicketEmail(updatedOrder);
      } else if (updatedOrder.type === 'shop') {
        await sendMerchEmail(updatedOrder);
      }
    } catch (emailErr) {
      console.error(`Error sending receipt email for order #${orderId}:`, emailErr.message);
    }

    res.redirect(`/admin/orders/${orderId}`);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
