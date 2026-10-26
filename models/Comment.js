const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema(
    {
        text: {
            type: String,
            required: [true, 'Comment text is required'],
            trim: true,
            maxlength: [1000, 'Comment cannot exceed 1000 characters'],
        },
        author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        video: { type: mongoose.Schema.Types.ObjectId, ref: 'Video', required: true },
    },
    { timestamps: true }
);

// Load a video's comments, newest first
commentSchema.index({ video: 1, createdAt: -1 });

module.exports = mongoose.model('Comment', commentSchema);