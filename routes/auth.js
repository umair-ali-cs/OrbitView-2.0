const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const auth = require('../middleware/auth');

const router = express.Router();

// The version in the token lets us cancel old tokens by bumping user.tokenVersion
const signToken = (user) =>
  jwt.sign({ id: user._id, v: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: '7d' });

// What the frontend is allowed to see about a user
const publicUser = (user) => ({
  id: user._id,
  username: user.username,
  email: user.email,
  channel: user.channel,
  createdAt: user.createdAt,
});

const isString = (value) => typeof value === 'string';

function handleError(res, err, fallbackMessage) {
  if (err.name === 'ValidationError') {
    const first = Object.values(err.errors)[0];
    return res.status(400).json({ message: first.message });
  }
  if (err.code === 11000) {
    return res.status(409).json({ message: 'Email or username already in use.' });
  }
  console.error(fallbackMessage, err);
  return res.status(500).json({ message: fallbackMessage });
}

// POST /api/auth/signup
router.post('/signup', async (req, res) => {
  try {
    const { username, email, password } = req.body;

    if (![username, email, password].every(isString) || !username.trim() || !email.trim() || !password) {
      return res.status(400).json({ message: 'Username, email and password are required.' });
    }

    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();

    const exists = await User.findOne({
      $or: [{ email: cleanEmail }, { username: cleanUsername }],
    });
    if (exists) {
      return res.status(409).json({ message: 'Email or username already in use.' });
    }

    // The model validates the raw password, then its pre-save hook hashes it
    const user = await User.create({
      username: cleanUsername,
      email: cleanEmail,
      password,
    });

    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    handleError(res, err, 'Server error during signup.');
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!isString(email) || !isString(password) || !email.trim() || !password) {
      return res.status(400).json({ message: 'Email and password are required.' });
    }

    // password is select:false in the model, so we must ask for it explicitly
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+password');

    // Same message for "no such user" and "wrong password"
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    handleError(res, err, 'Server error during login.');
  }
});

// GET /api/auth/me: the current user's profile
router.get('/me', auth, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(401).json({ message: 'Account no longer exists. Please sign in again.' });
    }
    res.json({ user: publicUser(user) });
  } catch (err) {
    handleError(res, err, 'Server error.');
  }
});

// PUT /api/auth/password: change password and sign out every OTHER device
router.put('/password', auth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!isString(currentPassword) || !isString(newPassword) || !currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current and new password are required.' });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ message: 'New password must be different from the current one.' });
    }

    const user = await User.findById(req.userId).select('+password');
    if (!user) {
      return res.status(401).json({ message: 'Account no longer exists. Please sign in again.' });
    }

    if (!(await user.comparePassword(currentPassword))) {
      // 400, not 401: a wrong field must not look like an expired session
      return res.status(400).json({ message: 'Current password is incorrect.' });
    }

    user.password = newPassword; // validated, then hashed by the pre-save hook
    user.tokenVersion = (user.tokenVersion || 0) + 1; // every older token is now invalid
    await user.save();

    // A fresh token keeps THIS device signed in
    res.json({ message: 'Password changed successfully.', token: signToken(user) });
  } catch (err) {
    handleError(res, err, 'Server error.');
  }
});

module.exports = router;