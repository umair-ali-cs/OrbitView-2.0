// Usage: node scripts/raceTest.js <token> <videoId>
// Fires 10 identical "like" requests at the same moment.
const [token, id] = process.argv.slice(2);

const send = () =>
    fetch(`http://localhost:5000/api/video/${id}/reaction`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ type: 'like' }),
    }).then((r) => r.json());

Promise.all(Array.from({ length: 10 }, send)).then((results) => {
    console.log(results.map((r) => r.likesCount ?? r.message));
});