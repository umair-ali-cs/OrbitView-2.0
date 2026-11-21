const mongoose = require('mongoose');
const express = require('express');
const User = require('../models/User');
const Video = require('../models/Video');
const Comment = require('../models/Comment');
const Interaction = require('../models/Interaction');
const Subscription = require('../models/Subscription');
const auth = require('../middleware/auth');
const limits = require('../middleware/rateLimits');
const { serializeVideo, OWNER_FIELDS } = require('../utils/serializers');
const { uploadVideoFields, uploadThumbnail, removeTempFiles } = require('../middleware/upload');
const { uploadVideo, uploadImage, videoThumbnailUrl, destroyAsset } = require('../config/cloudinary');
const { MODERATION_ENABLED, NOT_BLOCKED, assertTextAllowed, assertImageUrlAllowed } = require('../services/moderation');

const router = express.Router();

const { CATEGORIES } = Video;
const VISIBILITIES = ['public', 'unlisted', 'private'];
const OBJECT_ID = /^[a-f\d]{24}$/i;
const MAX_SHORT_SECONDS = 60;

/* ============================================================
   Helpers
   ============================================================ */


function pageParams(query) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 24, 1), 50);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    return { limit, page, skip: (page - 1) * limit };
}

// ?type=short | video | (anything else = both)
function typeFilter(type) {
    if (type === 'short') return { isShort: true };
    if (type === 'video') return { isShort: false };
    return {};
}

// Fetch one extra row to learn whether another page exists
async function listVideos(filter, query) {
    const { limit, page, skip } = pageParams(query);
    const docs = await Video.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit + 1)
        .populate('owner', OWNER_FIELDS);

    return {
        videos: docs.slice(0, limit).map(serializeVideo),
        page,
        hasMore: docs.length > limit,
    };
}

// "nature, Forest ,nature" -> ["nature", "forest"]  (max 10 tags, 30 chars each)
function parseTags(raw) {
    const tags = String(raw)
        .split(',')
        .map((t) => t.trim().toLowerCase().slice(0, 30))
        .filter(Boolean);
    return [...new Set(tags)].slice(0, 10);
}

// Validate whichever text fields were sent. Returns { error } or { data }.
function parseMeta(body, requireTitle) {
    const data = {};

    if (body.title !== undefined || requireTitle) {
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        if (!title || title.length > 100) return { error: 'Title is required (max 100 characters).' };
        data.title = title;
    }
    if (body.description !== undefined) {
        const description = typeof body.description === 'string' ? body.description.trim() : '';
        if (description.length > 5000) return { error: 'Description cannot exceed 5000 characters.' };
        data.description = description;
    }
    if (body.tags !== undefined) data.tags = parseTags(body.tags);
    if (body.category !== undefined) {
        if (!CATEGORIES.includes(body.category)) return { error: 'Unknown category.' };
        data.category = body.category;
    }
    if (body.visibility !== undefined) {
        if (!VISIBILITIES.includes(body.visibility)) return { error: 'Unknown visibility.' };
        data.visibility = body.visibility;
    }
    return { data };
}

// Load a video the current user owns, or send the right error and return null
async function getOwnedVideo(req, res) {
    if (!OBJECT_ID.test(req.params.id)) {
        res.status(404).json({ message: 'Video not found.' });
        return null;
    }
    const video = await Video.findById(req.params.id);
    if (!video) {
        res.status(404).json({ message: 'Video not found.' });
        return null;
    }
    if (String(video.owner) !== req.userId) {
        res.status(403).json({ message: 'You can only change your own videos.' });
        return null;
    }
    return video;
}

/* ============================================================
   POST /api/video: upload
   ============================================================ */
