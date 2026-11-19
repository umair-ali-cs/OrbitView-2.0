"use strict";

// Uses: watchState (watch.js), plural + channelStatsText (channel.js),
// el, formatCount, timeAgo, initials, avatarColor (ui.js)

const COMMENT_PAGE_SIZE = 20;   // set to 2 temporarily to test "Show more comments"
const COMMENT_MAX = 1000;

/* ============================================================
   Subscribe button (shared by the watch page and the channel page)
   ============================================================ */
function paintSubscribeButton(button, subscribed) {
    button.classList.toggle("subscribe-btn--on", subscribed);
    button.setAttribute("aria-pressed", String(subscribed));
    button.textContent = subscribed ? "Subscribed" : "Subscribe";
}

async function toggleSubscription(channelId, currentlySubscribed, button, onDone) {
    if (!Auth.requireLogin("Sign in to subscribe to channels.")) return;

    button.disabled = true;
    try {
        const { subscribed, subscribersCount } = await api.put(
            `/channel/${channelId}/subscription`,
            { subscribed: !currentlySubscribed }
        );
        onDone(subscribed, subscribersCount);
        window.dispatchEvent(new CustomEvent("subscriptions:changed"));
    } catch (err) {
        showToast(err.message, "error");
    } finally {
        button.disabled = false;
    }
}

/* ---- Watch page ---- */
$("wSubscribe").addEventListener("click", () => {
    const video = watchState.video;
    if (!video) return;

    toggleSubscription(video.owner.id, Boolean(video.isSubscribed), $("wSubscribe"), (subscribed, count) => {
        const current = watchState.video;
        if (!current || current.owner.id !== video.owner.id) return; // user moved on
        current.isSubscribed = subscribed;
        current.owner.subscribersCount = count;
        $("wSubs").textContent = plural(count, "subscriber");
        paintSubscribeButton($("wSubscribe"), subscribed);
    });
});

/* ---- Channel page ---- */
const channelSub = { data: null };

function renderChannelSubscribe(channel) {
    channelSub.data = channel;
    $("chSubscribe").hidden = channel.isOwner;
    paintSubscribeButton($("chSubscribe"), Boolean(channel.isSubscribed));
}

$("chSubscribe").addEventListener("click", () => {
    const channel = channelSub.data;
    if (!channel) return;

    toggleSubscription(channel.id, Boolean(channel.isSubscribed), $("chSubscribe"), (subscribed, count) => {
        if (channelSub.data !== channel) return;
        channel.isSubscribed = subscribed;
        channel.subscribersCount = count;
        $("chStats").textContent = channelStatsText(channel);
        renderAbout(channel);
        paintSubscribeButton($("chSubscribe"), subscribed);
    });
});

/* ============================================================
   Like / dislike (optimistic)
   ============================================================ */
let reactionSeq = 0; // only the newest click is allowed to write the final state

function paintReaction(button, countEl, kind, video) {
    const active = video.myReaction === kind;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    button.querySelector("i").className = `${active ? "fa-solid" : "fa-regular"} fa-thumbs-${kind === "like" ? "up" : "down"}`;
    countEl.textContent = formatCount(kind === "like" ? video.likesCount : video.dislikesCount);
}

function renderReactions(video) {
    paintReaction($("wLike"), $("wLikeCount"), "like", video);
    paintReaction($("wDislike"), $("wDislikeCount"), "dislike", video);
}

async function react(kind) {
    if (!Auth.requireLogin("Sign in to rate videos.")) return;

    const video = watchState.video;
    if (!video) return;

    const id = video.id;
    const before = video.myReaction;
    // Clicking the button you already pressed removes your reaction
    const wanted = before === kind ? "none" : kind;
    const snapshot = { myReaction: before, likesCount: video.likesCount, dislikesCount: video.dislikesCount };
    const seq = ++reactionSeq;

    // Show the result immediately...
    video.likesCount += (wanted === "like") - (before === "like");
    video.dislikesCount += (wanted === "dislike") - (before === "dislike");
    video.myReaction = wanted === "none" ? null : wanted;
    renderReactions(video);

    // ...then let the server have the final word
    try {
        const result = await api.put(`/video/${id}/reaction`, { type: wanted });
        const current = watchState.video;
        if (seq !== reactionSeq || !current || current.id !== id) return;
        Object.assign(current, {
            myReaction: result.reaction,
            likesCount: result.likesCount,
            dislikesCount: result.dislikesCount,
        });
        renderReactions(current);
    } catch (err) {
        const current = watchState.video;
        if (seq === reactionSeq && current && current.id === id) {
            Object.assign(current, snapshot); // roll back
            renderReactions(current);
        }
        showToast(err.message, "error");
    }
}

