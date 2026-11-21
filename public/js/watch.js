"use strict";

// Reuses IMAGE_TYPES, IMAGE_MAX_BYTES (channel.js), plural (channel.js),
// thumbNode, createAvatar (cards.js)

const player = $("watchPlayer");
const watchState = { id: null, video: null, isOwner: false, viewCounted: false, loadId: 0, newThumb: null };

let moderationTimer = null;

// While the owner's video is still being checked, look again every few seconds
function watchModeration(video) {
    clearTimeout(moderationTimer);
    if (video.moderationStatus !== "pending") return;

    let tries = 0;
    const check = async () => {
        if (watchState.id !== video.id || ++tries > 40) return;
        try {
            const { video: fresh } = await api.get(`/video/${video.id}`);
            if (fresh.moderationStatus !== "pending") return showWatch([video.id]);
        } catch {
            // keep trying
        }
        moderationTimer = setTimeout(check, 8000);
    };
    moderationTimer = setTimeout(check, 8000);
}


const viewsLabel = (n) => `${n.toLocaleString()} ${n === 1 ? "view" : "views"}`;

function setWatchMessage(text) {
    $("watchState").hidden = !text;
    $("watchState").textContent = text || "";
}

/* ============================================================
   Render
   ============================================================ */
function renderMeta() {
    const v = watchState.video;
    const date = new Date(v.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
    const parts = [viewsLabel(v.views), date, v.category];
    if (v.visibility !== "public") parts.push(v.visibility === "private" ? "Private" : "Unlisted");
    $("wMeta").textContent = parts.join(" · ");
}

function renderWatchInfo(video, isOwner) {

    const banner = $("wModBanner");
    banner.hidden = !video.moderationStatus || video.moderationStatus === "approved";
    banner.classList.toggle("mod-banner--bad", video.moderationStatus === "rejected");
    banner.textContent = video.moderationStatus === "pending"
        ? "We're checking this video. Other people will see it once it passes automatic moderation."
        : video.moderationStatus === "rejected"
            ? `This video was rejected by automatic moderation (${video.moderationReason || "guidelines"}) and isn't public. You can delete it.`
            : "";
    $("playerBox").hidden = video.moderationStatus === "rejected";

    document.title = `${video.title} - OrbitView`;
    $("playerBox").classList.toggle("player-box--short", video.isShort);
    $("wTitle").textContent = video.title;

    $("wAvatarSlot").replaceChildren(createAvatar(video.owner));
    $("wChannel").textContent = video.owner.name;
    $("wChannel").href = `#channel/${video.owner.id}`;
    $("wSubs").textContent = plural(video.owner.subscribersCount || 0, "subscriber");

    renderMeta();

    const desc = $("wDesc");
    desc.textContent = video.description;
    desc.hidden = !video.description;
    desc.classList.remove("expanded");
    const long = video.description.length > 160 || video.description.split("\n").length > 3;
    $("wDescToggle").hidden = !long;
    $("wDescToggle").textContent = "Show more";

    $("wTags").replaceChildren(...video.tags.map((tag) => {
        const link = el("a", "watch-tag", `#${tag}`);
        link.href = `#search/${encodeURIComponent(tag)}`;
        return link;
    }));

    $("wOwnerActions").hidden = !isOwner;
    renderEngagement(video, isOwner); // defined in engagement.js
}

function renderWatchInfo(video, isOwner) {
    document.title = `${video.title} - OrbitView`;
    $("playerBox").classList.toggle("player-box--short", video.isShort);
    $("wTitle").textContent = video.title;

    $("wAvatarSlot").replaceChildren(createAvatar(video.owner));
    $("wChannel").textContent = video.owner.name;
    $("wChannel").href = `#channel/${video.owner.id}`;
    $("wSubs").textContent = plural(video.owner.subscribersCount || 0, "subscriber");

    renderMeta();

    const desc = $("wDesc");
    desc.textContent = video.description;
    desc.hidden = !video.description;
    desc.classList.remove("expanded");

    const long = video.description.length > 160 || video.description.split("\n").length > 3;
    $("wDescToggle").hidden = !long;
    $("wDescToggle").textContent = "...more";

    $("wShare").dataset.share = videoHref(video);

    $("wTags").replaceChildren(...video.tags.map((tag) => {
        const link = el("a", "watch-tag", `#${tag}`);
        link.href = `#search/${encodeURIComponent(tag)}`;
        return link;
    }));

    $("wOwnerActions").hidden = !isOwner;
    renderEngagement(video, isOwner); // defined in engagement.js
}

function createRecCard(video) {
    const card = el("article", `rec-card${video.isShort ? " rec-card--short" : ""}`);
    card.appendChild(thumbNode(video, "rec-card__thumb"));

    const meta = el("div", "rec-card__meta");
    const title = el("a", "rec-card__title", video.title);
    title.href = videoHref(video);
    const channel = el("a", "rec-card__channel", video.owner.name);
    channel.href = `#channel/${video.owner.id}`;
    const stats = el("p", "rec-card__stats", `${viewsLabel(video.views)} · ${timeAgo(video.createdAt)}`);

    meta.append(title, channel, stats);
    card.appendChild(meta);
    return card;
}

async function loadRecommendations(video, thisLoad) {
    $("recList").replaceChildren();
    $("recStatus").hidden = true;
    const type = video.isShort ? "short" : "video";

    try {
        // Same category first, then top up with the latest videos
        const same = await api.get(`/video?type=${type}&limit=13&category=${encodeURIComponent(video.category)}`);
        let items = same.videos.filter((v) => v.id !== video.id);

        if (items.length < 8) {
            const latest = await api.get(`/video?type=${type}&limit=13`);
            const seen = new Set([video.id, ...items.map((v) => v.id)]);
            items = items.concat(latest.videos.filter((v) => !seen.has(v.id)));
        }
        if (thisLoad !== watchState.loadId) return;

        items = items.slice(0, 12);
        $("recList").replaceChildren(...items.map(createRecCard));
        if (items.length === 0) {
            $("recStatus").textContent = "No other videos yet.";
            $("recStatus").hidden = false;
        }
    } catch {
        // Recommendations are a bonus: if they fail, the video still plays
    }
}

/* ============================================================
   Load / unload
   ============================================================ */
function resetWatch() {
    clearTimeout(moderationTimer);
    player.pause();
    player.removeAttribute("src");
    player.removeAttribute("poster");
    player.load(); // releases the network connection
    Object.assign(watchState, { id: null, video: null, viewCounted: false });
    resetComments();
    $("watchView").hidden = true;
}

async function showWatch(params) {
    const thisLoad = ++watchState.loadId;
    resetWatch();
    setWatchMessage("Loading video...");

    try {
        const { video, isOwner } = await api.get(`/video/${encodeURIComponent(params[0] || "")}`);
        if (thisLoad !== watchState.loadId) return;

        Object.assign(watchState, { id: video.id, video, isOwner, viewCounted: false });
        setWatchMessage("");

        if (video.moderationStatus !== "rejected") {
            if (video.thumbnailUrl) player.poster = video.thumbnailUrl;
            player.src = video.videoUrl;
        }
        renderWatchInfo(video, isOwner);
        $("watchView").hidden = false;
        startComments(video);

        loadRecommendations(video, thisLoad);
        watchModeration(video);
    } catch (err) {
        if (thisLoad !== watchState.loadId) return;
        setWatchMessage(err.status === 404 ? "Video not found." : err.message);
    }
}

// Count a view once per page load, when playback actually starts
player.addEventListener("play", async () => {
    if (!watchState.id || watchState.viewCounted) return;
    watchState.viewCounted = true;
    const id = watchState.id;

    try {
        const { views } = await api.post(`/video/${id}/view`, {});
        if (watchState.id === id) {
            watchState.video.views = views;
            renderMeta();
        }
    } catch {
        // A failed view count should never interrupt watching
    }
});

$("wDescToggle").addEventListener("click", () => {
    const expanded = $("wDesc").classList.toggle("expanded");
    $("wDescToggle").textContent = expanded ? "Show less" : "...more";
});

/* ============================================================
   Edit dialog (owner)
   ============================================================ */
function showEditMessage(text) {
    $("editMessage").textContent = text;
    $("editMessage").className = text ? "auth-message error" : "auth-message";
}

function openEditDialog() {
    const v = watchState.video;
    $("editTitle").value = v.title;
    $("editDescription").value = v.description;
    $("editTags").value = v.tags.join(", ");
    $("editCategory").value = v.category;
    document.querySelector(`input[name='editVisibility'][value='${v.visibility}']`).checked = true;

    watchState.newThumb = null;
    $("editThumbInfo").textContent = "Keeping the current thumbnail";
    showEditMessage("");

    $("editOverlay").classList.add("visible");
    document.body.style.overflow = "hidden";
    $("editTitle").focus();
}

function closeEditDialog() {
    $("editOverlay").classList.remove("visible");
    document.body.style.overflow = "";
}

async function submitEdit(e) {
    e.preventDefault();
    showEditMessage("");

    const title = $("editTitle").value.trim();
    if (!title) return showEditMessage("Title is required.");

    const data = new FormData();
    data.append("title", title);
    data.append("description", $("editDescription").value.trim());
    data.append("tags", $("editTags").value.trim());
    data.append("category", $("editCategory").value);
    data.append("visibility", document.querySelector("input[name='editVisibility']:checked").value);
    if (watchState.newThumb) data.append("thumbnail", watchState.newThumb);

    const button = $("editSubmit");
    setLoading(button, true);
    try {
        const { video } = await api.put(`/video/${watchState.id}`, data);
        // Keep what the edit response doesn't carry (my reaction, subscribe state, comment count)
        watchState.video = { ...watchState.video, ...video, owner: watchState.video.owner };
        renderWatchInfo(watchState.video, watchState.isOwner);
        closeEditDialog();
        showToast("Video updated.");
    } catch (err) {
        showEditMessage(err.message);
    } finally {
        setLoading(button, false);
    }
}

$("wEditBtn").addEventListener("click", openEditDialog);
$("editForm").addEventListener("submit", submitEdit);
$("editClose").addEventListener("click", closeEditDialog);
$("editCancel").addEventListener("click", closeEditDialog);
$("editOverlay").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeEditDialog(); });
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && $("editOverlay").classList.contains("visible")) closeEditDialog();
});

$("editThumbPick").addEventListener("click", () => $("editThumbInput").click());
$("editThumbInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;

    if (!IMAGE_TYPES.includes(file.type)) return showEditMessage("Thumbnail must be a JPG, PNG or WebP image.");
    if (file.size > IMAGE_MAX_BYTES) return showEditMessage("Thumbnail must be 5 MB or smaller.");

    showEditMessage("");
    watchState.newThumb = file;
    $("editThumbInfo").textContent = file.name;
});

/* ============================================================
   Delete (owner)
   ============================================================ */
$("wDeleteBtn").addEventListener("click", async () => {
    const ok = confirm("Delete this video permanently? Its comments and likes will be removed too.");
    if (!ok) return;

    const button = $("wDeleteBtn");
    button.disabled = true;
    try {
        await api.del(`/video/${watchState.id}`);
        showToast("Video deleted.");
        location.hash = `channel/${Auth.user().id}`;
    } catch (err) {
        showToast(err.message, "error");
    } finally {
        button.disabled = false;
    }
});

/* ============================================================
   Register with the router
   ============================================================ */
App.register("watch", { show: showWatch, hide: resetWatch });