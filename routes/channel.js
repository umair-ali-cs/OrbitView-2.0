const express = require('express');
const User = require('../models/User');
const Video = require('../models/Video');
const Subscription = require('../models/Subscription');
const auth = require('../middleware/auth');
const limits = require('../middleware/rateLimits');
const { uploadChannelImages, removeTempFiles } = require('../middleware/upload');
const { uploadImage, destroyAsset } = require('../config/cloudinary');
const { NOT_BLOCKED, assertTextAllowed, assertImageUrlAllowed } = require('../services/moderation');
const router = express.Router();

const OBJECT_ID = /^[a-f\d]{24}$/i;
const HANDLE_PATTERN = /^[a-z0-9._-]{3,30}$/;

// Text fields arrive as strings from multipart forms; undefined means "not sent"
const clean = (value) => (typeof value === 'string' ? value.trim() : undefined);
const normalizeHandle = (value) => (typeof value === 'string' ? value.trim().replace(/^@/, '').toLowerCase() : undefined);

function readFields(body) {
    return {
        name: clean(body.name),
        description: clean(body.description),
        handle: normalizeHandle(body.handle),
    };
}

function validateFields({ name, description, handle }, creating) {
    if (creating && name === undefined) return 'Channel name is required.';
    if (name !== undefined && (name.length < 1 || name.length > 100)) {
        return 'Channel name must be 1 to 100 characters.';
    }
    if (description !== undefined && description.length > 1000) {
        return 'Description cannot exceed 1000 characters.';
    }
    if (creating && !handle) return 'Choose a handle for your channel.';
    if (handle && !HANDLE_PATTERN.test(handle)) {
        return 'Handle must be 3 to 30 characters: letters, numbers, dots, dashes or underscores.';
    }
    return null;
}

// Upload whichever images were sent; `uploaded` collects ids so we can undo on failure
async function storeImages(req, uploaded) {
    const result = {};
    const avatar = req.files?.avatar?.[0];
    const cover = req.files?.cover?.[0];

    if (avatar) {
        const r = await uploadImage(avatar.path, 'orbitview/avatars', 512);
        uploaded.push(r.public_id);
        result.avatar = { url: r.secure_url, publicId: r.public_id };
    }
    if (cover) {
        const r = await uploadImage(cover.path, 'orbitview/covers', 1920);
        uploaded.push(r.public_id);
        result.cover = { url: r.secure_url, publicId: r.public_id };
    }
    return result;
}

// The public shape of a channel: never includes email or Cloudinary ids
async function buildChannel(user, isOwner) {
    const videoFilter = isOwner
        ? { owner: user._id }
        : { owner: user._id, visibility: 'public', ...NOT_BLOCKED };

    const [subscribersCount, videoCount] = await Promise.all([
        Subscription.countDocuments({ channel: user._id }),
        Video.countDocuments(videoFilter),
    ]);

    const c = user.channel;
    return {
        id: user._id,
        username: user.username,
        name: c.name,
        handle: c.handle || '',
        description: c.description,
        avatarUrl: c.avatar?.url || '',
        coverUrl: c.cover?.url || '',
        createdAt: c.createdAt,
        subscribersCount,
        videoCount,
        isOwner,
    };
}

const handleTaken = (err) => err.code === 11000;

// POST /api/channel: create my channel
router.post('/', auth, limits.upload, uploadChannelImages, async (req, res, next) => {
    const uploaded = [];
    try {
        const user = await User.findById(req.userId);
        if (!user) return res.status(401).json({ message: 'Account no longer exists. Please sign in again.' });
        if (user.channel.hasChannel) return res.status(400).json({ message: 'You already have a channel.' });

        const fields = readFields(req.body);
        const problem = validateFields(fields, true);
        if (problem) return res.status(400).json({ message: problem });
        await assertTextAllowed([fields.name, fields.handle, fields.description], 'channel details');

        const images = await storeImages(req, uploaded);
        for (const image of [images.avatar, images.cover]) {
            if (image) await assertImageUrlAllowed(image.url, 'image'); // the catch block removes both uploads
        }

        user.channel.hasChannel = true;
        user.channel.name = fields.name;
        user.channel.handle = fields.handle;
        user.channel.description = fields.description || '';
        user.channel.createdAt = new Date();
        if (images.avatar) user.channel.avatar = images.avatar;
        if (images.cover) user.channel.cover = images.cover;
        await user.save();

        res.status(201).json({ message: 'Channel created.', channel: await buildChannel(user, true) });
    } catch (err) {
        await Promise.all(uploaded.map((id) => destroyAsset(id, 'image'))); // undo orphaned uploads
        // The unique index is what really guarantees no two channels share a handle
        if (handleTaken(err)) return res.status(409).json({ message: 'That handle is already taken.' });
        next(err);
    } finally {
        removeTempFiles(req);
    }
});

