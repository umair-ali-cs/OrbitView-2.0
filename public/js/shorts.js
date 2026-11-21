"use strict";

// Uses: createAvatar (cards.js), el + formatCount (ui.js),
// paintSubscribeButton + toggleSubscription (engagement.js)

const SHORTS_PAGE_SIZE = 10;   // set to 2 temporarily to test endless loading
const ID_PATTERN = /^[a-f\d]{24}$/i;

const shortsFeed = $("shortsFeed");

const shortsState = {
    loadId: 0,          // ignores answers that belong to an earlier visit
    slides: [],
    ids: new Set(),
    active: null,       // the slide currently playing
    observer: null,
    page: 1,
    hasMore: false,
    loadingMore: false,
    muted: false,       // starts with sound; falls back to muted if the browser blocks it
};

const slideIndex = (slide) => shortsState.slides.indexOf(slide);
const slideFromEl = (node) => shortsState.slides.find((s) => s.el === node);

function setShortsStatus(text) {
    $("shortsStatus").hidden = !text;
    $("shortsStatus").textContent = text || "";
}

/* ============================================================
   Building one slide
   ============================================================ */
function railButton(action, icon) {
    const button = el("button", "rail-btn");
    button.type = "button";
    button.dataset.act = action;
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", action === "like" ? "Like" : "Dislike");

    const circle = el("span", "rail-btn__icon");
    circle.appendChild(el("i", `fa-regular ${icon}`));
    button.append(circle, el("span", "rail-btn__count"));
    return button;
}

function hashtagLine(video) {
    const line = el("p", "short-tags");
    video.tags.slice(0, 4).forEach((tag, i) => {
        const link = el("a", "", `#${tag}`);
        link.href = `#search/${encodeURIComponent(tag)}`;
        if (i > 0) line.appendChild(document.createTextNode(" "));
        line.appendChild(link);
    });
    line.hidden = video.tags.length === 0;
    return line;
}

function createSlide(video) {
    const slide = {
        video, el: el("section", "short-slide"), videoEl: null, attachTimer: null,
        counted: false, isOwner: false, detailLoaded: false, reactionSeq: 0,
    };
    slide.el.dataset.id = video.id;

    // The video box: poster now, a <video> element only while this slide is active
    const media = el("div", "short-media");
    slide.mediaEl = media;

    if (video.thumbnailUrl) {
        const poster = el("img", "short-poster");
        poster.src = video.thumbnailUrl;
        poster.alt = "";
        poster.onerror = () => poster.remove();
        media.appendChild(poster);
    }

    slide.playHint = el("span", "short-playhint");
    slide.playHint.appendChild(el("i", "fa-solid fa-play"));

    const mute = el("button", "short-mute");
    mute.type = "button";
    mute.setAttribute("aria-label", "Mute or unmute");
    mute.appendChild(el("i", shortsState.muted ? "fa-solid fa-volume-xmark" : "fa-solid fa-volume-high"));

    const info = el("div", "short-info");
    const owner = el("div", "short-owner");
    const name = el("a", "short-owner-name", video.owner.name);
    name.href = `#channel/${video.owner.id}`;
    slide.subBtn = el("button", "btn short-sub", "Subscribe");
    slide.subBtn.type = "button";
    slide.subBtn.hidden = true; // shown once we know it is not the viewer's own channel
    owner.append(createAvatar(video.owner), name, slide.subBtn);
    info.append(owner, el("p", "short-title", video.title), hashtagLine(video));

    slide.barEl = el("div", "short-progress__bar");
    const progress = el("div", "short-progress");
    progress.appendChild(slide.barEl);

    media.append(slide.playHint, mute, info, progress);

    // The action rail: like, dislike, comments, share
    const rail = el("div", "short-rail");

    const commentLink = el("a", "rail-btn");
    commentLink.href = `#watch/${video.id}`; // comments live on the watch page
    commentLink.setAttribute("aria-label", "Comments");
    const commentCircle = el("span", "rail-btn__icon");
    commentCircle.appendChild(el("i", "fa-regular fa-comment-dots"));
    slide.commentCount = el("span", "rail-btn__count");
    commentLink.append(commentCircle, slide.commentCount);

    const shareBtn = el("button", "rail-btn");
    shareBtn.type = "button";
    shareBtn.dataset.share = videoHref(video);
    shareBtn.setAttribute("aria-label", "Share");
    const shareCircle = el("span", "rail-btn__icon");
    shareCircle.appendChild(el("i", "fa-solid fa-share"));
    shareBtn.append(shareCircle, el("span", "rail-btn__count", "Share"));

    rail.append(railButton("like", "fa-thumbs-up"), railButton("dislike", "fa-thumbs-down"), commentLink, shareBtn);

    slide.el.append(media, rail);
    paintRail(slide);
    return slide;
}

