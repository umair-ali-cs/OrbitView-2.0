"use strict";

const $ = (id) => document.getElementById(id);

// Use ONLY when you must build HTML strings with user data (prefer textContent)
function escapeHTML(str) {
    return String(str).replace(/[&<>"']/g, (c) => (
        { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));
}

// "Umair Ali" -> "UA", "devmaster" -> "D"
function initials(name = "") {
    return String(name).split(/[\s_.-]+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
}

// Same name always gets the same colour
function avatarColor(name = "") {
    const palette = ["#6d4aff", "#8b5cf6", "#5b4de0", "#7c3aed", "#a855f7", "#6366f1", "#9333ea"]; let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return palette[Math.abs(hash) % palette.length];
}

let toastTimer;
function showToast(message, type = "info") {
    const toast = $("toast");
    toast.textContent = message; // textContent, never innerHTML
    toast.className = `toast toast--${type} show`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3000);
}

function setLoading(button, loading) {
    button.disabled = loading;
    button.classList.toggle("loading", loading);
}

// 75 -> "1:15", 3725 -> "1:02:05"
function formatDuration(secs) {
    if (!secs || secs <= 0) return "0:00";
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = Math.floor(secs % 60);
    return h > 0
        ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
        : `${m}:${String(s).padStart(2, "0")}`;
}

// Tiny DOM builder: el("p", "meta", "text"). Uses textContent, so it is XSS-safe.
function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

// 1234 -> "1.2K"
function formatCount(n) {
    if (!n) return "0";
    for (const [size, suffix] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
        if (n >= size) return (n / size).toFixed(1).replace(/\.0$/, "") + suffix;
    }
    return String(n);
}

// "3 hours ago"
function timeAgo(dateStr) {
    const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
    if (!Number.isFinite(seconds)) return "";
    const steps = [["year", 31536000], ["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]];
    for (const [name, size] of steps) {
        const n = Math.floor(seconds / size);
        if (n >= 1) return `${n} ${name}${n > 1 ? "s" : ""} ago`;
    }
    return "just now";
}

// Copy a link to a page of this site, e.g. copyLink("#watch/123")
async function copyLink(hash) {
    const url = `${location.origin}${location.pathname}${hash}`;
    try {
        await navigator.clipboard.writeText(url);
        showToast("Link copied to clipboard.");
    } catch {
        showToast("Couldn't copy the link.", "error");
    }
}