const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const LIMITS = { videoMB: 100, imageMB: 5 };

const VIDEO_RULES = {
    exts: ['.mp4', '.mov', '.webm'],
    mimes: ['video/mp4', 'video/quicktime', 'video/webm'],
    error: 'Only MP4, MOV or WebM videos are allowed.',
};
const IMAGE_RULES = {
    exts: ['.jpg', '.jpeg', '.png', '.webp'],
    mimes: ['image/jpeg', 'image/png', 'image/webp'],
    error: 'Only JPG, PNG or WebP images are allowed.',
};

const httpError = (status, message) => Object.assign(new Error(message), { status });

// Files wait in the OS temp folder (not in RAM) until we send them to Cloudinary
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, os.tmpdir()),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase(); // already validated by fileFilter
        cb(null, `orbitview-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
});

function fileFilter(req, file, cb) {
    const rules = file.fieldname === 'video' ? VIDEO_RULES : IMAGE_RULES;
    const ext = path.extname(file.originalname).toLowerCase();
    if (rules.exts.includes(ext) && rules.mimes.includes(file.mimetype)) return cb(null, true);
    cb(httpError(400, rules.error));
}

const multerInstance = multer({
    storage,
    fileFilter,
    limits: { fileSize: LIMITS.videoMB * 1024 * 1024 }, // global ceiling; images get a stricter check below
});

// Delete any temp files this request left behind
function removeTempFiles(req) {
    const files = Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat();
    files.forEach((f) => fs.unlink(f.path, () => { }));
}

function makeUpload(fields) {
    const handler = multerInstance.fields(fields);
    return (req, res, next) => {
        handler(req, res, (err) => {
            if (err) return next(err);

            // Multer can't set a different size limit per field, so images are checked here
            const tooBig = Object.values(req.files || {}).flat().find(
                (f) => f.fieldname !== 'video' && f.size > LIMITS.imageMB * 1024 * 1024
            );
            if (tooBig) {
                removeTempFiles(req);
                return next(httpError(413, `Images must be ${LIMITS.imageMB} MB or smaller.`));
            }
            next();
        });
    };
}

module.exports = {
    LIMITS,
    removeTempFiles,
    uploadVideoFields: makeUpload([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]),
    uploadChannelImages: makeUpload([{ name: 'avatar', maxCount: 1 }, { name: 'cover', maxCount: 1 }]),
    uploadThumbnail: makeUpload([{ name: 'thumbnail', maxCount: 1 }]),
};