function paintRailButton(button, active, icon, count) {
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    button.querySelector("i").className = `${active ? "fa-solid" : "fa-regular"} ${icon}`;
    button.querySelector(".rail-btn__count").textContent = count;
}

function paintRail(slide) {
    const v = slide.video;
    paintRailButton(slide.el.querySelector('[data-act="like"]'), v.myReaction === "like", "fa-thumbs-up", formatCount(v.likesCount));
    paintRailButton(slide.el.querySelector('[data-act="dislike"]'), v.myReaction === "dislike", "fa-thumbs-down", formatCount(v.dislikesCount));
    slide.commentCount.textContent = v.commentsCount === undefined ? "" : formatCount(v.commentsCount);
}

function paintOwner(slide) {
    slide.subBtn.hidden = slide.isOwner || !slide.video.owner.id || !slide.detailLoaded;
    paintSubscribeButton(slide.subBtn, Boolean(slide.video.isSubscribed));
}

/* ============================================================
   Playing: only the active slide has a <video>
   ============================================================ */
function setMuted(muted) {
    shortsState.muted = muted;
    if (shortsState.active?.videoEl) shortsState.active.videoEl.muted = muted;
    shortsFeed.querySelectorAll(".short-mute i").forEach((icon) => {
        icon.className = muted ? "fa-solid fa-volume-xmark" : "fa-solid fa-volume-high";
    });
}

function countShortView(slide) {
    if (slide.counted) return;
    slide.counted = true;
    api.post(`/video/${slide.video.id}/view`, {})
        .then(({ views }) => { slide.video.views = views; })
        .catch(() => { });
}

function attachVideo(slide) {
    if (slide.videoEl) return;

    const video = el("video", "short-video");
    video.playsInline = true;
    video.preload = "auto";
    video.muted = shortsState.muted;
    video.src = slide.video.videoUrl;

    // Each handler first checks this element is still the slide's current one
    video.addEventListener("play", () => {
        if (slide.videoEl !== video) return;
        slide.mediaEl.classList.remove("paused");
        countShortView(slide);
    });
    video.addEventListener("pause", () => {
        if (slide.videoEl !== video || video.ended) return;
        slide.mediaEl.classList.add("paused");
    });
    video.addEventListener("timeupdate", () => {
        if (slide.videoEl !== video || !video.duration) return;
        slide.barEl.style.width = `${(video.currentTime / video.duration) * 100}%`;
    });
    video.addEventListener("ended", () => {
        if (slide.videoEl !== video) return;
        const index = slideIndex(slide);
        if (shortsState.slides[index + 1]) {
            goTo(index + 1); // auto-advance
        } else {
            video.currentTime = 0; // last Short: replay
            video.play().catch(() => { });
        }
    });

    slide.mediaEl.insertBefore(video, slide.playHint); // under the buttons and text
    slide.videoEl = video;

    video.play().catch(() => {
        // Browsers block unmuted autoplay until the user has interacted with the page
        if (!video.isConnected || video.muted) return;
        setMuted(true);
        showToast("Tap the speaker to turn sound on.");
        video.play().catch(() => { });
    });
}

function detachVideo(slide) {
    const video = slide.videoEl;
    if (!video) return;
    slide.videoEl = null;
    video.pause();
    video.removeAttribute("src");
    video.load(); // releases the network connection
    video.remove();
    slide.mediaEl.classList.remove("paused");
    slide.barEl.style.width = "0%";
}

function togglePlay(slide) {
    const video = slide.videoEl;
    if (!video) return;
    if (video.paused) video.play().catch(() => { });
    else video.pause();
}

