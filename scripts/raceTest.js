// Usage: node scripts/rateTest.js <token> <videoId>
// Sends 70 reaction requests; the "write" limit is 60 per 10 minutes.
const [token, id] = process.argv.slice(2);

(async () => {
    const statuses = {};
    for (let i = 0; i < 70; i++) {
        const res = await fetch(`http://localhost:5000/api/video/${id}/reaction`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ type: 'like' }),
        });
        statuses[res.status] = (statuses[res.status] || 0) + 1;
    }
    console.log(statuses); // e.g. { '200': 60, '429': 10 }
})();