const express = require('express');
const slugify = require('slugify');
const prisma = require('../../lib/prisma');
const upload = require('../../middleware/upload');
const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const events = await prisma.event.findMany({
      include: { ticketTypes: true },
      orderBy: { date: 'desc' },
    });
    res.render('events/index', { events });
  } catch (err) {
    next(err);
  }
});

router.get('/new', (req, res) => {
  res.render('events/form', { event: null, error: null });
});

router.post('/new', upload.single('image'), async (req, res, next) => {
  try {
    const { title, description, location, date, status } = req.body;
    const slug = slugify(title, { lower: true, strict: true }) + '-' + Date.now().toString().slice(-4);
    await prisma.event.create({
      data: {
        title,
        slug,
        description,
        location,
        date: new Date(date),
        status: status || 'published',
        imageUrl: req.file ? `/uploads/${req.file.filename}` : null,
      },
    });
    res.redirect('/admin/events');
  } catch (err) {
    next(err);
  }
});

router.get('/:id/edit', async (req, res, next) => {
  try {
    const event = await prisma.event.findUnique({
      where: { id: Number(req.params.id) },
      include: { ticketTypes: true },
    });
    if (!event) return res.status(404).send('Event not found');
    res.render('events/form', { event, error: null });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/edit', upload.single('image'), async (req, res, next) => {
  try {
    const { title, description, location, date, status } = req.body;
    const data = { title, description, location, date: new Date(date), status };
    if (req.file) data.imageUrl = `/uploads/${req.file.filename}`;
    await prisma.event.update({ where: { id: Number(req.params.id) }, data });
    res.redirect('/admin/events');
  } catch (err) {
    next(err);
  }
});

router.post('/:id/delete', async (req, res, next) => {
  try {
    await prisma.event.delete({ where: { id: Number(req.params.id) } });
    res.redirect('/admin/events');
  } catch (err) {
    next(err);
  }
});

// Ticket types nested under an event
router.post('/:id/ticket-types', async (req, res, next) => {
  try {
    const { name, price, quantity } = req.body;
    await prisma.ticketType.create({
      data: {
        eventId: Number(req.params.id),
        name,
        price: parseFloat(price),
        quantity: parseInt(quantity, 10),
      },
    });
    res.redirect(`/admin/events/${req.params.id}/edit`);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/ticket-types/:ticketTypeId/delete', async (req, res, next) => {
  try {
    await prisma.ticketType.delete({ where: { id: Number(req.params.ticketTypeId) } });
    res.redirect(`/admin/events/${req.params.id}/edit`);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