router.post('/', auth, limits.upload, uploadVideoFields, async (req, res, next) => {
    const uploaded = []; // { publicId, resourceType } so we can undo on failure
    try {
        const user = await User.findById(req.userId).select('channel.hasChannel');
        if (!user) return res.status(401).json({ message: 'Account no longer exists. Please sign in again.' });
        if (!user.channel.hasChannel) {
            return res.status(403).json({ message: 'Create a channel before uploading videos.' });
        }

        const videoFile = req.files?.video?.[0];
        if (!videoFile) return res.status(400).json({ message: 'Attach a video file in the "video" field.' });

        // Validate BEFORE uploading anything
        const { error, data } = parseMeta(req.body, true);
        if (error) return res.status(400).json({ message: error });
        const isShort = req.body.isShort === 'true';
        await assertTextAllowed([data.title, data.description, (data.tags || []).join(' ')], 'title, description or tags');

        const result = await uploadVideo(videoFile.path, 'orbitview/videos');
        uploaded.push({ publicId: result.public_id, resourceType: 'video' });
        const duration = Math.round(result.duration || 0);

        if (isShort && duration > MAX_SHORT_SECONDS) {
            await destroyAsset(result.public_id, 'video');
            return res.status(400).json({ message: `Shorts must be ${MAX_SHORT_SECONDS} seconds or shorter.` });
        }

        // Custom thumbnail if sent, otherwise the frame Cloudinary generates
        let thumbnailUrl = videoThumbnailUrl(result.public_id, duration);
        let thumbnailPublicId = '';
        const thumbFile = req.files?.thumbnail?.[0];
        if (thumbFile) {
            const t = await uploadImage(thumbFile.path, 'orbitview/thumbnails', 1280);
            uploaded.push({ publicId: t.public_id, resourceType: 'image' });
            await assertImageUrlAllowed(t.secure_url, 'thumbnail'); // on failure the catch block removes both uploads
            thumbnailUrl = t.secure_url;
            thumbnailPublicId = t.public_id;
        }

        const video = await Video.create({
            ...data,
            owner: req.userId,
            videoUrl: result.secure_url,
            videoPublicId: result.public_id,
            moderationStatus: MODERATION_ENABLED ? 'pending' : 'approved',
            thumbnailUrl,
            thumbnailPublicId,
            duration,
            isShort,
        });

        await video.populate('owner', OWNER_FIELDS);
        res.status(201).json({ video: serializeVideo(video) });
    } catch (err) {
        await Promise.all(uploaded.map((u) => destroyAsset(u.publicId, u.resourceType)));
        next(err);
    } finally {
        removeTempFiles(req);
    }
});

/* ============================================================
   GET /api/video: home feed.   ?page=1&limit=24&type=video|short&category=Music
   ============================================================ */
router.get('/', async (req, res, next) => {
    try {
        const filter = { visibility: 'public', ...NOT_BLOCKED, ...typeFilter(req.query.type) };

        if (req.query.category) {
            if (!CATEGORIES.includes(req.query.category)) {
                return res.status(400).json({ message: 'Unknown category.' });
            }
            filter.category = req.query.category;
        }

        res.json(await listVideos(filter, req.query));
    } catch (err) {
        next(err);
    }
});

/* ============================================================
   GET /api/video/search?q=...   (declared BEFORE /:id)
   ============================================================ */
router.get('/search', async (req, res, next) => {
    try {
        const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
        if (q.length < 2) return res.status(400).json({ message: 'Type at least 2 characters to search.' });

        const { limit, page, skip } = pageParams(req.query);
        const filter = { $text: { $search: q }, visibility: 'public', ...NOT_BLOCKED };

        const [docs, total] = await Promise.all([
            Video.find(filter, { score: { $meta: 'textScore' } })
                .sort({ score: { $meta: 'textScore' } })
                .skip(skip)
                .limit(limit + 1)
                .populate('owner', OWNER_FIELDS),
            Video.countDocuments(filter),
        ]);

        res.json({
            videos: docs.slice(0, limit).map(serializeVideo),
            page,
            hasMore: docs.length > limit,
            total,
        });
    } catch (err) {
        next(err);
    }
});

