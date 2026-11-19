const multer = require('multer');
const { LIMITS } = require('./upload');

const MULTER_ERRORS = {
    LIMIT_FILE_SIZE: [413, `File is too large. Videos up to ${LIMITS.videoMB} MB, images up to ${LIMITS.imageMB} MB.`],
    LIMIT_UNEXPECTED_FILE: [400, 'Unexpected file field.'],
};

// Unknown /api routes get JSON, not an HTML page
function apiNotFound(req, res) {
    res.status(404).json({ message: 'API route not found.' });
}

// Express recognizes an error handler by its 4 parameters
function errorHandler(err, req, res, next) {
    if (res.headersSent) return next(err);

    // Problems with the request body itself
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ message: 'Invalid JSON in the request.' });
    }
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ message: 'Request is too large.' });
    }

    if (err instanceof multer.MulterError) {
        const [status, message] = MULTER_ERRORS[err.code] || [400, err.message];
        return res.status(status).json({ message });
    }

    // Mongoose: a field broke a schema rule, or an id/value had the wrong shape
    if (err.name === 'ValidationError' && err.errors) {
        return res.status(400).json({ message: Object.values(err.errors)[0].message });
    }
    if (err.name === 'CastError') {
        return res.status(400).json({ message: 'Invalid value in the request.' });
    }

    // Errors we threw on purpose (upload validation, etc.)
    if (err.status && err.status < 500) {
        return res.status(err.status).json({ message: err.message });
    }

    // Cloudinary SDK errors carry http_code
    if (err.http_code) {
        console.error('Cloudinary error:', err.message);
        return err.http_code === 400
            ? res.status(400).json({ message: err.message })
            : res.status(502).json({ message: 'Media storage error. Please try again.' });
    }

    // Never send internals to the client
    console.error('Unhandled error:', err);
    res.status(500).json({ message: 'Something went wrong on the server.' });
}

module.exports = { apiNotFound, errorHandler };