$("wLike").addEventListener("click", () => react("like"));
$("wDislike").addEventListener("click", () => react("dislike"));

/* ============================================================
   Everything on the watch page that depends on the viewer
   ============================================================ */
function renderEngagement(video, isOwner) {
    renderReactions(video);

    $("wSubscribe").hidden = isOwner || !video.owner.id;
    paintSubscribeButton($("wSubscribe"), Boolean(video.isSubscribed));

    $("commentInput").placeholder = Auth.isLoggedIn() ? "Add a comment..." : "Sign in to add a comment...";

    const me = Auth.user();
    const slot = $("commentMe");
    if (me) {
        paintAvatar(slot, me); // from auth.js
    } else {
        slot.replaceChildren(el("i", "fa-regular fa-user"));
        slot.style.background = "";
    }
}

/* ============================================================
   Comments
   ============================================================ */
const commentState = { videoId: null, page: 1, total: 0, token: 0, ids: new Set() };

function updateCommentsTitle() {
    const n = commentState.total;
    $("commentsTitle").replaceChildren("Comments", el("span", "comments-count", ` · ${formatCount(n)}`));
    if (watchState.video) watchState.video.commentsCount = n;
}

function setCommentStatus(text) {
    $("commentStatus").hidden = !text;
    $("commentStatus").textContent = text || "";
}

function resetCommentForm() {
    $("commentInput").value = "";
    $("commentInput").style.height = "";
    $("commentActions").hidden = true;
    $("commentSubmit").disabled = true;
    $("commentCounter").textContent = `0 / ${COMMENT_MAX}`;
}

function createCommentNode(c) {
    const item = el("div", "comment");
    item.dataset.id = c.id;

    const avatar = el("span", "video-card__avatar comment__avatar");
    if (c.author.avatarUrl) {
        const img = el("img");
        img.src = c.author.avatarUrl;
        img.alt = "";
        img.loading = "lazy";
        avatar.appendChild(img);
    } else {
        avatar.textContent = initials(c.author.name);
        avatar.style.background = avatarColor(c.author.username);
    }

    const head = el("div", "comment__head");
    head.append(el("span", "comment__author", c.author.name), el("span", "comment__time", timeAgo(c.createdAt)));

    const body = el("div", "comment__body");
    body.append(head, el("p", "comment__text", c.text)); // textContent: comments can never inject HTML

    item.append(avatar, body);

    if (c.canDelete) {
        const del = el("button", "comment__delete");
        del.type = "button";
        del.title = "Delete comment";
        del.setAttribute("aria-label", "Delete comment");
        del.appendChild(el("i", "fa-solid fa-trash"));
        item.appendChild(del);
    }
    return item;
}

async function fetchComments(append) {
    const id = commentState.videoId;
    if (!id) return;
    const thisToken = ++commentState.token;

    setCommentStatus("");
    $("commentMore").hidden = true;
    if (!append) {
        commentState.page = 1;
        commentState.ids.clear();
        $("commentList").replaceChildren();
    }

    try {
        const data = await api.get(`/comments/video/${id}?page=${commentState.page}&limit=${COMMENT_PAGE_SIZE}`);
        if (thisToken !== commentState.token) return;

        commentState.total = data.total;
        updateCommentsTitle();

        // Offset paging can repeat a comment if new ones arrived meanwhile: skip what we already show
        for (const c of data.comments) {
            if (commentState.ids.has(c.id)) continue;
            commentState.ids.add(c.id);
            $("commentList").appendChild(createCommentNode(c));
        }

        if (commentState.ids.size === 0) setCommentStatus("No comments yet. Be the first!");
        $("commentMore").hidden = !data.hasMore;
    } catch (err) {
        if (thisToken !== commentState.token) return;
        if (append) { commentState.page--; $("commentMore").hidden = false; }
        setCommentStatus(err.message);
    }
}

