const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');

const router = express.Router();
router.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 100 }));

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UID_RE = /^\d{9,12}$/;

function signToken(user) {
  return jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
}
function setCookie(res, token) {
  res.cookie('token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

const publicUser = (u) => ({ id: u._id, fullName: u.fullName, username: u.username, email: u.email, ffUid: u.ffUid, role: u.role });

async function requireAuth(req, res, next) {
  try {
    const { id } = jwt.verify(req.cookies.token, process.env.JWT_SECRET);
    const user = await User.findById(id);
    if (!user) throw new Error('no user');
    req.user = user;
    next();
  } catch {
    res.status(401).json({ message: 'Please log in.' });
  }
}

// Live "is this username free?" check for the signup form
router.get('/check-username', async (req, res) => {
  const u = String(req.query.u || '').toLowerCase().trim();
  if (!USERNAME_RE.test(u)) return res.json({ available: false, reason: 'Use 3-20 letters, numbers or underscores.' });
  const taken = await User.exists({ username: u });
  res.json({ available: !taken, reason: taken ? 'That username is taken.' : '' });
});

router.post('/signup', async (req, res) => {
  try {
    const fullName = String(req.body.fullName || '').trim();
    const username = String(req.body.username || '').trim().toLowerCase();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const ffUid = String(req.body.ffUid || '').trim();
    const agreeTerms = req.body.agreeTerms === true;

    const errors = {};
    if (fullName.length < 2 || fullName.length > 60) errors.fullName = 'Enter your full name (2-60 characters).';
    if (!USERNAME_RE.test(username)) errors.username = 'Use 3-20 letters, numbers or underscores.';
    if (!EMAIL_RE.test(email)) errors.email = 'Enter a valid email address.';
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password))
      errors.password = 'Use at least 8 characters with a letter and a number.';
    if (ffUid && !UID_RE.test(ffUid)) errors.ffUid = 'UID must be 9 to 12 digits, or leave it empty.';
    if (!agreeTerms) errors.agreeTerms = 'You need to agree to the terms to sign up.';
    if (Object.keys(errors).length) return res.status(400).json({ errors });

    if (await User.exists({ username })) errors.username = 'That username is taken.';
    if (await User.exists({ email })) errors.email = 'An account with this email already exists.';
    if (Object.keys(errors).length) return res.status(409).json({ errors });

    const hash = await bcrypt.hash(password, 12);
    const user = new User({ fullName, username, email, password: hash, ffUid, agreedToTerms: true });
    const token = signToken(user);
    await user.save();
    setCookie(res, token);
    res.status(201).json({ user: publicUser(user) });
  } catch (err) {
    // two people signing up with the same name at the same moment
    if (err.code === 11000) {
      const field = Object.keys(err.keyPattern || {})[0] || 'username';
      return res.status(409).json({ errors: { [field]: `That ${field} is already in use.` } });
    }
    console.error(err);
    res.status(500).json({ message: 'Something went wrong. Please try again.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const id = String(req.body.identifier || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!id || !password) return res.status(400).json({ message: 'Enter your email or username and password.' });

    const user = await User.findOne({ $or: [{ email: id }, { username: id }] });
    const ok = user && (await bcrypt.compare(password, user.password));
    if (!ok) return res.status(401).json({ message: 'Wrong email, username or password.' });

    setCookie(res, signToken(user));
    res.json({ user: publicUser(user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Something went wrong. Please try again.' });
  }
});

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ ok: true });
});

module.exports = router;
module.exports.requireAuth = requireAuth;
