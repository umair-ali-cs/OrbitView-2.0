const rateLimit = require('express-rate-limit');

// A request over the limit gets HTTP 429 and { message }, which our frontend already displays
function limiter(windowMs, limit, message, options = {}) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: { message },
        ...options,
    });
}

module.exports = {
    // Everything under /api
    api: limiter(15 * 60 * 1000, 600, 'Too many requests. Please slow down.'),

    // Only FAILED logins count, so normal users are never affected
    login: limiter(15 * 60 * 1000, 10, 'Too many failed login attempts. Try again in 15 minutes.', {
        skipSuccessfulRequests: true,
    }),

    signup: limiter(60 * 60 * 1000, 10, 'Too many accounts created from this network. Try again later.'),

    // Uploads cost real storage and bandwidth
    upload: limiter(60 * 60 * 1000, 20, 'Upload limit reached. Please try again in an hour.'),

    // Likes, comments and subscriptions
    write: limiter(10 * 60 * 1000, 60, 'You are doing that too fast. Please wait a moment.'),
}