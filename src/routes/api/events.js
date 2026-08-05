const express = require('express');
const prisma = require('../../lib/prisma');
const router = express.Router();

// GET /api/events — published, upcoming-first
router.get('/', async (req, res, next) => {
  try {
    const events = await prisma.event.findMany({
      where: { status: 'published' },
      include: { ticketTypes: true },
      orderBy: { date: 'asc' },
    });
    res.json(events);
  } catch (err) {
    next(err);
  }
});

// GET /api/events/:slug
router.get('/:slug', async (req, res, next) => {
  try {
    const event = await prisma.event.findUnique({
      where: { slug: req.params.slug },
      include: { ticketTypes: true },
    });
    if (!event || event.status !== 'published') {
      return res.status(404).json({ error: 'Event not found' });
    }
    res.json(event);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