/* ============================================================
   Which slide is active?
   ============================================================ */
function activate(slide) {
    if (shortsState.active === slide) return;
    deactivate(shortsState.active);
    shortsState.active = slide;

    // Keep the address bar in sync without adding history entries
    history.replaceState(null, "", `#shorts/${slide.video.id}`);

    // A short pause so flicking past a Short doesn't start loading it
    slide.attachTimer = setTimeout(() => {
        if (shortsState.active !== slide) return;
        attachVideo(slide);
        loadSlideDetails(slide);
    }, 150);

    maybeLoadMore();
}

function deactivate(slide) {
    if (!slide) return;
    clearTimeout(slide.attachTimer);
    detachVideo(slide);
}

function createObserver() {
    return new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
                const slide = slideFromEl(entry.target);
                if (slide) activate(slide);
            }
        }
    }, { root: shortsFeed, threshold: [0.6] });
}

function goTo(index) {
    const slide = shortsState.slides[index];
    if (slide) shortsFeed.scrollTo({ top: slide.el.offsetTop, behavior: "smooth" });
}

/* ============================================================
   Loading: the first batch, then more as you near the end
   ============================================================ */
function addVideos(videos) {
    for (const video of videos) {
        if (shortsState.ids.has(video.id)) continue; // never show the same Short twice
        shortsState.ids.add(video.id);

        const slide = createSlide(video);
        shortsState.slides.push(slide);
        shortsFeed.appendChild(slide.el);
        shortsState.observer.observe(slide.el);
    }
}

async function maybeLoadMore() {
    const index = slideIndex(shortsState.active);
    if (!shortsState.hasMore || shortsState.loadingMore || index < shortsState.slides.length - 3) return;

    shortsState.loadingMore = true;
    const loadId = shortsState.loadId;
    try {
        const next = shortsState.page + 1;
        const data = await api.get(`/video?type=short&limit=${SHORTS_PAGE_SIZE}&page=${next}`);
        if (loadId !== shortsState.loadId) return;
        shortsState.page = next;
        shortsState.hasMore = data.hasMore;
        addVideos(data.videos);
    } catch {
        // the next scroll will try again
    } finally {
        shortsState.loadingMore = false;
    }
}

// What the list doesn't know: my reaction, my subscription, fresh counts
async function loadSlideDetails(slide) {
    try {
        const { video, isOwner } = await api.get(`/video/${slide.video.id}`);
        if (!slide.el.isConnected) return;

        Object.assign(slide.video, {
            likesCount: video.likesCount,
            dislikesCount: video.dislikesCount,
            myReaction: video.myReaction,
            isSubscribed: video.isSubscribed,
            commentsCount: video.commentsCount,
            views: video.views,
        });
        slide.video.owner = video.owner;
        slide.isOwner = isOwner;
        slide.detailLoaded = true;

        paintRail(slide);
        paintOwner(slide);
    } catch {
        // the Short still plays without these extras
    }
}

function teardownShorts() {
    shortsState.observer?.disconnect();
    shortsState.observer = null;
    shortsState.slides.forEach((slide) => { clearTimeout(slide.attachTimer); detachVideo(slide); });
    Object.assign(shortsState, { slides: [], active: null, page: 1, hasMore: false, loadingMore: false });
    shortsState.ids.clear();
    shortsFeed.replaceChildren();
    shortsFeed.scrollTop = 0;
    setShortsStatus("");
}

async function showShorts(params) {
    const loadId = ++shortsState.loadId;
    teardownShorts();
    shortsState.observer = createObserver();
    $("shortsNav").hidden = true;
    setShortsStatus("Loading Shorts...");

    const startId = params[0] || "";
    try {
        const [first, feed] = await Promise.all([
            // If the link names a Short, make it the first one
            ID_PATTERN.test(startId) ? api.get(`/video/${startId}`).then((r) => r.video).catch(() => null) : null,
            api.get(`/video?type=short&limit=${SHORTS_PAGE_SIZE}&page=1`),
        ]);
        if (loadId !== shortsState.loadId) return;

        const videos = first && first.isShort && first.moderationStatus !== "rejected" ? [first, ...feed.videos] : feed.videos;
        if (videos.length === 0) {
            return setShortsStatus("No Shorts yet. Upload a video and tick “This is a Short”.");
        }

        shortsState.page = 1;
        shortsState.hasMore = feed.hasMore;
        setShortsStatus("");
        addVideos(videos);
        $("shortsNav").hidden = false;
    } catch (err) {
        if (loadId === shortsState.loadId) setShortsStatus(err.message);
    }
}

