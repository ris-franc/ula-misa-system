const express = require('express');
const prisma = require('../lib/prisma');
const { generateQrDataUrl } = require('../lib/ticket');
const router = express.Router();

// GET /orders/:id/ticket - Printable PDF / Viewable E-Ticket
router.get('/:id/ticket', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { event: true, ticketType: true, tickets: true },
    });

    if (!order) {
      return res.status(404).send('Order not found');
    }

    if (order.type !== 'ticket') {
      return res.redirect(`/orders/${orderId}/receipt`);
    }

    // Generate QR codes for each ticket
    const ticketsWithQr = [];
    for (const t of order.tickets) {
      const qrDataUrl = await generateQrDataUrl(t.code);
      ticketsWithQr.push({
        ...t,
        qrDataUrl,
      });
    }

    res.render('orders/ticketDocument', {
      order,
      tickets: ticketsWithQr,
      autoPrint: req.query.print === '1',
    });
  } catch (err) {
    next(err);
  }
});

// GET /orders/:id/receipt - Printable PDF / Viewable Purchase Receipt
router.get('/:id/receipt', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { event: true, ticketType: true, orderItems: { include: { product: true } } },
    });

    if (!order) {
      return res.status(404).send('Order not found');
    }

    res.render('orders/receiptDocument', {
      order,
      autoPrint: req.query.print === '1',
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
