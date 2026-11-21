// Usage: node scripts/syncModeration.js
// Asks Cloudinary which videos it approved or rejected and updates videos still "pending".
require('dotenv').config();
const mongoose = require('mongoose');
const cloudinary = require('cloudinary').v2;
const { destroyAsset } = require('../config/cloudinary'); // also configures the SDK
const Video = require('../models/Video');

const KIND = (process.env.MODERATION_VIDEO_RULE || 'aws_rek_video').split(':')[0];

async function listIds(status) {
    const ids = [];
    let cursor;
    do {
        const page = await cloudinary.api.resources_by_moderation(KIND, status, {
            resource_type: 'video',
            max_results: 100,
            next_cursor: cursor,
        });
        ids.push(...page.resources.map((r) => r.public_id));
        cursor = page.next_cursor;
    } while (cursor);
    return ids;
}

(async () => {
    await mongoose.connect(process.env.MONGODB_URI);

    const approved = await listIds('approved');
    const rejected = await listIds('rejected');

    const ok = await Video.updateMany(
        { videoPublicId: { $in: approved }, moderationStatus: 'pending' },
        { moderationStatus: 'approved', moderationReason: '' }
    );

    let removed = 0;
    for (const publicId of rejected) {
        const video = await Video.findOneAndUpdate(
            { videoPublicId: publicId, moderationStatus: 'pending' },
            { moderationStatus: 'rejected', moderationReason: 'Automatic moderation' }
        );
        if (video) {
            await destroyAsset(video.videoPublicId, 'video');
            await destroyAsset(video.thumbnailPublicId, 'image');
            removed++;
        }
    }

    console.log(`Approved: ${ok.modifiedCount}, rejected and removed: ${removed}`);
    await mongoose.disconnect();
})().catch((err) => { console.error(err); process.exit(1); });