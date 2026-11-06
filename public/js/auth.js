"use strict";

/* ============================================================
   Modal open / close / tabs
   ============================================================ */
let lastFocused = null;

function openAuthModal(tab = "signin") {
    lastFocused = document.activeElement;
    $("authOverlay").classList.add("visible");
    document.body.style.overflow = "hidden";
    setAuthTab(tab);
}

function closeAuthModal() {
    $("authOverlay").classList.remove("visible");
    document.body.style.overflow = "";
    clearAuthMessages();
    lastFocused?.focus?.();
}

function setAuthTab(tab) {
    const isSignIn = tab === "signin";
    $("tabSignIn").classList.toggle("active", isSignIn);
    $("tabSignUp").classList.toggle("active", !isSignIn);
    $("tabSignIn").setAttribute("aria-selected", String(isSignIn));
    $("tabSignUp").setAttribute("aria-selected", String(!isSignIn));
    $("formSignIn").classList.toggle("active", isSignIn);
    $("formSignUp").classList.toggle("active", !isSignIn);
    clearAuthMessages();
    setTimeout(() => document.querySelector(".auth-form.active .auth-input")?.focus(), 50);
}

function showAuthMessage(id, text, type = "error") {
    const el = $(id);
    el.textContent = text;
    el.className = `auth-message ${type}`;
}

function clearAuthMessages() {
    ["signInMessage", "signUpMessage"].forEach((id) => {
        $(id).textContent = "";
        $(id).className = "auth-message";
    });
}

/* ============================================================
   Auth state -> UI
   ============================================================ */
function emitAuthChange() {
    window.dispatchEvent(new CustomEvent("auth:change", { detail: { user: Session.getUser() } }));
}

// Shows the channel avatar if there is one, otherwise coloured initials
function paintAvatar(el, user) {
    const url = user.channel?.avatar?.url;
    el.replaceChildren();
    if (url) {
        const img = document.createElement("img");
        img.src = url;
        img.alt = "";
        el.appendChild(img);
        el.style.background = "transparent";
    } else {
        el.textContent = initials(user.username);
        el.style.background = avatarColor(user.username);
    }
}

// Single function that makes the page match the login state
function renderAuthState() {
    const user = Session.isLoggedIn() ? Session.getUser() : null;
    const loggedIn = Boolean(user);

    document.querySelectorAll(".guest-only").forEach((el) => (el.hidden = loggedIn));
    document.querySelectorAll(".user-only").forEach((el) => (el.hidden = !loggedIn));

    if (!loggedIn) {
        closeUserMenu();
        return;
    }

    paintAvatar($("avatarBtn"), user);
    paintAvatar($("ddAvatar"), user);
    $("ddName").textContent = user.username;   // textContent: usernames can't inject HTML
    $("ddEmail").textContent = user.email;
    $("homeUserName").textContent = user.username;
}

function toggleUserMenu() { $("userDropdown").classList.toggle("visible"); }
function closeUserMenu() { $("userDropdown").classList.remove("visible"); }

function completeLogin(token, user, message) {
    Session.save(token, user);
    $("formSignIn").reset();
    $("formSignUp").reset();
    closeAuthModal();
    renderAuthState();
    emitAuthChange();
    showToast(message);
}

function signOut() {
    Session.clear();
    renderAuthState();
    emitAuthChange();
    showToast("You've been signed out.");
}

/* ============================================================
   Form handlers
   ============================================================ */
async function handleSignIn(e) {
    e.preventDefault();
    clearAuthMessages();

    const email = $("signInEmail").value.trim();
    const password = $("signInPassword").value;
    if (!email || !password) return showAuthMessage("signInMessage", "Please fill in all fields.");

    const button = $("signInSubmit");
    setLoading(button, true);
    try {
        const { token, user } = await api.post("/auth/login", { email, password }, { auth: false });
        completeLogin(token, user, `Welcome back, ${user.username}!`);
    } catch (err) {
        showAuthMessage("signInMessage", err.message);
    } finally {
        setLoading(button, false);
    }
}

