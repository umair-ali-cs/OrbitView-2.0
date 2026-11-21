const express = require('express');
const Video = require('../models/Video');
const Comment = require('../models/Comment');
const auth = require('../middleware/auth');
const limits = require('../middleware/rateLimits');
const { NOT_BLOCKED, assertTextAllowed } = require('../services/moderation');
const router = express.Router();

const OBJECT_ID = /^[a-f\d]{24}$/i;
const AUTHOR_FIELDS = 'username channel.name channel.avatar.url';

// canDelete is computed for the person asking: the author, or the video's owner (moderation)
function serializeComment(c, viewerId, videoOwnerId) {
    const a = c.author;
    const authorId = a && a._id ? String(a._id) : null;

    return {
        id: c._id,
        text: c.text,
        createdAt: c.createdAt,
        author: authorId
            ? { id: a._id, username: a.username, name: a.channel?.name || a.username, avatarUrl: a.channel?.avatar?.url || '' }
            : { id: null, username: 'unknown', name: 'Deleted user', avatarUrl: '' },
        canDelete: Boolean(viewerId) && (viewerId === authorId || viewerId === String(videoOwnerId)),
    };
}

// A video this person is allowed to see (private ones: owner only), or null
async function getVisibleVideo(id, viewerId) {
    if (!OBJECT_ID.test(id)) return null;
    const video = await Video.findById(id).select('owner visibility moderationStatus');
    if (!video) return null;
    if (['pending', 'rejected'].includes(video.moderationStatus) && String(video.owner) !== viewerId) return null;
    if (video.visibility === 'private' && String(video.owner) !== viewerId) return null;
    return video;
}

/* GET /api/comments/video/:videoId?page=1&limit=20: newest first */
router.get('/video/:videoId', auth.optional, async (req, res, next) => {
    try {
        const video = await getVisibleVideo(req.params.videoId, req.userId);
        if (!video) return res.status(404).json({ message: 'Video not found.' });

        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
        const page = Math.max(parseInt(req.query.page, 10) || 1, 1);

        const [docs, total] = await Promise.all([
            Comment.find({ video: video._id })
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit + 1)
                .populate('author', AUTHOR_FIELDS),
            Comment.countDocuments({ video: video._id }),
        ]);

        res.json({
            comments: docs.slice(0, limit).map((c) => serializeComment(c, req.userId, video.owner)),
            total,
            page,
            hasMore: docs.length > limit,
        });
    } catch (err) {
        next(err);
    }
});

/* POST /api/comments/video/:videoId   body: { text } */
router.post('/video/:videoId', auth, limits.write, async (req, res, next) => {
    try {
        const video = await getVisibleVideo(req.params.videoId, req.userId);
        if (!video) return res.status(404).json({ message: 'Video not found.' });

        const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
        if (!text) return res.status(400).json({ message: 'Write something first.' });
        if (text.length > 1000) return res.status(400).json({ message: 'Comments cannot exceed 1000 characters.' });
        await assertTextAllowed([text], 'comment');

        const comment = await Comment.create({ text, author: req.userId, video: video._id });
        await comment.populate('author', AUTHOR_FIELDS);

        res.status(201).json({ comment: serializeComment(comment, req.userId, video.owner) });
    } catch (err) {
        next(err);
    }
});

/* DELETE /api/comments/:id: the author or the video's owner */
router.delete('/:id', auth, async (req, res, next) => {
    try {
        if (!OBJECT_ID.test(req.params.id)) return res.status(404).json({ message: 'Comment not found.' });

        const comment = await Comment.findById(req.params.id);
        if (!comment) return res.status(404).json({ message: 'Comment not found.' });

        const video = await Video.findById(comment.video).select('owner');
        const isAuthor = String(comment.author) === req.userId;
        const isVideoOwner = Boolean(video) && String(video.owner) === req.userId;

        if (!isAuthor && !isVideoOwner) {
            return res.status(403).json({ message: 'You can only delete your own comments.' });
        }

        await comment.deleteOne();
        res.json({ message: 'Comment deleted.' });
    } catch (err) {
        next(err);
    }
});

module.exports = router;