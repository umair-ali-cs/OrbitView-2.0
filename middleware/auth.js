const jwt = require('jsonwebtoken');

function getToken(req) {
  const header = req.headers.authorization;
  return header && header.startsWith('Bearer ') ? header.slice(7) : null;
}

// Strict: the route requires a valid token
function auth(req, res, next) {
  const token = getToken(req);
  if (!token) {
    return res.status(401).json({ message: 'No token provided. Please sign in.' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = decoded.id;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ message: 'Session expired. Please sign in again.' });
    }
    return res.status(401).json({ message: 'Invalid token.' });
  }
}

// Optional: sets req.userId if a valid token is sent, otherwise continues as a guest
auth.optional = function optionalAuth(req, res, next) {
  const token = getToken(req);
  if (token) {
    try {
      req.userId = jwt.verify(token, process.env.JWT_SECRET).id;
    } catch (err) {
      // bad or expired token: treat as a guest
    }
  }
  next();
};

module.exports = auth;