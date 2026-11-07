const express = require('express');
const User = require('../models/User');
const Video = require('../models/Video');
const Comment = require('../models/Comment');
const Interaction = require('../models/Interaction');
const Subscription = require('../models/Subscription');
const auth = require('../middleware/auth');
const { uploadVideoFields, uploadThumbnail, removeTempFiles } = require('../middleware/upload');
const { uploadVideo, uploadImage, videoThumbnailUrl, destroyAsset } = require('../config/cloudinary');

const router = express.Router();

const { CATEGORIES } = Video;
const VISIBILITIES = ['public', 'unlisted', 'private'];
const OBJECT_ID = /^[a-f\d]{24}$/i;
const OWNER_FIELDS = 'username channel.name channel.avatar.url';
const MAX_SHORT_SECONDS = 60;

/* ============================================================
   Helpers
   ============================================================ */

// The public shape of a video (no Cloudinary ids)
function serializeVideo(v) {
    const owner = v.owner && v.owner._id
        ? {
            id: v.owner._id,
            username: v.owner.username,
            name: v.owner.channel?.name || v.owner.username,
            avatarUrl: v.owner.channel?.avatar?.url || '',
        }
        : { id: null, username: 'unknown', name: 'Unknown channel', avatarUrl: '' };

    return {
        id: v._id,
        title: v.title,
        description: v.description,
        videoUrl: v.videoUrl,
        thumbnailUrl: v.thumbnailUrl,
        duration: v.duration,
        views: v.views,
        likesCount: v.likesCount,
        dislikesCount: v.dislikesCount,
        tags: v.tags,
        category: v.category,
        visibility: v.visibility,
        isShort: v.isShort,
        createdAt: v.createdAt,
        owner,
    };
}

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
router.post('/', auth, uploadVideoFields, async (req, res, next) => {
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
            thumbnailUrl = t.secure_url;
            thumbnailPublicId = t.public_id;
        }

        const video = await Video.create({
            ...data,
            owner: req.userId,
            videoUrl: result.secure_url,
            videoPublicId: result.public_id,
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
        const filter = { visibility: 'public', ...typeFilter(req.query.type) };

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
        const docs = await Video.find(
            { $text: { $search: q }, visibility: 'public' },
            { score: { $meta: 'textScore' } }
        )
            .sort({ score: { $meta: 'textScore' } })
            .skip(skip)
            .limit(limit + 1)
            .populate('owner', OWNER_FIELDS);

        res.json({
            videos: docs.slice(0, limit).map(serializeVideo),
            page,
            hasMore: docs.length > limit,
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
        if (req.userId !== userId) filter.visibility = 'public';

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
        // Private videos look like they don't exist to everyone but the owner
        if (video.visibility === 'private' && !isOwner) {
            return res.status(404).json({ message: 'Video not found.' });
        }

        const data = serializeVideo(video);
        if (data.owner.id) {
            data.owner.subscribersCount = await Subscription.countDocuments({ channel: data.owner.id });
        }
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
            { _id: id, visibility: { $in: ['public', 'unlisted'] } },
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

        Object.assign(video, data);

        let oldThumbnailId = '';
        const thumbFile = req.files?.thumbnail?.[0];
        if (thumbFile) {
            const t = await uploadImage(thumbFile.path, 'orbitview/thumbnails', 1280);
            uploaded.push({ publicId: t.public_id, resourceType: 'image' });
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