/* ============================================================
   GET /api/video/channel/:userId?type=video|short
   Visitors see public videos; the owner sees everything.
   ============================================================ */
router.get('/channel/:userId', auth.optional, async (req, res, next) => {
    try {
        const { userId } = req.params;
        if (!OBJECT_ID.test(userId)) return res.status(404).json({ message: 'Channel not found.' });

        const filter = { owner: userId, ...typeFilter(req.query.type) };
        if (req.userId !== userId) Object.assign(filter, { visibility: 'public' }, NOT_BLOCKED);

        res.json(await listVideos(filter, req.query));
    } catch (err) {
        next(err);
    }
});

/* ============================================================
   GET /api/video/:id: everything the watch page needs
   ============================================================ */
router.get('/:id', auth.optional, async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!OBJECT_ID.test(id)) return res.status(404).json({ message: 'Video not found.' });

        const video = await Video.findById(id).populate('owner', OWNER_FIELDS);
        if (!video) return res.status(404).json({ message: 'Video not found.' });

        const isOwner = Boolean(req.userId) && String(video.owner?._id) === req.userId;

        const blocked = ['pending', 'rejected'].includes(video.moderationStatus);

        if ((video.visibility === 'private' || blocked) && !isOwner) {
            return res.status(404).json({ message: 'Video not found.' });
        }
        
        const data = serializeVideo(video);
        const ownerId = data.owner.id;

        const [subscribersCount, commentsCount, reaction, subscription] = await Promise.all([
            ownerId ? Subscription.countDocuments({ channel: ownerId }) : 0,
            Comment.countDocuments({ video: video._id }),
            req.userId ? Interaction.findOne({ user: req.userId, video: video._id }).select('type') : null,
            req.userId && ownerId ? Subscription.exists({ subscriber: req.userId, channel: ownerId }) : null,
        ]);

        data.owner.subscribersCount = subscribersCount;
        data.commentsCount = commentsCount;
        data.myReaction = reaction ? reaction.type : null;
        data.isSubscribed = Boolean(subscription);
        res.json({ video: data, isOwner });
    } catch (err) {
        next(err);
    }
});

/* ============================================================
   POST /api/video/:id/view: call once when playback starts.
   Counts the view and, if signed in, records watch history.
   ============================================================ */
router.post('/:id/view', auth.optional, async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!OBJECT_ID.test(id)) return res.status(404).json({ message: 'Video not found.' });

        const video = await Video.findOneAndUpdate(
            { _id: id, visibility: { $in: ['public', 'unlisted'] }, ...NOT_BLOCKED },
            { $inc: { views: 1 } }, // atomic: safe when many people watch at once
            { returnDocument: 'after', projection: 'views' }
        );
        if (!video) return res.status(404).json({ message: 'Video not found.' });

        if (req.userId) {
            // MongoDB can't $pull and $push the same field in one update, so two steps:
            // remove any older entry for this video, then put a fresh one first (keep 50).
            await User.updateOne({ _id: req.userId }, { $pull: { watchHistory: { video: id } } });
            await User.updateOne(
                { _id: req.userId },
                { $push: { watchHistory: { $each: [{ video: id, watchedAt: new Date() }], $position: 0, $slice: 50 } } }
            );
        }

        res.json({ views: video.views });
    } catch (err) {
        next(err);
    }
});

/* ============================================================
   PUT /api/video/:id/reaction   body: { type: "like" | "dislike" | "none" }
   Sets MY reaction to this state. Sending the same thing twice is harmless.
   ============================================================ */
const REACTIONS = ['like', 'dislike', 'none'];

