const mongoose = require('mongoose');

const CATEGORIES = [
    'Music',
    'Gaming',
    'Education',
    'Technology',
    'Entertainment',
    'Sports',
    'News',
    'Cooking',
    'Travel',
    'Other',
];

const videoSchema = new mongoose.Schema(
    {
        title: {
            type: String,
            required: [true, 'Title is required'],
            trim: true,
            maxlength: [100, 'Title cannot exceed 100 characters'],
        },
        description: {
            type: String,
            default: '',
            maxlength: [5000, 'Description cannot exceed 5000 characters'],
        },

        // Cloudinary: url to play/show, publicId to delete
        videoUrl: { type: String, required: true },
        videoPublicId: { type: String, required: true },
        thumbnailUrl: { type: String, default: '' },
        thumbnailPublicId: { type: String, default: '' },

        duration: { type: Number, default: 0 }, // seconds, returned by Cloudinary on upload
        views: { type: Number, default: 0, min: 0 },

        // Denormalized counters: kept in sync with Interaction using atomic $inc
        likesCount: { type: Number, default: 0, min: 0 },
        dislikesCount: { type: Number, default: 0, min: 0 },

        owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

        tags: [{ type: String, trim: true, lowercase: true }],
        category: { type: String, enum: CATEGORIES, default: 'Other' },
        visibility: { type: String, enum: ['public', 'unlisted', 'private'], default: 'public' },
        // Set by the moderation check. Videos made before this field existed count as approved.
        moderationStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'approved' },
        moderationReason: { type: String, default: '' },
        isShort: { type: Boolean, default: false },
    },
    { timestamps: true } // createdAt = upload date, updatedAt = last edit
);

// Indexes match our queries
videoSchema.index({ owner: 1, createdAt: -1 });                         // channel page
videoSchema.index({ visibility: 1, isShort: 1, createdAt: -1 });        // home feed, Shorts feed
videoSchema.index({ category: 1, createdAt: -1 });                      // category filter
videoSchema.index(
    { title: 'text', tags: 'text', description: 'text' },
    { weights: { title: 10, tags: 5, description: 1 } }                   // search
);

module.exports = mongoose.model('Video', videoSchema);
module.exports.CATEGORIES = CATEGORIES;