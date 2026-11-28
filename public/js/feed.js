"use strict";

const PAGE_SIZE = 24;          // set to 2 temporarily to test "Load more"
const SHORTS_ROW_SIZE = 12;

/* ============================================================
   mountVideoList: one component for every paginated list
   fetchPage(page) must resolve { videos, hasMore }
   ============================================================ */
function showSkeletons(grid, count = 8) {
    const cards = [];
    for (let i = 0; i < count; i++) {
        const card = el("div", "skeleton-card");
        card.append(el("div", "skeleton skeleton-thumb"), el("div", "skeleton skeleton-line"), el("div", "skeleton skeleton-line short"));
        cards.push(card);
    }
    grid.replaceChildren(...cards);
}

function mountVideoList({ grid, status, moreBtn, fetchPage, makeCard, emptyText }) {
    let page = 1;
    let requestId = 0; // ignore answers from requests that were replaced by newer ones

    const setStatus = (text) => {
        status.hidden = !text;
        status.textContent = text || "";
    };

    async function load(append) {
        const thisRequest = ++requestId;
        setStatus("");
        moreBtn.hidden = true;
        if (!append) showSkeletons(grid);

        try {
            const { videos, hasMore } = await fetchPage(page);
            if (thisRequest !== requestId) return;

            if (!append) grid.replaceChildren();
            grid.append(...videos.map(makeCard));

            if (!append && videos.length === 0) {
                setStatus(typeof emptyText === "function" ? emptyText() : emptyText);
            }
            moreBtn.hidden = !hasMore;
        } catch (err) {
            if (thisRequest !== requestId) return;
            if (append) { page--; moreBtn.hidden = false; } else { grid.replaceChildren(); }
            setStatus(err.message);
        }
    }

    moreBtn.addEventListener("click", () => { page++; load(true); });

    return {
        reload() { page = 1; return load(false); },
        clear(message) {
            requestId++;
            grid.replaceChildren();
            moreBtn.hidden = true;
            setStatus(message);
        },
    };
}


/* ============================================================
   Home: category chips, Shorts row, randomized video grid
   ============================================================ */
const homeState = { category: "" };

const categoryQuery = () =>
    homeState.category ? `&category=${encodeURIComponent(homeState.category)}` : "";

// Store one randomized collection for the current homepage load.
let homeVideoOrderPromise = null;
let homeShortsOrderPromise = null;

// Fisher-Yates shuffle: randomizes the complete collection.
function shuffleVideos(videos) {
    const shuffled = [...videos];

    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    return shuffled;
}

// Fetch every page before shuffling to prevent duplicates
// or missing videos between Load More pages.
async function fetchAllVideos(type) {
    const allVideos = [];
    let page = 1;
    let hasMore = true;

    while (hasMore) {
        const data = await api.get(
            `/video?type=${type}&limit=50&page=${page}${categoryQuery()}`
        );

        const batch = Array.isArray(data.videos) ? data.videos : [];
        allVideos.push(...batch);

        hasMore = Boolean(data.hasMore);

        if (!hasMore || batch.length === 0) break;

        page++;
    }

    return shuffleVideos(allVideos);
}

function getHomeVideos() {
    if (!homeVideoOrderPromise) {
        homeVideoOrderPromise = fetchAllVideos("video");
    }

    return homeVideoOrderPromise;
}

function getHomeShorts() {
    if (!homeShortsOrderPromise) {
        homeShortsOrderPromise = fetchAllVideos("short");
    }

    return homeShortsOrderPromise;
}

const homeList = mountVideoList({
    grid: $("videoGrid"),
    status: $("videoStatus"),
    moreBtn: $("videoMore"),
    makeCard: createVideoCard,
    emptyText: () => (
        homeState.category
            ? "No videos in this category yet."
            : "No videos yet. Be the first to upload!"
    ),

    fetchPage: async (page) => {
        const videos = await getHomeVideos();

        const start = (page - 1) * PAGE_SIZE;
        const pageVideos = videos.slice(start, start + PAGE_SIZE);

        return {
            videos: pageVideos,
            hasMore: start + PAGE_SIZE < videos.length,
        };
    },
});

