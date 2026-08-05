const express = require('express');
const prisma = require('../../lib/prisma');
const upload = require('../../middleware/upload');
const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const products = await prisma.product.findMany({ orderBy: { createdAt: 'desc' } });
    res.render('products/index', { products });
  } catch (err) {
    next(err);
  }
});

router.get('/new', (req, res) => {
  res.render('products/form', { product: null });
});

router.post('/new', upload.single('image'), async (req, res, next) => {
  try {
    const { name, description, price, stock, category, status, colors, sizes } = req.body;
    await prisma.product.create({
      data: {
        name,
        description,
        price: parseFloat(price),
        stock: parseInt(stock, 10) || 0,
        category,
        colors: colors ? colors.trim() : null,
        sizes: sizes ? sizes.trim() : null,
        status: status || 'active',
        imageUrl: req.file ? `/uploads/${req.file.filename}` : null,
      },
    });
    res.redirect('/admin/products');
  } catch (err) {
    next(err);
  }
});

router.get('/:id/edit', async (req, res, next) => {
  try {
    const product = await prisma.product.findUnique({ where: { id: Number(req.params.id) } });
    if (!product) return res.status(404).send('Product not found');
    res.render('products/form', { product });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/edit', upload.single('image'), async (req, res, next) => {
  try {
    const { name, description, price, stock, category, status, colors, sizes } = req.body;
    const data = {
      name,
      description,
      price: parseFloat(price),
      stock: parseInt(stock, 10) || 0,
      category,
      colors: colors ? colors.trim() : null,
      sizes: sizes ? sizes.trim() : null,
      status,
    };
    if (req.file) data.imageUrl = `/uploads/${req.file.filename}`;
    await prisma.product.update({ where: { id: Number(req.params.id) }, data });
    res.redirect('/admin/products');
  } catch (err) {
    next(err);
  }
});

router.post('/:id/delete', async (req, res, next) => {
  try {
    await prisma.product.delete({ where: { id: Number(req.params.id) } });
    res.redirect('/admin/products');
  } catch (err) {
    next(err);
  }
});

module.exports = router;
