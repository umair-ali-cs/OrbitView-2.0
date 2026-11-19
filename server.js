require('dotenv').config();

if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET is missing. Add it to .env');
    process.exit(1);
}

const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('./config/db');

require('./models/User');
require('./models/Video');
require('./models/Comment');
require('./models/Interaction');
require('./models/Subscription');
const { apiNotFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

// Middleware: parse JSON bodies, serve the frontend
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Health check: proves the server and database are alive
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/channel', require('./routes/channel'));
app.use('/api/video', require('./routes/video'));
app.use('/api/comments', require('./routes/comment'));
app.use('/api/user', require('./routes/user'));
app.use('/api', apiNotFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
    app.listen(PORT, () => console.log(`OrbitView running on port ${PORT}`));
});