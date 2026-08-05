const express = require('express');
const { body, validationResult } = require('express-validator');
const prisma = require('../../lib/prisma');
const { stkPush } = require('../../lib/mpesa');
const router = express.Router();

function handleValidation(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(422).json({ error: errors.array()[0].msg });
    return false;
  }
  return true;
}

/**
 * POST /api/tickets/checkout
 * Reserves nothing yet — creates a pending Order tied to the ticket type,
 * fires the M-Pesa STK push, and lets the callback finalize it. This keeps
 * a failed/abandoned payment from ever consuming real ticket inventory.
 */
router.post(
  '/tickets/checkout',
  [
    body('ticketTypeId').isInt().withMessage('ticketTypeId is required'),
    body('quantity').isInt({ min: 1, max: 20 }).withMessage('quantity must be between 1 and 20'),
    body('buyerName').trim().notEmpty().withMessage('buyerName is required'),
    body('buyerPhone').trim().notEmpty().withMessage('buyerPhone is required'),
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const { ticketTypeId, quantity, buyerName, buyerPhone, buyerEmail } = req.body;

      const ticketType = await prisma.ticketType.findUnique({
        where: { id: Number(ticketTypeId) },
        include: { event: true },
      });
      if (!ticketType || ticketType.event.status !== 'published') {
        return res.status(404).json({ error: 'Ticket type not found' });
      }
      const remaining = ticketType.quantity - ticketType.sold;
      if (remaining < quantity) {
        return res.status(400).json({ error: `Only ${remaining} tickets remaining` });
      }

      const amount = ticketType.price * quantity;

      const order = await prisma.order.create({
        data: {
          type: 'ticket',
          buyerName,
          buyerPhone,
          buyerEmail: buyerEmail || null,
          amount,
          eventId: ticketType.eventId,
          ticketTypeId: ticketType.id,
          ticketQty: quantity,
        },
      });

      const stkRes = await stkPush({
        phone: buyerPhone,
        amount,
        accountReference: `TIX${order.id}`,
        transactionDesc: `${ticketType.event.title}`.slice(0, 13),
      });

      await prisma.order.update({
        where: { id: order.id },
        data: { checkoutRequestId: stkRes.CheckoutRequestID },
      });

      await prisma.mpesaTransaction.create({
        data: {
          merchantRequestId: stkRes.MerchantRequestID,
          checkoutRequestId: stkRes.CheckoutRequestID,
          amount,
          phone: buyerPhone,
        },
      });

      res.status(201).json({
        orderId: order.id,
        checkoutRequestId: stkRes.CheckoutRequestID,
        message: 'Check your phone to complete the M-Pesa payment.',
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/shop/checkout
 * body: { items: [{ productId, quantity }], buyerName, buyerPhone, buyerEmail }
 */
router.post(
  '/shop/checkout',
  [
    body('items').isArray({ min: 1 }).withMessage('items must be a non-empty array'),
    body('buyerName').trim().notEmpty().withMessage('buyerName is required'),
    body('buyerPhone').trim().notEmpty().withMessage('buyerPhone is required'),
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const { items, buyerName, buyerPhone, buyerEmail } = req.body;

      const productIds = items.map((i) => Number(i.productId));
      const products = await prisma.product.findMany({ where: { id: { in: productIds } } });

      let amount = 0;
      const orderItemsData = [];
      for (const item of items) {
        const product = products.find((p) => p.id === Number(item.productId));
        if (!product || product.status !== 'active') {
          return res.status(400).json({ error: `Product ${item.productId} is not available` });
        }
        const qty = Math.max(1, Number(item.quantity) || 1);
        if (product.stock < qty) {
          return res.status(400).json({ error: `${product.name} only has ${product.stock} in stock` });
        }
        amount += product.price * qty;
        orderItemsData.push({
          productId: product.id,
          quantity: qty,
          price: product.price,
          selectedColor: item.color || item.selectedColor || null,
          selectedSize: item.size || item.selectedSize || null,
        });
      }

      const order = await prisma.order.create({
        data: {
          type: 'shop',
          buyerName,
          buyerPhone,
          buyerEmail: buyerEmail || null,
          amount,
          orderItems: { create: orderItemsData },
        },
      });

      const stkRes = await stkPush({
        phone: buyerPhone,
        amount,
        accountReference: `SHOP${order.id}`,
        transactionDesc: 'Ula Misa Shop',
      });

      await prisma.order.update({
        where: { id: order.id },
        data: { checkoutRequestId: stkRes.CheckoutRequestID },
      });

      await prisma.mpesaTransaction.create({
        data: {
          merchantRequestId: stkRes.MerchantRequestID,
          checkoutRequestId: stkRes.CheckoutRequestID,
          amount,
          phone: buyerPhone,
        },
      });

      res.status(201).json({
        orderId: order.id,
        checkoutRequestId: stkRes.CheckoutRequestID,
        message: 'Check your phone to complete the M-Pesa payment.',
      });
    } catch (err) {
      next(err);
    }
  }
);

/** GET /api/orders/:id/status — lets the frontend poll until payment clears. */
router.get('/orders/:id/status', async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: Number(req.params.id) },
      include: { tickets: true },
    });
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json({
      id: order.id,
      status: order.status,
      amount: order.amount,
      mpesaReceipt: order.mpesaReceipt,
      tickets: order.tickets.map((t) => ({ code: t.code, checkedIn: t.checkedIn })),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
