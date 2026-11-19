const jwt = require('jsonwebtoken');
const User = require('../models/User');

function getToken(req) {
  const header = req.headers.authorization;
  return header && header.startsWith('Bearer ') ? header.slice(7) : null;
}

function revoked() {
  const err = new Error('Session revoked');
  err.name = 'SessionRevokedError';
  return err;
}

// Throws unless the token is genuine, unexpired, and still matches the user's token version
async function verifyToken(token) {
  const decoded = jwt.verify(token, process.env.JWT_SECRET);

  const user = await User.findById(decoded.id).select('tokenVersion').lean();
  if (!user) throw revoked(); // the account was deleted
  if ((decoded.v || 0) !== (user.tokenVersion || 0)) throw revoked(); // password changed since this token was issued

  return String(decoded.id);
}

// Strict: the route requires a valid token
function auth(req, res, next) {
  const token = getToken(req);
  if (!token) return res.status(401).json({ message: 'No token provided. Please sign in.' });

  verifyToken(token)
    .then((userId) => {
      req.userId = userId;
      next();
    })
    .catch((err) => {
      if (err.name === 'TokenExpiredError' || err.name === 'SessionRevokedError') {
        return res.status(401).json({ message: 'Session expired. Please sign in again.' });
      }
      if (err.name === 'JsonWebTokenError' || err.name === 'NotBeforeError') {
        return res.status(401).json({ message: 'Invalid token.' });
      }
      next(err); // a database problem is a 500, not the user's fault
    });
}

// Optional: sets req.userId for a valid token, otherwise continues as a guest
auth.optional = function optionalAuth(req, res, next) {
  const token = getToken(req);
  if (!token) return next();

  verifyToken(token)
    .then((userId) => { req.userId = userId; })
    .catch(() => { /* bad, expired or revoked token: treat as a guest */ })
    .finally(() => next());
};

module.exports = auth;