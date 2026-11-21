const express = require('express');
const User = require('../models/User');
const Video = require('../models/Video');
const Interaction = require('../models/Interaction');
const Subscription = require('../models/Subscription');
const auth = require('../middleware/auth');
const { serializeVideo, OWNER_FIELDS } = require('../utils/serializers');
const { NOT_BLOCKED } = require('../services/moderation');

const router = express.Router();
router.use(auth); // every route below needs a signed-in user

const OBJECT_ID = /^[a-f\d]{24}$/i;
const isString = (value) => typeof value === 'string';

function pageParams(query) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 24, 1), 50);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    return { limit, page, skip: (page - 1) * limit };
}

// Videos this person may see: not private, unless they own them
const visibleTo = (userId) => ({ ...NOT_BLOCKED, $or: [{ visibility: { $ne: 'private' } }, { owner: userId }] });

/* ============================================================
   Watch history (the model keeps the latest 50, newest first)
   ============================================================ */
router.get('/history', async (req, res, next) => {
    try {
        const user = await User.findById(req.userId).select('watchHistory');
        if (!user) return res.status(401).json({ message: 'Account no longer exists. Please sign in again.' });

        const ids = user.watchHistory.map((h) => h.video);
        const videos = await Video.find({ _id: { $in: ids }, ...visibleTo(req.userId) }).populate('owner', OWNER_FIELDS);
        const byId = new Map(videos.map((v) => [String(v._id), v]));

        // Deleted or now-private videos simply drop out
        const history = user.watchHistory
            .filter((h) => byId.has(String(h.video)))
            .map((h) => ({ ...serializeVideo(byId.get(String(h.video))), watchedAt: h.watchedAt }));

        res.json({ history });
    } catch (err) {
        next(err);
    }
});

router.delete('/history/:videoId', async (req, res, next) => {
    try {
        if (!OBJECT_ID.test(req.params.videoId)) return res.status(404).json({ message: 'Video not found.' });
        await User.updateOne({ _id: req.userId }, { $pull: { watchHistory: { video: req.params.videoId } } });
        res.json({ message: 'Removed from history.' });
    } catch (err) {
        next(err);
    }
});

router.delete('/history', async (req, res, next) => {
    try {
        await User.updateOne({ _id: req.userId }, { $set: { watchHistory: [] } });
        res.json({ message: 'History cleared.' });
    } catch (err) {
        next(err);
    }
});

/* ============================================================
   Liked videos, most recently liked first
   ============================================================ */
router.get('/liked', async (req, res, next) => {
    try {
        const { limit, page, skip } = pageParams(req.query);

        const likes = await Interaction.find({ user: req.userId, type: 'like' })
            .sort({ updatedAt: -1 })
            .skip(skip)
            .limit(limit + 1)
            .select('video');

        const ids = likes.slice(0, limit).map((l) => l.video);
        const videos = await Video.find({ _id: { $in: ids }, ...visibleTo(req.userId) }).populate('owner', OWNER_FIELDS);
        const byId = new Map(videos.map((v) => [String(v._id), v]));

        res.json({
            videos: ids.map((id) => byId.get(String(id))).filter(Boolean).map(serializeVideo),
            page,
            hasMore: likes.length > limit,
        });
    } catch (err) {
        next(err);
    }
});

/* ============================================================
   Subscriptions: the channels I follow, and their latest videos
   ============================================================ */
router.get('/subscriptions', async (req, res, next) => {
    try {
        const subs = await Subscription.find({ subscriber: req.userId })
            .sort({ createdAt: -1 })
            .limit(200)
            // sub.channel is the subscribed-to USER; that user's own .channel holds the channel info
            .populate('channel', 'username channel.name channel.avatar.url channel.hasChannel');

        const channels = subs
            .filter((s) => s.channel && s.channel.channel?.hasChannel)
            .map((s) => ({
                id: s.channel._id,
                username: s.channel.username,
                name: s.channel.channel.name || s.channel.username,
                avatarUrl: s.channel.channel.avatar?.url || '',
            }));

        res.json({ channels });
    } catch (err) {
        next(err);
    }
});

router.get('/subscriptions/feed', async (req, res, next) => {
    try {
        const { limit, page, skip } = pageParams(req.query);

        const subs = await Subscription.find({ subscriber: req.userId }).select('channel');
        const channelIds = subs.map((s) => s.channel);
        if (channelIds.length === 0) return res.json({ videos: [], page, hasMore: false });

        // Uses the { owner, createdAt } index from the Video model
        const docs = await Video.find({ owner: { $in: channelIds }, visibility: 'public', ...NOT_BLOCKED })
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit + 1)
            .populate('owner', OWNER_FIELDS);

        res.json({ videos: docs.slice(0, limit).map(serializeVideo), page, hasMore: docs.length > limit });
    } catch (err) {
        next(err);
    }
});

/* ============================================================
   Account settings: username and email
   Changing the email needs the current password.
   (Channel details are edited on the channel edit page.)
   ============================================================ */
router.put('/profile', async (req, res, next) => {
    try {
        const { username, email, currentPassword } = req.body;
        const user = await User.findById(req.userId).select('+password');
        if (!user) return res.status(401).json({ message: 'Account no longer exists. Please sign in again.' });

        let changed = false;

        if (username !== undefined) {
            const clean = isString(username) ? username.trim() : '';
            if (clean.length < 3 || clean.length > 50) {
                return res.status(400).json({ message: 'Username must be 3 to 50 characters.' });
            }
            if (clean !== user.username) { user.username = clean; changed = true; }
        }

        if (email !== undefined) {
            if (!isString(email) || !email.trim()) return res.status(400).json({ message: 'Enter a valid email address.' });
            const clean = email.trim().toLowerCase();
            if (clean !== user.email) {
                if (!isString(currentPassword) || !(await user.comparePassword(currentPassword))) {
                    // 400, not 401: a wrong password here must not look like an expired session
                    return res.status(400).json({ message: 'Current password is incorrect.' });
                }
                user.email = clean;
                changed = true;
            }
        }

        if (!changed) return res.json({ message: 'Nothing to change.' });

        await user.save();
        res.json({ message: 'Profile updated.' });
    } catch (err) {
        if (err.code === 11000) {
            const field = err.keyPattern?.username ? 'username' : 'email';
            return res.status(409).json({ message: `That ${field} is already taken.` });
        }
        if (err.name === 'ValidationError') {
            return res.status(400).json({ message: Object.values(err.errors)[0].message });
        }
        next(err);
    }
});

module.exports = router;