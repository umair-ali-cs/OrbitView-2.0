require('dotenv').config();
const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('./config/db');

require('./models/User');
require('./models/Video');
require('./models/Comment');
require('./models/Interaction');
require('./models/Subscription');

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

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
    app.listen(PORT, () => console.log(`OrbitView running on port ${PORT}`));
});