const express = require('express');
const prisma = require('../../lib/prisma');
const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const [eventCount, productCount, paidOrders, pendingOrders, ticketsSold, recentOrders] = await Promise.all([
      prisma.event.count(),
      prisma.product.count(),
      prisma.order.findMany({ where: { status: 'paid' } }),
      prisma.order.count({ where: { status: 'pending' } }),
      prisma.ticket.count(),
      prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const revenue = paidOrders.reduce((sum, o) => sum + o.amount, 0);
    const ticketRevenue = paidOrders.filter((o) => o.type === 'ticket').reduce((s, o) => s + o.amount, 0);
    const shopRevenue = paidOrders.filter((o) => o.type === 'shop').reduce((s, o) => s + o.amount, 0);

    res.render('dashboard', {
      stats: {
        eventCount,
        productCount,
        paidOrderCount: paidOrders.length,
        pendingOrders,
        ticketsSold,
        revenue,
        ticketRevenue,
        shopRevenue,
      },
      recentOrders,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
