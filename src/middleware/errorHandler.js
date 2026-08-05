function notFound(req, res) {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.status(404).send('Page not found');
}

function errorHandler(err, req, res, next) {
  console.error(err);
  const status = err.status || 500;
  if (req.path.startsWith('/api')) {
    return res.status(status).json({ error: err.message || 'Something went wrong' });
  }
  res.status(status).send(err.message || 'Something went wrong');
}

module.exports = { notFound, errorHandler };
