const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');

const router = express.Router();

router.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100
  })
);

// Validation rules
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UID_RE = /^\d{9,12}$/;

// Generate JWT
function signToken(user) {
  return jwt.sign(
    { id: user._id },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

// Set authentication cookie
function setCookie(res, token) {
  res.cookie('token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

// Logged-in user information
const publicUser = (u) => ({
  id: u._id,
  fullName: u.fullName,
  username: u.username,
  email: u.email,
  ffUid: u.ffUid,
  role: u.role
});

// Authentication middleware
async function requireAuth(req, res, next) {
  try {
    const { id } = jwt.verify(
      req.cookies.token,
      process.env.JWT_SECRET
    );

    const user = await User.findById(id);

    if (!user) {
      throw new Error('User not found');
    }

    req.user = user;
    next();

  } catch {
    res.status(401).json({
      message: 'Please log in.'
    });
  }
}

// ========================================
// CHECK USERNAME AVAILABILITY
// ========================================

router.get('/check-username', async (req, res) => {
  try {
    const u = String(req.query.u || '')
      .toLowerCase()
      .trim();

    if (!USERNAME_RE.test(u)) {
      return res.json({
        available: false,
        reason: 'Use 3-20 letters, numbers or underscores.'
      });
    }

    const taken = await User.exists({
      username: u
    });

    res.json({
      available: !taken,
      reason: taken ? 'That username is taken.' : ''
    });

  } catch (err) {
    res.status(500).json({
      message: 'Unable to check username.'
    });
  }
});

// ========================================
// SIGNUP
// ========================================

router.post('/signup', async (req, res) => {
  try {
    const fullName = String(
      req.body.fullName || ''
    ).trim();

    const username = String(
      req.body.username || ''
    ).trim().toLowerCase();

    const email = String(
      req.body.email || ''
    ).trim().toLowerCase();

    const password = String(
      req.body.password || ''
    );

    const ffUid = String(
      req.body.ffUid || ''
    ).trim();

    const agreeTerms = req.body.agreeTerms === true;

    const errors = {};

    if (fullName.length < 2 || fullName.length > 60) {
      errors.fullName = 'Enter your full name (2-60 characters).';
    }

    if (!USERNAME_RE.test(username)) {
      errors.username = 'Use 3-20 letters, numbers or underscores.';
    }

    if (!EMAIL_RE.test(email)) {
      errors.email = 'Enter a valid email address.';
    }

    if (
      password.length < 8 ||
      !/[a-zA-Z]/.test(password) ||
      !/\d/.test(password)
    ) {
      errors.password =
        'Use at least 8 characters with a letter and a number.';
    }

    if (ffUid && !UID_RE.test(ffUid)) {
      errors.ffUid =
        'UID must be 9 to 12 digits, or leave it empty.';
    }

    if (!agreeTerms) {
      errors.agreeTerms =
        'You need to agree to the terms to sign up.';
    }

    if (Object.keys(errors).length) {
      return res.status(400).json({ errors });
    }

    // Check duplicate username
    if (await User.exists({ username })) {
      errors.username = 'That username is taken.';
    }

    // Check duplicate email
    if (await User.exists({ email })) {
      errors.email = 'An account with this email already exists.';
    }

    if (Object.keys(errors).length) {
      return res.status(409).json({ errors });
    }

    // Hash password
    const hash = await bcrypt.hash(password, 12);

    // Create account
    const user = new User({
      fullName,
      username,
      email,
      password: hash,
      ffUid,
      agreedToTerms: true
    });

    const token = signToken(user);

    await user.save();

    setCookie(res, token);

    res.status(201).json({
      user: publicUser(user)
    });

  } catch (err) {
    if (err.code === 11000) {
      const field =
        Object.keys(err.keyPattern || {})[0] || 'username';

      return res.status(409).json({
        errors: {
          [field]: `That ${field} is already in use.`
        }
      });
    }

    console.error(err);

    res.status(500).json({
      message: 'Something went wrong. Please try again.'
    });
  }
});

// ========================================
// LOGIN
// ========================================

router.post('/login', async (req, res) => {
  try {
    const id = String(
      req.body.identifier || ''
    ).trim().toLowerCase();

    const password = String(
      req.body.password || ''
    );

    if (!id || !password) {
      return res.status(400).json({
        message: 'Enter your email or username and password.'
      });
    }

    const user = await User.findOne({
      $or: [
        { email: id },
        { username: id }
      ]
    });

    const ok = user &&
      (await bcrypt.compare(password, user.password));

    if (!ok) {
      return res.status(401).json({
        message: 'Wrong email, username or password.'
      });
    }

    setCookie(res, signToken(user));

    res.json({
      user: publicUser(user)
    });

  } catch (err) {
    console.error(err);

    res.status(500).json({
      message: 'Something went wrong. Please try again.'
    });
  }
});

// ========================================
// CURRENT USER
// ========================================

router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: publicUser(req.user)
  });
});

