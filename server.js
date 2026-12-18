require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const path = require('path');

const app = express();
app.set('trust proxy', 1); // needed behind Vercel for rate limiting and secure cookies
app.use(express.json());
app.use(cookieParser());

// connect once and reuse the connection between requests
let conn;
function connectDB() {
  if (!conn) conn = mongoose.connect(process.env.MONGO_URI).catch((e) => { conn = null; throw e; });
  return conn;
}
app.use('/api', async (req, res, next) => {
  try { await connectDB(); next(); }
  catch (e) { console.error(e.message); res.status(500).json({ message: 'Database connection failed.' }); }
});

app.use('/api/auth', require('./routes/auth'));
app.use(express.static(path.join(__dirname, 'public'))); // used locally; Vercel serves public/ itself

// run a normal server locally, but only export the app on Vercel
if (require.main === module) {
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => console.log(`Fire Arena running at http://localhost:${PORT}`));
}
module.exports = app;