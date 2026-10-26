const mongoose = require('mongoose');

const interactionSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        video: { type: mongoose.Schema.Types.ObjectId, ref: 'Video', required: true },
        type: { type: String, enum: ['like', 'dislike'], required: true },
    },
    { timestamps: true }
);

// One interaction per user per video: this is what prevents double voting
interactionSchema.index({ user: 1, video: 1 }, { unique: true });
// "Liked videos" page: all likes by a user, most recent first
interactionSchema.index({ user: 1, type: 1, updatedAt: -1 });

module.exports = mongoose.model('Interaction', interactionSchema);