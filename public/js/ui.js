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
    const palette = ["#e53935", "#8e24aa", "#1e88e5", "#00897b", "#f4511e", "#6d4c41", "#546e7a"];
    let hash = 0;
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