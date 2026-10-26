const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema(
    {
        subscriber: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        channel: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    },
    { timestamps: true }
);

// A user can subscribe to a channel only once
subscriptionSchema.index({ subscriber: 1, channel: 1 }, { unique: true });
// Subscriber count: Subscription.countDocuments({ channel: id })
subscriptionSchema.index({ channel: 1 });

// Nobody can subscribe to themselves
subscriptionSchema.pre('validate', function () {
    if (this.subscriber && this.channel && this.subscriber.equals(this.channel)) {
        throw new Error('You cannot subscribe to your own channel');
    }
});

module.exports = mongoose.model('Subscription', subscriptionSchema);