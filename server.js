require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const path = require('path');

const app = express();
app.use(express.json());
app.use(cookieParser());

let connecting;
app.use('/api', async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (!process.env.MONGO_URI || !process.env.JWT_SECRET) {
    console.error('Missing MONGO_URI or JWT_SECRET');
    return res.status(503).json({ message: 'Server configuration incomplete.' });
  }
  try {
    if (mongoose.connection.readyState !== 1) {
      connecting ??= mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 8000 })
        .finally(() => { connecting = null; });
      await connecting;
    }
  } catch (err) {
    console.error('MongoDB connection failed', err.name, err.code);
    return res.status(503).json({ message: 'Database unavailable. Try again later.' });
  }
  next();
});
app.use('/api/auth', require('./routes/auth'));
app.use('/api/tournaments', require('./routes/tournaments'));
app.use(express.static(path.join(__dirname, 'public')));

module.exports = app;
if (require.main === module) {
  const port = process.env.PORT || 5000;
  app.listen(port, () => console.log('Fire Arena running on port', port));
}