function resetComments() {
    commentState.token++; // invalidates anything still in flight
    Object.assign(commentState, { videoId: null, page: 1, total: 0 });
    commentState.ids.clear();
    $("commentList").replaceChildren();
    setCommentStatus("");
    $("commentMore").hidden = true;
    resetCommentForm();
    $("commentsTitle").textContent = "Comments";
}

function startComments(video) {
    resetComments();
    commentState.videoId = video.id;
    commentState.total = video.commentsCount || 0;
    updateCommentsTitle();
    fetchComments(false);
}

$("commentMore").addEventListener("click", () => {
    commentState.page++;
    fetchComments(true);
});

/* ---- The comment box ---- */
const commentInput = $("commentInput");

commentInput.addEventListener("focus", () => {
    if (!Auth.requireLogin("Sign in to comment.")) { commentInput.blur(); return; }
    $("commentActions").hidden = false;
});

commentInput.addEventListener("input", () => {
    commentInput.style.height = "auto";
    commentInput.style.height = `${commentInput.scrollHeight}px`; // grows with the text
    $("commentCounter").textContent = `${commentInput.value.length} / ${COMMENT_MAX}`;
    $("commentSubmit").disabled = commentInput.value.trim() === "";
});

commentInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) $("commentForm").requestSubmit();
});

$("commentCancel").addEventListener("click", resetCommentForm);

$("commentForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = commentState.videoId;
    const text = commentInput.value.trim();
    if (!id || !text) return;
    if (!Auth.requireLogin("Sign in to comment.")) return;

    $("commentSubmit").disabled = true;
    try {
        const { comment } = await api.post(`/comments/video/${id}`, { text });
        if (commentState.videoId !== id) return;

        commentState.total++;
        commentState.ids.add(comment.id);
        $("commentList").prepend(createCommentNode(comment)); // newest first
        setCommentStatus("");
        updateCommentsTitle();
        resetCommentForm();
    } catch (err) {
        showToast(err.message, "error");
        $("commentSubmit").disabled = false;
    }
});

/* ---- Deleting (event delegation: one listener for the whole list) ---- */
$("commentList").addEventListener("click", async (e) => {
    const button = e.target.closest(".comment__delete");
    if (!button) return;

    const item = button.closest(".comment");
    if (!confirm("Delete this comment?")) return;

    button.disabled = true;
    try {
        await api.del(`/comments/${item.dataset.id}`);
        commentState.ids.delete(item.dataset.id);
        item.remove();
        commentState.total = Math.max(0, commentState.total - 1);
        updateCommentsTitle();
        if (commentState.ids.size === 0) setCommentStatus("No comments yet. Be the first!");
    } catch (err) {
        button.disabled = false;
        showToast(err.message, "error");
    }
});

/* ============================================================
   Signing in or out while a page is open
   ============================================================ */
async function refreshWatchEngagement() {
    const id = watchState.id;
    try {
        const { video, isOwner } = await api.get(`/video/${id}`);
        if (watchState.id !== id) return;

        Object.assign(watchState.video, {
            myReaction: video.myReaction,
            isSubscribed: video.isSubscribed,
            likesCount: video.likesCount,
            dislikesCount: video.dislikesCount,
            commentsCount: video.commentsCount,
        });
        watchState.video.owner.subscribersCount = video.owner.subscribersCount;
        watchState.isOwner = isOwner;

        $("wSubs").textContent = plural(video.owner.subscribersCount, "subscriber");
        $("wOwnerActions").hidden = !isOwner;
        renderEngagement(watchState.video, isOwner);
        fetchComments(false); // delete buttons depend on who is looking
    } catch (err) {
        if (err.status === 404) showWatch([id]); // e.g. a private video after signing out
    }
}

async function refreshChannelEngagement() {
    const channel = channelSub.data;
    try {
        const { channel: fresh } = await api.get(`/channel/${channel.id}`);
        if (channelSub.data !== channel) return;
        Object.assign(channel, fresh);
        renderChannelSubscribe(channel);
        $("chActions").hidden = !channel.isOwner;
        $("chStats").textContent = channelStatsText(channel);
        renderAbout(channel);
    } catch {
        // leave the page as it is
    }
}

window.addEventListener("auth:change", () => {
    if (watchState.id) refreshWatchEngagement();
    if (channelSub.data && $("page-channel").classList.contains("active")) refreshChannelEngagement();
});