/* ============================================================
   Likes, dislikes and subscribing (same idea as the watch page)
   ============================================================ */
async function reactShort(slide, kind) {
    if (!Auth.requireLogin("Sign in to rate Shorts.")) return;

    const video = slide.video;
    const id = video.id;
    const before = video.myReaction;
    const wanted = before === kind ? "none" : kind;
    const snapshot = { myReaction: before, likesCount: video.likesCount, dislikesCount: video.dislikesCount };
    const seq = ++slide.reactionSeq;

    // Optimistic update, then the server has the final word
    video.likesCount += (wanted === "like") - (before === "like");
    video.dislikesCount += (wanted === "dislike") - (before === "dislike");
    video.myReaction = wanted === "none" ? null : wanted;
    paintRail(slide);

    try {
        const result = await api.put(`/video/${id}/reaction`, { type: wanted });
        if (seq !== slide.reactionSeq) return; // a newer click took over
        Object.assign(video, { myReaction: result.reaction, likesCount: result.likesCount, dislikesCount: result.dislikesCount });
        paintRail(slide);
    } catch (err) {
        if (seq === slide.reactionSeq) { Object.assign(video, snapshot); paintRail(slide); }
        showToast(err.message, "error");
    }
}

function subscribeShort(slide) {
    const owner = slide.video.owner;
    toggleSubscription(owner.id, Boolean(slide.video.isSubscribed), slide.subBtn, (subscribed) => {
        // Update every Short from the same channel so the buttons never disagree
        shortsState.slides.forEach((s) => {
            if (s.video.owner.id === owner.id) {
                s.video.isSubscribed = subscribed;
                paintOwner(s);
            }
        });
    });
}

/* ============================================================
   Events
   ============================================================ */
shortsFeed.addEventListener("click", (e) => {
    const slideEl = e.target.closest(".short-slide");
    if (!slideEl) return;
    const slide = slideFromEl(slideEl);
    if (!slide) return;

    const railBtn = e.target.closest(".rail-btn[data-act]");
    if (railBtn) return reactShort(slide, railBtn.dataset.act);
    if (e.target.closest(".short-mute")) return setMuted(!shortsState.muted);
    if (e.target.closest(".short-sub")) return subscribeShort(slide);

    // A tap on the video itself pauses or resumes it
    if (e.target.closest(".short-media") && !e.target.closest("a, button, .short-info")) togglePlay(slide);
});

$("shortsPrev").addEventListener("click", () => goTo(slideIndex(shortsState.active) - 1));
$("shortsNext").addEventListener("click", () => goTo(slideIndex(shortsState.active) + 1));

document.addEventListener("keydown", (e) => {
    if (!$("page-shorts").classList.contains("active")) return;
    if (!(e.target instanceof Element)) return;
    if (e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (document.querySelector(".auth-overlay.visible")) return;

    const index = slideIndex(shortsState.active);
    switch (e.key) {
        case "ArrowDown": case "PageDown": case "j":
            e.preventDefault(); goTo(index + 1); break;
        case "ArrowUp": case "PageUp": case "k":
            e.preventDefault(); goTo(index - 1); break;
        case "m":
            setMuted(!shortsState.muted); break;
        case " ":
            if (e.target.closest("button, a")) return; // let a focused button handle its own Space key
            e.preventDefault();
            if (shortsState.active) togglePlay(shortsState.active);
            break;
    }
});

// Signing in or out: refresh the rail and subscribe button of the Short on screen
window.addEventListener("auth:change", () => {
    if (shortsState.active && $("page-shorts").classList.contains("active")) {
        loadSlideDetails(shortsState.active);
    }
});

/* ============================================================
   Register with the router
   ============================================================ */
App.register("shorts", {
    show: showShorts,
    hide() { shortsState.loadId++; teardownShorts(); }, // stops the video and cancels pending loads
});