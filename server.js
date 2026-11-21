require('dotenv').config();

if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET is missing. Add it to .env');
    process.exit(1);
}

const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
const helmet = require('helmet');
const compression = require('compression');
const connectDB = require('./config/db');
const limits = require('./middleware/rateLimits');
const { apiNotFound, errorHandler } = require('./middleware/errorHandler');

// Load every model so Mongoose builds its indexes at startup
require('./models/User');
require('./models/Video');
require('./models/Comment');
require('./models/Interaction');
require('./models/Subscription');

const app = express();

// Render puts one proxy in front of us. Without this, every visitor would look like
// the same IP address and rate limiting would punish everyone together.
app.set('trust proxy', 1);

// Security headers. The Content-Security-Policy lists exactly where scripts,
// styles, fonts, images and video may come from. Anything else is blocked.
app.use(helmet({
    contentSecurityPolicy: {
        reportOnly: process.env.CSP_REPORT_ONLY === 'true', // emergency switch: log instead of block
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", 'https://fonts.googleapis.com', 'https://cdnjs.cloudflare.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com'],
            imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
            mediaSrc: ["'self'", 'blob:', 'https://res.cloudinary.com'],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"],
            upgradeInsecureRequests: null,
        },
    },
}));

app.use(compression());
// Cloudinary's moderation callback: must come BEFORE express.json()
app.use('/api/webhooks', require('./routes/webhooks'));
app.use(express.json({ limit: '10kb' })); // our JSON bodies are tiny; files go through multer
app.use(express.static(path.join(__dirname, 'public')));

// Health check: proves the server and database are alive (not rate limited)
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    });
});

// TEMP: remove after checking the proxy setup on Render (see the tests)
app.get('/api/ip', (req, res) => res.json({ ip: req.ip }));

// Rate limits: general first, then the stricter ones on the sensitive routes
app.use('/api', limits.api);
app.use('/api/auth/login', limits.login);
app.use('/api/auth/signup', limits.signup);

app.use('/api/auth', require('./routes/auth'));
app.use('/api/channel', require('./routes/channel'));
app.use('/api/video', require('./routes/video'));
app.use('/api/comments', require('./routes/comment'));
app.use('/api/user', require('./routes/user'));

app.use('/api', apiNotFound);
app.use(errorHandler);

process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
    app.listen(PORT, () => console.log(`OrbitView running on port ${PORT}`));
});