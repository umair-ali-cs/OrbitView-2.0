const express = require('express');
const cloudinary = require('cloudinary').v2;
const Video = require('../models/Video');
const { destroyAsset } = require('../config/cloudinary');

const router = express.Router();

// "Explicit Nudity, Violence": the main categories Rekognition found
function reasonFrom(payload) {
    const labels = payload.moderation_response?.moderation_labels || [];
    const names = labels.map((l) => l.moderation_label?.parent_name || l.moderation_label?.name).filter(Boolean);
    return [...new Set(names)].slice(0, 3).join(', ') || 'Automatic moderation';
}

async function applyModerationResult(payload) {
    const status = payload.moderation_status || payload.moderation_response?.moderation_status;
    const publicId = payload.public_id;
    if (!publicId || !['approved', 'rejected'].includes(status)) return;

    // Only videos still waiting: a repeated notification, or a manual decision, is never overwritten
    const video = await Video.findOneAndUpdate(
        { videoPublicId: publicId, moderationStatus: 'pending' },
        {
            moderationStatus: status,
            moderationReason: status === 'rejected' ? reasonFrom(payload) : '',
        }
    );
    if (!video) return; // unknown or already handled (or the owner deleted it)

    if (status === 'rejected') {
        await Promise.all([
            destroyAsset(video.videoPublicId, 'video'),
            destroyAsset(video.thumbnailPublicId, 'image'),
        ]);
    }
}

// POST /api/webhooks/cloudinary
// The raw body is needed: the signature covers the exact bytes Cloudinary sent.
router.post('/cloudinary', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    const signature = req.get('x-cld-signature');
    const timestamp = req.get('x-cld-timestamp');
    if (!signature || !timestamp) return res.status(400).send('Missing signature headers');

    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    if (!cloudinary.utils.verifyNotificationSignature(rawBody, Number(timestamp), signature)) {
        return res.status(401).send('Invalid signature');
    }

    let payload;
    try {
        payload = JSON.parse(rawBody);
    } catch {
        return res.status(400).send('Invalid JSON');
    }

    try {
        if (payload.notification_type === 'moderation') await applyModerationResult(payload);
        res.sendStatus(200);
    } catch (err) {
        console.error('Moderation webhook failed:', err);
        res.sendStatus(500); // Cloudinary retries a few times
    }
});

module.exports = router;