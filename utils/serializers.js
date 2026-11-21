// The public shape of a video (no Cloudinary ids)
const OWNER_FIELDS = 'username channel.name channel.avatar.url';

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
        moderationStatus: v.moderationStatus || 'approved',
        moderationReason: v.moderationReason || '',
        isShort: v.isShort,
        createdAt: v.createdAt,
        owner,
    };
}

module.exports = { OWNER_FIELDS, serializeVideo };