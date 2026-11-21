// Usage: node scripts/webhookTest.js <videoPublicId> [approved|rejected] [bad]
// WARNING: "rejected" really deletes that video's Cloudinary files. Use a test video.
require('dotenv').config();
const crypto = require('crypto');

const [publicId, status = 'rejected', mode] = process.argv.slice(2);

const body = JSON.stringify({
    notification_type: 'moderation',
    public_id: publicId,
    moderation_status: status,
    moderation_kind: 'aws_rek_video',
    moderation_response: {
        moderation_labels: [{ timestamp: 1000, moderation_label: { confidence: 91.2, name: 'Violence', parent_name: '' } }],
    },
});

const timestamp = Math.floor(Date.now() / 1000);
// Cloudinary's signature is a plain SHA-1 of: body + timestamp + api secret
const signature = mode === 'bad'
    ? 'deadbeef'
    : crypto.createHash('sha1').update(body + timestamp + process.env.CLOUDINARY_API_SECRET).digest('hex');

fetch('http://localhost:5000/api/webhooks/cloudinary', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Cld-Timestamp': String(timestamp), 'X-Cld-Signature': signature },
    body,
}).then((res) => console.log('Server answered:', res.status));