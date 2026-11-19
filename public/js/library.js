"use strict";

// Uses: mountVideoList (feed.js), createVideoCard (cards.js), el, timeAgo, initials, avatarColor (ui.js)

const LIBRARY_PAGE_SIZE = 24;

// A round avatar (image or coloured initials) for a { name, username, avatarUrl } channel
function avatarBubble(channel, className) {
    const box = el("div", className);
    if (channel.avatarUrl) {
        const img = el("img");
        img.src = channel.avatarUrl;
        img.alt = "";
        img.loading = "lazy";
        box.appendChild(img);
    } else {
        box.textContent = initials(channel.name);
        box.style.background = avatarColor(channel.username);
    }
    return box;
}

/* ============================================================
   History
   ============================================================ */
function createHistoryCard(video) {
    const card = createVideoCard(video);
    card.classList.add("video-card--history");
    card.dataset.id = video.id;

    card.querySelector(".video-card__meta").appendChild(
        el("p", "video-card__stats", `Watched ${timeAgo(video.watchedAt)}`)
    );

    const remove = el("button", "card-remove");
    remove.type = "button";
    remove.title = "Remove from history";
    remove.setAttribute("aria-label", "Remove from history");
    remove.appendChild(el("i", "fa-solid fa-xmark"));
    card.appendChild(remove);
    return card;
}

const HISTORY_EMPTY = "Videos you watch while signed in will show up here.";

const historyList = mountVideoList({
    grid: $("historyGrid"),
    status: $("historyStatus"),
    moreBtn: $("historyMore"),
    makeCard: createHistoryCard,
    emptyText: HISTORY_EMPTY,
    fetchPage: async () => {
        const { history } = await api.get("/user/history"); // the server keeps at most 50
        return { videos: history, hasMore: false };
    },
});

$("historyGrid").addEventListener("click", async (e) => {
    const button = e.target.closest(".card-remove");
    if (!button) return;

    const card = button.closest(".video-card");
    button.disabled = true;
    try {
        await api.del(`/user/history/${card.dataset.id}`);
        card.remove();
        if ($("historyGrid").children.length === 0) {
            $("historyStatus").textContent = HISTORY_EMPTY;
            $("historyStatus").hidden = false;
        }
    } catch (err) {
        button.disabled = false;
        showToast(err.message, "error");
    }
});

$("historyClear").addEventListener("click", async () => {
    if (!confirm("Clear your entire watch history?")) return;
    try {
        await api.del("/user/history");
        historyList.reload();
        showToast("Watch history cleared.");
    } catch (err) {
        showToast(err.message, "error");
    }
});

App.register("history", { show: () => historyList.reload() });

/* ============================================================
   Liked videos
   ============================================================ */
const likedList = mountVideoList({
    grid: $("likedGrid"),
    status: $("likedStatus"),
    moreBtn: $("likedMore"),
    makeCard: createVideoCard,
    emptyText: "Videos you like will show up here.",
    fetchPage: (page) => api.get(`/user/liked?page=${page}&limit=${LIBRARY_PAGE_SIZE}`),
});

App.register("liked", { show: () => likedList.reload() });

/* ============================================================
   Subscriptions: channel strip + feed
   ============================================================ */
const subsState = { count: null };

const subsList = mountVideoList({
    grid: $("subsGrid"),
    status: $("subsStatus"),
    moreBtn: $("subsMore"),
    makeCard: createVideoCard,
    emptyText: () => (subsState.count === 0
        ? "You haven't subscribed to any channels yet. Subscribe to see their videos here."
        : "No new videos from your channels yet."),
    fetchPage: (page) => api.get(`/user/subscriptions/feed?page=${page}&limit=${LIBRARY_PAGE_SIZE}`),
});

function createStripChannel(channel) {
    const link = el("a", "strip-channel");
    link.href = `#channel/${channel.id}`;
    link.append(avatarBubble(channel, "strip-channel__avatar"), el("span", "strip-channel__name", channel.name));
    return link;
}

async function showSubscriptions() {
    try {
        const { channels } = await api.get("/user/subscriptions");
        subsState.count = channels.length;
        $("subsStrip").replaceChildren(...channels.map(createStripChannel));
        $("subsStrip").hidden = channels.length === 0;
    } catch {
        subsState.count = null;
        $("subsStrip").hidden = true;
    }
    subsList.reload();
}

App.register("subscriptions", { show: showSubscriptions });

/* ============================================================
   Library hub: a peek at History and Liked videos
   ============================================================ */
async function fillPreview(grid, status, request, emptyText) {
    grid.replaceChildren();
    status.hidden = true;
    try {
        const videos = await request();
        grid.append(...videos.slice(0, 8).map(createVideoCard));
        if (videos.length === 0) {
            status.textContent = emptyText;
            status.hidden = false;
        }
    } catch (err) {
        status.textContent = err.message;
        status.hidden = false;
    }
}

App.register("library", {
    show() {
        fillPreview($("libHistoryGrid"), $("libHistoryStatus"),
            async () => (await api.get("/user/history")).history,
            "Videos you watch while signed in will show up here.");
        fillPreview($("libLikedGrid"), $("libLikedStatus"),
            async () => (await api.get("/user/liked?limit=8")).videos,
            "Videos you like will show up here.");
    },
});