"use strict";

/* After navigating, move keyboard/screen-reader focus to the page content */
window.addEventListener("hashchange", () => {
    setTimeout(() => $("mainContent").focus({ preventScroll: true }), 0);
});

$("skipLink").addEventListener("click", () => $("mainContent").focus());

/* Keep Tab inside whichever dialog is open (sign-in, edit video) */
document.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;

    const dialog = document.querySelector(".auth-overlay.visible");
    if (!dialog) return;

    const focusable = [...dialog.querySelectorAll(
        "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])"
    )].filter((node) => node.offsetParent !== null); // skip hidden fields

    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
    }
});

/* Tell people when the connection drops */
window.addEventListener("offline", () => showToast("You are offline. Some things won't work.", "error"));
window.addEventListener("online", () => showToast("Back online."));