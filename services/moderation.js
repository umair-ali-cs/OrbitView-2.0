const OPENAI_URL = 'https://api.openai.com/v1/moderations';

const MODERATION_ENABLED = process.env.MODERATION_ENABLED === 'true';

// Add to any public video query: hides videos still being checked, and rejected ones.
// $nin also matches older videos that don't have the field, so they stay visible.
const NOT_BLOCKED = { moderationStatus: { $nin: ['pending', 'rejected'] } };

const httpError = (status, message) => Object.assign(new Error(message), { status });

// Ask OpenAI. Returns null (fail open) if no key is set or the service is unavailable.
async function askOpenAI(input) {
    const key = process.env.OPENAI_API_KEY;
    if (!key) return null;

    try {
        const res = await fetch(OPENAI_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
            body: JSON.stringify({ model: 'omni-moderation-latest', input }),
            signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
            console.warn('OpenAI moderation unavailable, skipping check. Status:', res.status);
            return null;
        }
        const data = await res.json();
        return data.results?.[0] || null;
    } catch (err) {
        console.warn('OpenAI moderation error, skipping check:', err.message);
        return null;
    }
}

function summarize(result) {
    if (!result) return { flagged: false, categories: [] };
    const categories = Object.entries(result.categories || {})
        .filter(([, on]) => on)
        .map(([name]) => name);
    return { flagged: Boolean(result.flagged), categories };
}

// Throws a 400 if the text breaks the guidelines. `parts` may contain undefined values.
async function assertTextAllowed(parts, what = 'text') {
    const text = parts.filter(Boolean).join('\n').slice(0, 10000);
    if (!text.trim()) return;

    const { flagged, categories } = summarize(await askOpenAI(text));
    if (flagged) {
        throw httpError(
            400,
            `Your ${what} may violate our community guidelines (${categories.join(', ')}). Please edit it and try again.`
        );
    }
}

// Same for an image that is already online (a Cloudinary URL)
async function assertImageUrlAllowed(url, what = 'image') {
    if (!url) return;
    const { flagged, categories } = summarize(
        await askOpenAI([{ type: 'image_url', image_url: { url } }])
    );
    if (flagged) {
        throw httpError(
            400,
            `That ${what} may violate our community guidelines (${categories.join(', ')}). Please choose another.`
        );
    }
}

module.exports = { MODERATION_ENABLED, NOT_BLOCKED, assertTextAllowed, assertImageUrlAllowed };