// PUT /api/channel: edit my channel (send only what changed)
router.put('/', auth, limits.upload, uploadChannelImages, async (req, res, next) => {
    const uploaded = [];
    const replaced = [];
    try {
        const user = await User.findById(req.userId);
        if (!user) return res.status(401).json({ message: 'Account no longer exists. Please sign in again.' });
        if (!user.channel.hasChannel) return res.status(400).json({ message: 'Create a channel first.' });

        const fields = readFields(req.body);
        const problem = validateFields(fields, false);
        if (problem) return res.status(400).json({ message: problem });
        await assertTextAllowed([fields.name, fields.handle, fields.description], 'channel details');

        const images = await storeImages(req, uploaded);
        for (const image of [images.avatar, images.cover]) {
            if (image) await assertImageUrlAllowed(image.url, 'image'); // the catch block removes both uploads
        }

        if (fields.name !== undefined) user.channel.name = fields.name;
        if (fields.description !== undefined) user.channel.description = fields.description;
        if (fields.handle) user.channel.handle = fields.handle; // an empty value never clears a handle
        if (images.avatar) {
            replaced.push(user.channel.avatar?.publicId);
            user.channel.avatar = images.avatar;
        }
        if (images.cover) {
            replaced.push(user.channel.cover?.publicId);
            user.channel.cover = images.cover;
        }
        await user.save();

        // Only now, with the new data safely saved, remove the old images
        await Promise.all(replaced.map((id) => destroyAsset(id, 'image')));

        res.json({ message: 'Channel updated.', channel: await buildChannel(user, true) });
    } catch (err) {
        await Promise.all(uploaded.map((id) => destroyAsset(id, 'image')));
        if (handleTaken(err)) return res.status(409).json({ message: 'That handle is already taken.' });
        next(err);
    } finally {
        removeTempFiles(req);
    }
});

// GET /api/channel/handle-available?handle=name   (declared BEFORE /:id)
router.get('/handle-available', auth.optional, async (req, res, next) => {
    try {
        const handle = normalizeHandle(req.query.handle) || '';
        if (!HANDLE_PATTERN.test(handle)) return res.json({ valid: false, available: false });

        const owner = await User.findOne({ 'channel.handle': handle }).select('_id').lean();
        // Your own current handle counts as available when you are editing
        res.json({ valid: true, available: !owner || String(owner._id) === req.userId });
    } catch (err) {
        next(err);
    }
});

// GET /api/channel/:id: anyone can view (optional login tells us if it's the owner)
router.get('/:id', auth.optional, async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!OBJECT_ID.test(id)) return res.status(404).json({ message: 'Channel not found.' });

        const user = await User.findById(id);
        if (!user || !user.channel.hasChannel) {
            return res.status(404).json({ message: 'Channel not found.' });
        }

        const isOwner = req.userId === String(user._id);
        const channel = await buildChannel(user, isOwner);
        channel.isSubscribed = Boolean(req.userId) && !isOwner
            && Boolean(await Subscription.exists({ subscriber: req.userId, channel: user._id }));
        res.json({ channel });
    } catch (err) {
        next(err);
    }
});

// PUT /api/channel/:id/subscription   body: { subscribed: true | false }
// Sets MY subscription to this state; repeating it is harmless.
router.put('/:id/subscription', auth, limits.write, async (req, res, next) => {
    try {
        const { id } = req.params;
        const { subscribed } = req.body;

        if (!OBJECT_ID.test(id)) return res.status(404).json({ message: 'Channel not found.' });
        if (typeof subscribed !== 'boolean') {
            return res.status(400).json({ message: '"subscribed" must be true or false.' });
        }
        if (id === req.userId) {
            return res.status(400).json({ message: 'You cannot subscribe to your own channel.' });
        }

        const owner = await User.findById(id).select('channel.hasChannel');
        if (!owner || !owner.channel.hasChannel) {
            return res.status(404).json({ message: 'Channel not found.' });
        }

        if (subscribed) {
            try {
                await Subscription.create({ subscriber: req.userId, channel: id });
            } catch (err) {
                if (err.code !== 11000) throw err; // duplicate key = already subscribed, which is fine
            }
        } else {
            await Subscription.deleteOne({ subscriber: req.userId, channel: id });
        }

        const subscribersCount = await Subscription.countDocuments({ channel: id });
        res.json({ subscribed, subscribersCount });
    } catch (err) {
        next(err);
    }
});

module.exports = router;