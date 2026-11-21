const cloudinary = require('cloudinary').v2;

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
});

// A frame cut from the video at `offset` seconds. It keeps the video's own shape
// (landscape stays landscape, a vertical Short stays vertical), max 1280px either way.
function thumbnailTransformation(offset) {
    return { start_offset: offset, width: 1280, height: 1280, crop: 'limit' };
}

// Videos shorter than 2 seconds use their first frame
const thumbnailOffset = (duration) => (duration > 2 ? 2 : 0);

// Upload a video from a temp file. The thumbnail is generated during upload (eager).
// With moderation on, Cloudinary also checks the video and notifies /api/webhooks/cloudinary.
function uploadVideo(filePath, folder) {
    const options = {
        folder,
        resource_type: 'video',
        eager: [{ ...thumbnailTransformation(2), format: 'jpg' }],
        eager_async: true,
        timeout: 120000,
    };

    if (process.env.MODERATION_ENABLED === 'true') {
        options.moderation = process.env.MODERATION_VIDEO_RULE || 'aws_rek_video';
        if (process.env.PUBLIC_URL) {
            options.notification_url = `${process.env.PUBLIC_URL}/api/webhooks/cloudinary`;
        }
    }

    return cloudinary.uploader.upload(filePath, options);
}

// Upload an image from a temp file, shrinking anything wider than maxWidth
function uploadImage(filePath, folder, maxWidth = 1920) {
    return cloudinary.uploader.upload(filePath, {
        folder,
        resource_type: 'image',
        transformation: [{ width: maxWidth, crop: 'limit' }],
        timeout: 60000,
    });
}

// URL of the generated thumbnail. `format: 'jpg'` is a TOP-LEVEL option here:
// that is what puts ".jpg" at the end of the URL.
function videoThumbnailUrl(publicId, duration = 0) {
    return cloudinary.url(publicId, {
        resource_type: 'video',
        secure: true,
        format: 'jpg',
        transformation: [thumbnailTransformation(thumbnailOffset(duration))],
    });
}

// Never throws: a failed cleanup must not break the user's request
async function destroyAsset(publicId, resourceType = 'image') {
    if (!publicId) return;
    try {
        await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, invalidate: true });
    } catch (err) {
        console.error('Cloudinary delete failed:', publicId, err.message);
    }
}

module.exports = { uploadVideo, uploadImage, videoThumbnailUrl, destroyAsset };