let shortsRequestId = 0;

async function loadHomeShorts() {
    const thisRequest = ++shortsRequestId;

    try {
        const videos = await getHomeShorts();

        if (thisRequest !== shortsRequestId) return;

        $("shortsRow").replaceChildren(
            ...videos.slice(0, SHORTS_ROW_SIZE).map(createShortCard)
        );

        $("homeShorts").hidden = videos.length === 0;
    } catch {
        if (thisRequest === shortsRequestId) {
            $("homeShorts").hidden = true;
        }
    }
}

function syncChips() {
    document.querySelectorAll("#categoryChips .chip").forEach((chip) =>
        chip.classList.toggle(
            "chip--active",
            chip.dataset.cat === homeState.category
        )
    );
}

function showHome() {
    // Generate a fresh randomized order for this homepage visit.
    homeVideoOrderPromise = null;
    homeShortsOrderPromise = null;

    syncChips();
    homeList.reload();
    loadHomeShorts();
}

$("categoryChips").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;

    homeState.category = chip.dataset.cat;
    showHome();
});

App.register("home", { show: showHome });

/* ============================================================
   Search:  #search/<query>
   ============================================================ */
const searchState = { q: "" };

const searchList = mountVideoList({
    grid: $("searchGrid"),
    status: $("searchStatus"),
    moreBtn: $("searchMore"),
    makeCard: createResultCard,
    emptyText: "No videos found. Try different words (search matches whole words).",
    fetchPage: async (page) => {
        const data = await api.get(`/video/search?q=${encodeURIComponent(searchState.q)}&limit=${PAGE_SIZE}&page=${page}`);
        $("searchHeading").textContent = data.total === 0
            ? "No results"
            : data.total === 1 ? "1 result" : `About ${data.total.toLocaleString()} results`;
        return data;
    },
});

function decodeQuery(raw = "") {
    try { return decodeURIComponent(raw).trim(); } catch { return raw.trim(); }
}

App.register("search", {
    show(params) {
        const q = decodeQuery(params[0]);
        searchState.q = q;
        $("searchInput").value = q;
        $("mobileSearchInput").value = q;
        syncSearchClear(); // defined in app.js
        $("searchHeading").textContent = "";

        if (q.length < 2) return searchList.clear("Type at least 2 characters to search.");
        searchList.reload();
    },
});

/* ============================================================
   Channel page tabs: Videos / Shorts
   ============================================================ */
const channelTab = { id: null, tab: "videos" };

const channelList = mountVideoList({
    grid: $("chGrid"),
    status: $("chStatus"),
    moreBtn: $("chMore"),
    makeCard: (video) => (channelTab.tab === "shorts" ? createShortTile(video) : createVideoCard(video, { compact: true })),
    emptyText: () => (channelTab.tab === "shorts" ? "No Shorts yet." : "No videos yet."),
    fetchPage: (page) => {
        const type = channelTab.tab === "shorts" ? "short" : "video";
        return api.get(`/video/channel/${channelTab.id}?type=${type}&limit=${PAGE_SIZE}&page=${page}`);
    },
});

function selectChannelTab(tab) {
    channelTab.tab = tab;
    document.querySelectorAll(".channel-tab").forEach((t) =>
        t.classList.toggle("active", t.dataset.tab === tab));

    const about = tab === "about";
    $("chAbout").hidden = !about;
    $("chGrid").hidden = about;
    if (about) {
        $("chStatus").hidden = true;
        $("chMore").hidden = true;
        return;
    }

    $("chGrid").className = tab === "shorts" ? "shorts-grid" : "video-grid";
    channelList.reload();
}

// Called by renderChannel() in channel.js
function loadChannelVideos(channelId) {
    channelTab.id = channelId;
    selectChannelTab("videos");
}

document.querySelectorAll(".channel-tab").forEach((tabButton) =>
    tabButton.addEventListener("click", () => selectChannelTab(tabButton.dataset.tab)));