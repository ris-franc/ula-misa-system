const express = require('express');
const prisma = require('../../lib/prisma');
const upload = require('../../middleware/upload');
const router = express.Router();

// GET /admin/gallery - list gallery items
router.get('/', async (req, res, next) => {
  try {
    const items = await prisma.galleryItem.findMany({ orderBy: { createdAt: 'desc' } });
    res.render('gallery/index', { items });
  } catch (err) {
    next(err);
  }
});

// POST /admin/gallery/add - add image
router.post('/add', upload.single('image'), async (req, res, next) => {
  try {
    const { title, caption } = req.body;
    if (!req.file) {
      return res.status(400).send('Image file is required');
    }
    await prisma.galleryItem.create({
      data: {
        title: title || null,
        caption: caption || null,
        imageUrl: `/uploads/${req.file.filename}`,
      },
    });
    res.redirect('/admin/gallery');
  } catch (err) {
    next(err);
  }
});

// POST /admin/gallery/:id/delete - delete image
router.post('/:id/delete', async (req, res, next) => {
  try {
    await prisma.galleryItem.delete({ where: { id: Number(req.params.id) } });
    res.redirect('/admin/gallery');
  } catch (err) {
    next(err);
  }
});

module.exports = router;
