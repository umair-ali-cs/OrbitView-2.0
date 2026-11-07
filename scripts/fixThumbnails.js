require('dotenv').config();
const mongoose = require('mongoose');
const Video = require('../models/Video');
const { videoThumbnailUrl } = require('../config/cloudinary');

(async () => {
    await mongoose.connect(process.env.MONGODB_URI);

    // thumbnailPublicId is empty when the thumbnail was generated, not uploaded by the user
    const videos = await Video.find({ thumbnailPublicId: '' });
    for (const v of videos) {
        const thumbnailUrl = videoThumbnailUrl(v.videoPublicId, v.duration);
        await Video.updateOne({ _id: v._id }, { thumbnailUrl });
        console.log('fixed', v._id.toString(), thumbnailUrl);
    }

    console.log(`Done: ${videos.length} video(s) updated.`);
    await mongoose.disconnect();
})().catch((err) => { console.error(err); process.exit(1); });