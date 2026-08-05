/** Protects /admin routes. Redirects to login if there's no admin session. */
function requireAdmin(req, res, next) {
  if (req.session && req.session.adminId) {
    return next();
  }
  return res.redirect('/admin/login');
}

/** Makes the logged-in admin available to every EJS view without repeating res.locals in each route. */
function attachAdminToLocals(req, res, next) {
  res.locals.admin = req.session ? req.session.adminName : null;
  next();
}

module.exports = { requireAdmin, attachAdminToLocals };