router.put('/:id/reaction', auth, limits.write, async (req, res, next) => {
    const session = await mongoose.startSession();
    try {
        const { id } = req.params;
        const wanted = req.body.type;

        if (!OBJECT_ID.test(id)) return res.status(404).json({ message: 'Video not found.' });
        if (!REACTIONS.includes(wanted)) {
            return res.status(400).json({ message: 'type must be "like", "dislike" or "none".' });
        }

        const video = await Video.findById(id).select('owner visibility moderationStatus');
        const blocked = !video || ['pending', 'rejected'].includes(video.moderationStatus);
        if (blocked || (video.visibility === 'private' && String(video.owner) !== req.userId)) {
            return res.status(404).json({ message: 'Video not found.' });
        }

        // The interaction row and the counters change together, or not at all
        await session.withTransaction(async () => {
            const previous = await Interaction.findOne({ user: req.userId, video: id }).session(session);
            const before = previous ? previous.type : 'none';
            if (before === wanted) return; // nothing to change

            if (wanted === 'none') {
                await Interaction.deleteOne({ _id: previous._id }, { session });
            } else if (previous) {
                previous.type = wanted;
                await previous.save({ session });
            } else {
                await Interaction.create([{ user: req.userId, video: id, type: wanted }], { session });
            }

            // The +1/-1 comes from comparing the old state with the new one
            await Video.updateOne(
                { _id: id },
                {
                    $inc: {
                        likesCount: (wanted === 'like') - (before === 'like'),
                        dislikesCount: (wanted === 'dislike') - (before === 'dislike'),
                    },
                },
                { session }
            );
        });

        const counts = await Video.findById(id).select('likesCount dislikesCount');
        res.json({
            reaction: wanted === 'none' ? null : wanted,
            likesCount: counts.likesCount,
            dislikesCount: counts.dislikesCount,
        });
    } catch (err) {
        next(err);
    } finally {
        await session.endSession();
    }
});

/* ============================================================
   PUT /api/video/:id: edit (owner only). JSON or form-data.
   isShort can't change, because it depends on the real duration.
   ============================================================ */
router.put('/:id', auth, uploadThumbnail, async (req, res, next) => {
    const uploaded = [];
    try {
        const video = await getOwnedVideo(req, res);
        if (!video) return;

        const { error, data } = parseMeta(req.body, false);
        if (error) return res.status(400).json({ message: error });
        await assertTextAllowed([data.title, data.description, (data.tags || []).join(' ')], 'title, description or tags');

        Object.assign(video, data);

        let oldThumbnailId = '';
        const thumbFile = req.files?.thumbnail?.[0];
        if (thumbFile) {
            const t = await uploadImage(thumbFile.path, 'orbitview/thumbnails', 1280);
            uploaded.push({ publicId: t.public_id, resourceType: 'image' });
            await assertImageUrlAllowed(t.secure_url, 'thumbnail');
            oldThumbnailId = video.thumbnailPublicId;
            video.thumbnailUrl = t.secure_url;
            video.thumbnailPublicId = t.public_id;
        }

        await video.save();
        await destroyAsset(oldThumbnailId, 'image'); // after the save succeeded

        await video.populate('owner', OWNER_FIELDS);
        res.json({ video: serializeVideo(video) });
    } catch (err) {
        await Promise.all(uploaded.map((u) => destroyAsset(u.publicId, u.resourceType)));
        next(err);
    } finally {
        removeTempFiles(req);
    }
});

/* ============================================================
   DELETE /api/video/:id: owner only; removes everything attached
   ============================================================ */
router.delete('/:id', auth, async (req, res, next) => {
    try {
        const video = await getOwnedVideo(req, res);
        if (!video) return;

        // Database first: if a Cloudinary delete fails we are left with a stray file,
        // never with a record pointing at a missing file.
        await Promise.all([
            Video.deleteOne({ _id: video._id }),
            Comment.deleteMany({ video: video._id }),
            Interaction.deleteMany({ video: video._id }),
            User.updateMany({ 'watchHistory.video': video._id }, { $pull: { watchHistory: { video: video._id } } }),
        ]);

        await Promise.all([
            destroyAsset(video.videoPublicId, 'video'),
            destroyAsset(video.thumbnailPublicId, 'image'),
        ]);

        res.json({ message: 'Video deleted.' });
    } catch (err) {
        next(err);
    }
});


module.exports = router;