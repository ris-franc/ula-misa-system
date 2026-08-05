require('dotenv').config();
const express = require('express');
const path = require('path');
const morgan = require('morgan');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const rateLimit = require('express-rate-limit');

const { requireAdmin, attachAdminToLocals } = require('./middleware/auth');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(
  helmet({
    contentSecurityPolicy: false, // keep simple for the bundled EJS admin views
  })
);
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Serves the public website (index.html, images, admin CSS, uploaded product
// images) straight from src/public — this one line is what makes it a single
// app instead of two separately-hosted things. Visiting "/" serves
// src/public/index.html automatically; /uploads/xyz.jpg, /css/admin.css etc.
// are served the same way since they're nested inside src/public too.
app.use(express.static(path.join(__dirname, 'public')));

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'dev_secret_change_me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 8, // 8 hours
    },
  })
);
app.use(attachAdminToLocals);

// Rate-limit the API a bit, especially checkout/payment endpoints.
const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 60 });
app.use('/api', apiLimiter);

// --- Public API & Order Documents ---
app.use('/api/events', require('./routes/api/events'));
app.use('/api/products', require('./routes/api/products'));
app.use('/api/public', require('./routes/api/publicContent'));
app.use('/api', require('./routes/api/checkout')); // /api/tickets/checkout, /api/shop/checkout, /api/orders/:id/status
app.use('/api/mpesa', require('./routes/api/mpesa')); // /api/mpesa/callback
app.use('/orders', require('./routes/orderDocs')); // /orders/:id/ticket, /orders/:id/receipt

// --- Admin panel (session-protected) ---
app.use('/admin', require('./routes/admin/auth')); // /admin/login, /admin/logout (unprotected)
app.use('/admin', requireAdmin, require('./routes/admin/index'));
app.use('/admin/events', requireAdmin, require('./routes/admin/events'));
app.use('/admin/products', requireAdmin, require('./routes/admin/products'));
app.use('/admin/orders', requireAdmin, require('./routes/admin/orders'));
app.use('/admin/tickets', requireAdmin, require('./routes/admin/tickets'));
app.use('/admin/songs', requireAdmin, require('./routes/admin/songs'));
app.use('/admin/gallery', requireAdmin, require('./routes/admin/gallery'));
app.use('/admin/profile', requireAdmin, require('./routes/admin/profile'));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
