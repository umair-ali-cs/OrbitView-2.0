const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const imageSchema = new mongoose.Schema(
    {
        url: { type: String, default: '' },
        publicId: { type: String, default: '' }, // needed to delete the file from Cloudinary later
    },
    { _id: false }
);

const historySchema = new mongoose.Schema(
    {
        video: { type: mongoose.Schema.Types.ObjectId, ref: 'Video', required: true },
        watchedAt: { type: Date, default: Date.now },
    },
    { _id: false }
);

const userSchema = new mongoose.Schema(
    {
        username: {
            type: String,
            required: [true, 'Username is required'],
            unique: true,
            trim: true,
            minlength: [3, 'Username must be at least 3 characters'],
            maxlength: [50, 'Username cannot exceed 50 characters'],
        },
        email: {
            type: String,
            required: [true, 'Email is required'],
            unique: true,
            lowercase: true,
            trim: true,
            match: [/.+@.+\..+/, 'Please enter a valid email address'],
        },
        password: {
            type: String,
            required: [true, 'Password is required'],
            minlength: [6, 'Password must be at least 6 characters'],
            select: false, // excluded from queries unless we ask: .select('+password')
        },

        // Embedded: always read together with the user
        channel: {
            hasChannel: { type: Boolean, default: false },
            name: {
                type: String,
                default: '',
                trim: true,
                maxlength: [100, 'Channel name cannot exceed 100 characters'],
            },
            description: {
                type: String,
                default: '',
                maxlength: [2000, 'Channel description cannot exceed 2000 characters'],
            },
            handle: {
                type: String,
                trim: true,
                lowercase: true,
                match: [/^[a-z0-9._-]{3,30}$/, 'Handle must be 3 to 30 characters: letters, numbers, dots, dashes or underscores.'],
            },
            avatar: { type: imageSchema, default: () => ({}) },
            cover: { type: imageSchema, default: () => ({}) },
            createdAt: { type: Date },
        },

        // Embedded and capped (we keep the latest 50 in the route logic)
        watchHistory: { type: [historySchema], default: [] },
        // Bumped when the password changes: tokens issued before the bump stop working
        tokenVersion: { type: Number, default: 0 },
    },
    { timestamps: true }
);

// sparse: channels without a handle are not indexed, so they never collide with each other
userSchema.index({ 'channel.handle': 1 }, { unique: true, sparse: true });

// Hash the password before saving, only when it changed.
// Validation (minlength) runs BEFORE this hook, so it checks the raw password.
userSchema.pre('save', async function () {
    if (!this.isModified('password')) return;
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

// Login: const user = await User.findOne({ email }).select('+password');
userSchema.methods.comparePassword = function (candidatePassword) {
    return bcrypt.compare(candidatePassword, this.password);
};

// Never send the password hash (or __v) in a JSON response
userSchema.set('toJSON', {
    transform: (doc, ret) => {
        delete ret.password;
        delete ret.__v;
        delete ret.tokenVersion;
        return ret;
    },
});

module.exports = mongoose.model('User', userSchema);