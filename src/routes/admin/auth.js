const express = require('express');
const bcrypt = require('bcryptjs');
const prisma = require('../../lib/prisma');
const router = express.Router();

router.get('/login', (req, res) => {
  if (req.session.adminId) return res.redirect('/admin');
  res.render('login', { error: null });
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  const admin = await prisma.admin.findUnique({ where: { email } });
  if (!admin) return res.render('login', { error: 'Invalid email or password' });

  const match = await bcrypt.compare(password, admin.password);
  if (!match) return res.render('login', { error: 'Invalid email or password' });

  req.session.adminId = admin.id;
  req.session.adminName = admin.name;
  res.redirect('/admin');
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/admin/login'));
});

module.exports = router;