// ========================================
// LOGOUT
// ========================================

router.post('/logout', (req, res) => {
  res.clearCookie('token');

  res.json({
    ok: true
  });
});

// ========================================
// PROFILE ROUTE MIDDLEWARE
// ========================================

function memberRoute(handler) {
  return [
    requireAuth,

    async (req, res) => {
      res.set('Cache-Control', 'private, no-store');

      try {
        await handler(req, res);

      } catch (err) {
        console.error('Profile request failed', err.name);

        res.status(500).json({
          message: 'Unable to update or load profile. Try again.'
        });
      }
    }
  ];
}

// ========================================
// UPDATE BIO
// ========================================

router.patch(
  '/profile',
  ...memberRoute(async (req, res) => {
    const bio = req.body?.bio;

    if (typeof bio !== 'string' || bio.length > 160) {
      return res.status(400).json({
        message: 'Use up to 160 characters.'
      });
    }

    await User.updateOne(
      { _id: req.user._id },
      {
        $set: {
          bio: bio.trim()
        }
      },
      {
        runValidators: true
      }
    );

    res.json({
      bio: bio.trim()
    });
  })
);

// ========================================
// SEARCH PLAYERS
// ========================================

router.get(
  '/players',
  ...memberRoute(async (req, res) => {
    const q = String(req.query.q || '')
      .toLowerCase()
      .trim();

    if (!/^[a-z0-9_]{0,20}$/.test(q)) {
      return res.status(400).json({
        message: 'Search using letters, numbers or underscores.'
      });
    }

    const players = await User.find(
      {
        _id: { $ne: req.user._id },
        username: { $regex: '^' + q }
      },
      'username -_id'
    )
      .sort({ username: 1 })
      .limit(20);

    res.json(players);
  })
);

// ========================================
// GET PROFILE, FOLLOWERS AND FOLLOWING
// ========================================

router.get(
  '/profile/:name/:list?',
  ...memberRoute(async (req, res) => {
    const { name, list } = req.params;

    const p = name === '~'
      ? req.user
      : await User.findOne(
          { username: name },
          'username bio following'
        );

    if (!p) {
      return res.status(404).json({
        message: 'Player not found.'
      });
    }

    // Followers and following list
    if (list) {
      if (!['followers', 'following'].includes(list)) {
        return res.sendStatus(404);
      }

      const filter = list === 'followers'
        ? { following: p._id }
        : { _id: { $in: p.following } };

      const offset = Math.max(
        0,
        Math.min(
          1000000,
          parseInt(req.query.offset, 10) || 0
        )
      );

      const players = await User.find(
        filter,
        'username -_id'
      )
        .sort({ username: 1 })
        .skip(offset)
        .limit(20);

      return res.json(players);
    }

    // Check profile ownership
    const own = p._id.equals(req.user._id);

    res.json({
      username: p.username,

      bio: p.bio,

      own,

      // Private information visible only to owner
      ...(own
        ? {
            fullName: req.user.fullName,
            email: req.user.email
          }
        : {}),

      followers: await User.countDocuments({
        following: p._id
      }),

      following: p.following.length,

      followed: req.user.following.some(
        id => id.equals(p._id)
      )
    });
  })
);

// ========================================
// FOLLOW AND UNFOLLOW
// ========================================

router.put(
  '/profile/:name/follow',
  ...memberRoute(async (req, res) => {
    const target = await User.findOne(
      {
        username: req.params.name
      },
      '_id'
    );

    if (!target) {
      return res.status(404).json({
        message: 'Player not found.'
      });
    }

    // Prevent following yourself
    if (
      target._id.equals(req.user._id) ||
      typeof req.body?.follow !== 'boolean'
    ) {
      return res.status(400).json({
        message: 'Invalid follow request.'
      });
    }

    await User.updateOne(
      {
        _id: req.user._id
      },
      {
        [req.body.follow ? '$addToSet' : '$pull']: {
          following: target._id
        }
      }
    );

    res.json({
      ok: true
    });
  })
);

// Export router
module.exports = router;
module.exports.requireAuth = requireAuth;