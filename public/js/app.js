"use strict";

/* ============================================================
   Router: URL hash -> page.   #home, #channel/123, #history ...
   ============================================================ */
const PROTECTED_PAGES = new Set([
    "subscriptions", "library", "my-channel", "channel-edit", "history", "liked", "settings", "upload",
]);

// Pages that belong to a rail item: Library stays highlighted on History and Liked
const NAV_GROUP = { history: "library", liked: "library" };

// Routes that share one page section
const PAGE_SECTIONS = { "my-channel": "channel-form", "channel-edit": "channel-form" };

const PAGE_TITLES = {
    shorts: "Shorts", subscriptions: "Subscriptions",
    history: "Watch history", liked: "Liked videos", settings: "Settings", upload: "Upload",
};

// Pages register themselves: App.register("history", { show(params) { ... } })
// If show() returns false, the module redirected and the router stops.
const App = {
    modules: {},
    register(name, module) { this.modules[name] = module; },
};

function parseHash() {
    const [page, ...params] = location.hash.slice(1).split("/");
    return { page: page || "home", params };
}

let currentPage = null;

function showPage(page, params = []) {
    document.title = "OrbitView";

    // Give the page we are leaving a chance to clean up (stop a video, etc.)
    if (currentPage && currentPage !== page) App.modules[currentPage]?.hide?.();

    // A module can return false to say "I redirected elsewhere"
    if (App.modules[page]?.show?.(params) === false) return;
    currentPage = page;

    document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));

    const section = $(`page-${PAGE_SECTIONS[page] || page}`);
    if (section) {
        section.classList.add("active");
    } else {
        $("page-notfound").classList.add("active");
    }

    const navPage = NAV_GROUP[page] || page;
    document.querySelectorAll(".sidebar [data-page]").forEach((a) =>
        a.closest(".nav-item").classList.toggle("nav-item--active", a.dataset.page === navPage));
    document.querySelectorAll(".bottom-nav [data-page]").forEach((a) =>
        a.classList.toggle("bottom-nav__item--active", a.dataset.page === navPage));

    window.scrollTo(0, 0);
}

function goHome() {
    history.replaceState(null, "", "#home");
    showPage("home");
}

function route() {
    const { page, params } = parseHash();
    if (PROTECTED_PAGES.has(page) && !Auth.isLoggedIn()) {
        Auth.requireLogin("Please sign in to open this page.");
        return goHome();
    }
    showPage(page, params);
}

window.addEventListener("hashchange", route);

// Signed out (or session expired) while on a members-only page -> back home
window.addEventListener("auth:change", () => {
    if (PROTECTED_PAGES.has(parseHash().page) && !Auth.isLoggedIn()) goHome();
});

/* ============================================================
   Sidebar (mobile drawer)
   ============================================================ */
function openSidebar() {
    $("sidebar").classList.add("open");
    $("sidebarOverlay").classList.add("visible");
    document.body.style.overflow = "hidden";
}
function closeSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebarOverlay").classList.remove("visible");
    document.body.style.overflow = "";
}

$("hamburgerBtn").addEventListener("click", () => {
    if (window.innerWidth > 768) {
        document.body.classList.toggle("rail-hidden"); // desktop: hide or show the rail
    } else {
        $("sidebar").classList.contains("open") ? closeSidebar() : openSidebar();
    }
});

/* ============================================================
   Search (the real search arrives in Phase 7)
   ============================================================ */
function openMobileSearch() {
    $("mobileSearchBar").classList.add("visible");
    $("mobileSearchInput").focus();
}
function closeMobileSearch() {
    $("mobileSearchBar").classList.remove("visible");
}

$("mobileSearchBtn").addEventListener("click", openMobileSearch);
$("mobileSearchBack").addEventListener("click", closeMobileSearch);

function runSearch(query) {
    const q = query.trim();
    if (q.length < 2) return showToast("Type at least 2 characters to search.");
    closeMobileSearch();
    location.hash = `search/${encodeURIComponent(q)}`;
}

// The small ✕ inside the search box
function syncSearchClear() {
    $("searchClear").hidden = $("searchInput").value === "";
}
$("searchInput").addEventListener("input", syncSearchClear);
$("searchClear").addEventListener("click", () => {
    $("searchInput").value = "";
    syncSearchClear();
    $("searchInput").focus();
});

$("searchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    runSearch($("searchInput").value);
});
$("mobileSearchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    runSearch($("mobileSearchInput").value);
});

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeSidebar(); closeMobileSearch(); }
});

/* ============================================================
   Start: wait for DOMContentLoaded so page scripts loaded after
   this file (channel.js, ...) can register before the first route
   ============================================================ */
document.addEventListener("DOMContentLoaded", route);