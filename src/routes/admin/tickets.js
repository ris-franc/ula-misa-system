const express = require('express');
const prisma = require('../../lib/prisma');
const { generateTicketCode } = require('../../lib/ticket');
const { sendTicketEmail } = require('../../lib/mailer');
const router = express.Router();

// GET /admin/tickets/scan - ticket scan check-in
router.get('/scan', (req, res) => {
  res.render('tickets/scan', { result: null, error: null });
});

// POST /admin/tickets/scan - check-in a ticket
router.post('/scan', async (req, res, next) => {
  try {
    const code = (req.body.code || '').trim().toUpperCase();
    const ticket = await prisma.ticket.findUnique({
      where: { code },
      include: { ticketType: { include: { event: true } }, order: true },
    });

    if (!ticket) {
      return res.render('tickets/scan', { result: null, error: `No ticket found for code "${code}"` });
    }
    if (ticket.order.status !== 'paid') {
      return res.render('tickets/scan', { result: null, error: 'This ticket is not linked to a paid order' });
    }
    if (ticket.checkedIn) {
      return res.render('tickets/scan', {
        result: ticket,
        error: `Already checked in at ${ticket.checkedInAt.toLocaleString()}`,
      });
    }

    const updated = await prisma.ticket.update({
      where: { code },
      data: { checkedIn: true, checkedInAt: new Date() },
      include: { ticketType: { include: { event: true } }, order: true },
    });

    res.render('tickets/scan', { result: updated, error: null });
  } catch (err) {
    next(err);
  }
});

// GET /admin/tickets/issue - form to issue / buy ticket manually from admin dashboard
router.get('/issue', async (req, res, next) => {
  try {
    const events = await prisma.event.findMany({
      include: { ticketTypes: true },
      orderBy: { date: 'desc' },
    });
    res.render('tickets/issue', { events, message: null, error: null });
  } catch (err) {
    next(err);
  }
});

// POST /admin/tickets/issue - process manual ticket purchase / issuing
router.post('/issue', async (req, res, next) => {
  try {
    const { ticketTypeId, buyerName, buyerPhone, buyerEmail, quantity, paymentRef } = req.body;
    const qty = parseInt(quantity, 10) || 1;

    const events = await prisma.event.findMany({
      include: { ticketTypes: true },
      orderBy: { date: 'desc' },
    });

    const ticketType = await prisma.ticketType.findUnique({
      where: { id: Number(ticketTypeId) },
      include: { event: true },
    });

    if (!ticketType) {
      return res.render('tickets/issue', { events, message: null, error: 'Invalid ticket type selected' });
    }

    const amount = ticketType.price * qty;
    const ref = paymentRef ? paymentRef.trim() : `ADMIN-${Date.now().toString(36).toUpperCase()}`;

    // Create paid order
    const order = await prisma.order.create({
      data: {
        type: 'ticket',
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
        buyerEmail: buyerEmail ? buyerEmail.trim() : null,
        amount,
        status: 'paid',
        mpesaReceipt: ref,
        eventId: ticketType.eventId,
        ticketTypeId: ticketType.id,
        ticketQty: qty,
      },
    });

    // Mint tickets
    const ticketCodes = [];
    for (let i = 0; i < qty; i++) {
      ticketCodes.push({
        ticketTypeId: ticketType.id,
        orderId: order.id,
        code: generateTicketCode(),
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
      });
    }
    await prisma.ticket.createMany({ data: ticketCodes });

    await prisma.ticketType.update({
      where: { id: ticketType.id },
      data: { sold: { increment: qty } },
    });

    const fullOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: { event: true, ticketType: true, tickets: true },
    });

    // Dispatch email
    try {
      if (fullOrder.buyerEmail) {
        await sendTicketEmail(fullOrder);
      }
    } catch (emailErr) {
      console.error('Error sending ticket email for admin issue:', emailErr.message);
    }

    res.render('tickets/issue', {
      events,
      message: `Successfully issued ${qty} ticket(s) for ${buyerName}! Order #${order.id}. Email sent if email provided.`,
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