async function handleSignUp(e) {
    e.preventDefault();
    clearAuthMessages();

    const username = $("signUpUsername").value.trim();
    const email = $("signUpEmail").value.trim();
    const password = $("signUpPassword").value;
    const confirm = $("signUpConfirm").value;

    // Quick checks for a fast response; the server still validates everything
    if (!username || !email || !password || !confirm) return showAuthMessage("signUpMessage", "Please fill in all fields.");
    if (username.length < 3 || username.length > 50) return showAuthMessage("signUpMessage", "Username must be 3 to 50 characters.");
    if (password.length < 6) return showAuthMessage("signUpMessage", "Password must be at least 6 characters.");
    if (password !== confirm) return showAuthMessage("signUpMessage", "Passwords do not match.");

    const button = $("signUpSubmit");
    setLoading(button, true);
    try {
        const { token, user } = await api.post("/auth/signup", { username, email, password }, { auth: false });
        completeLogin(token, user, `Account created! Welcome to OrbitView, ${user.username}.`);
    } catch (err) {
        showAuthMessage("signUpMessage", err.message);
    } finally {
        setLoading(button, false);
    }
}

/* ============================================================
   Session restore: trust the token only after the server agrees
   ============================================================ */
async function restoreSession() {
    if (!Session.isLoggedIn()) return;
    if (!Session.getUser()) { Session.clear(); return; }

    try {
        const { user } = await api.get("/auth/me");
        Session.setUser(user); // refresh stored copy with the latest data
        renderAuthState();
    } catch {
        // 401 is handled by the "auth:expired" listener below.
        // Network errors keep the session so the app still works offline-ish.
    }
}

window.addEventListener("auth:expired", () => {
    Session.clear();
    renderAuthState();
    emitAuthChange();
    showToast("Session expired. Please sign in again.", "error");
});

/* ============================================================
   Public helpers for other files
   ============================================================ */
const Auth = {
    open: openAuthModal,
    isLoggedIn: () => Session.isLoggedIn(),
    user: () => Session.getUser(),
    refresh: restoreSession, // re-fetch the user from the server (after channel changes)
    // Call at the top of any action that needs a login
    requireLogin(message = "Please sign in to continue.") {
        if (Session.isLoggedIn()) return true;
        openAuthModal("signin");
        showToast(message);
        return false;
    },
};

/* ============================================================
   Events
   ============================================================ */
$("formSignIn").addEventListener("submit", handleSignIn);
$("formSignUp").addEventListener("submit", handleSignUp);
$("authModalClose").addEventListener("click", closeAuthModal);
$("authOverlay").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeAuthModal(); });

document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    closeUserMenu();
    if ($("authOverlay").classList.contains("visible")) closeAuthModal();
});

// One delegated click handler instead of many listeners
document.addEventListener("click", (e) => {
    const opener = e.target.closest("[data-open-auth]");
    if (opener) return openAuthModal(opener.dataset.openAuth);

    const tab = e.target.closest("[data-auth-tab]");
    if (tab) return setAuthTab(tab.dataset.authTab);

    const toggle = e.target.closest(".toggle-pw");
    if (toggle) {
        const input = $(toggle.dataset.target);
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        toggle.querySelector("i").className = show ? "fa-regular fa-eye-slash" : "fa-regular fa-eye";
        return;
    }

    if (e.target.closest("#avatarBtn")) return toggleUserMenu();
    if (e.target.closest("#bottomYouBtn")) return Session.isLoggedIn() ? toggleUserMenu() : openAuthModal("signin");
    if (e.target.closest("#signOutBtn")) return signOut();

    closeUserMenu(); // any other click (including a dropdown link) closes the menu
});

renderAuthState(); // instant, from the saved copy
restoreSession();  // then verify with the server