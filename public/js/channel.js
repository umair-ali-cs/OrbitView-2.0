"use strict";

// Shared with other files: IMAGE_TYPES, IMAGE_MAX_BYTES, setImage, plural, channelStatsText
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const HANDLE_PATTERN = /^[a-z0-9._-]{3,30}$/;
const HANDLE_DEFAULT_HINT = "Your handle will be unique to OrbitView.";

function setImage(container, url, alt = "") {
    container.replaceChildren();
    if (!url) return;
    const img = document.createElement("img");
    img.src = url;
    img.alt = alt;
    container.appendChild(img);
}

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const countLabel = (n, word) => `${formatCount(n)} ${word}${n === 1 ? "" : "s"}`;

/* ============================================================
   Channel page:  #channel/<userId>
   ============================================================ */
// "@umair-ali-cs · 12.5K subscribers · 342 videos"
function channelStatsText(c) {
    const parts = [];
    if (c.handle) parts.push(`@${c.handle}`);
    parts.push(countLabel(c.subscribersCount, "subscriber"), countLabel(c.videoCount, "video"));
    return parts.join(" · ");
}

function renderAbout(c) {
    $("chAboutDesc").textContent = c.description || "This channel has no description yet.";

    const facts = [];
    if (c.handle) facts.push(["fa-at", `@${c.handle}`]);
    if (c.createdAt) {
        const joined = new Date(c.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
        facts.push(["fa-calendar", `Joined ${joined}`]);
    }
    facts.push(["fa-users", plural(c.subscribersCount, "subscriber")], ["fa-film", plural(c.videoCount, "video")]);

    $("chAboutFacts").replaceChildren(...facts.map(([icon, text]) => {
        const row = el("li");
        row.append(el("i", `fa-solid ${icon}`), el("span", "", text));
        return row;
    }));
}

let channelLoadId = 0; // ignores slow responses if the user navigates away

function setChannelState(text) {
    $("channelState").hidden = !text;
    $("channelState").textContent = text || "";
}

function renderChannel(c) {
    document.title = `${c.name} - OrbitView`;
    setImage($("chCover"), c.coverUrl);

    const avatar = $("chAvatar");
    if (c.avatarUrl) {
        setImage(avatar, c.avatarUrl, c.name);
        avatar.style.background = "transparent";
    } else {
        avatar.replaceChildren();
        avatar.textContent = initials(c.name);
        avatar.style.background = avatarColor(c.username);
    }

    $("chName").textContent = c.name;
    $("chStats").textContent = channelStatsText(c);
    $("chDesc").textContent = c.description;
    $("chDescLink").hidden = !c.description;
    $("chActions").hidden = !c.isOwner;

    renderAbout(c);
    renderChannelSubscribe(c); // defined in engagement.js
    $("channelView").hidden = false;
    loadChannelVideos(c.id);   // defined in feed.js
}

async function showChannel(params) {
    const thisLoad = ++channelLoadId;
    $("channelView").hidden = true;
    setChannelState("Loading channel...");

    try {
        const { channel } = await api.get(`/channel/${encodeURIComponent(params[0] || "")}`);
        if (thisLoad !== channelLoadId) return;
        setChannelState("");
        renderChannel(channel);
    } catch (err) {
        if (thisLoad !== channelLoadId) return;
        setChannelState(err.status === 404 ? "Channel not found." : err.message);
    }
}

// The one-line description doubles as a shortcut to the About tab
$("chDescLink").addEventListener("click", () => selectChannelTab("about")); // defined in feed.js

/* ============================================================
   Create / edit form:  #my-channel (create)  #channel-edit (edit)
   ============================================================ */
const channelForm = { mode: "create", avatarFile: null, coverFile: null, urls: {} };
const handleCheck = { timer: null, id: 0 };

function showFormMessage(text, type = "error") {
    $("channelFormMessage").textContent = text;
    $("channelFormMessage").className = text ? `auth-message ${type}` : "auth-message";
}

const normalizeHandle = (value) => value.trim().replace(/^@/, "").toLowerCase();

// "Umair Ali" -> "umair-ali"
function suggestHandle(username) {
    const handle = username.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
    return handle.length >= 3 ? handle : "";
}

function setHandleHint(text, state = "") {
    $("handleHint").textContent = text;
    $("handleHint").className = `cf-hint ${state}`.trim();
}

// Asks the server, after the user stops typing, whether the handle is free
function checkHandle() {
    clearTimeout(handleCheck.timer);
    const handle = normalizeHandle($("channelHandle").value);

    if (!handle) return setHandleHint(HANDLE_DEFAULT_HINT);
    if (!HANDLE_PATTERN.test(handle)) {
        return setHandleHint("Use 3 to 30 letters, numbers, dots, dashes or underscores.", "hint--bad");
    }

    setHandleHint("Checking...");
    const thisCheck = ++handleCheck.id;
    handleCheck.timer = setTimeout(async () => {
        try {
            const { available } = await api.get(`/channel/handle-available?handle=${encodeURIComponent(handle)}`);
            if (thisCheck !== handleCheck.id) return;
            setHandleHint(available ? `@${handle} is available` : `@${handle} is already taken`, available ? "hint--ok" : "hint--bad");
        } catch {
            if (thisCheck === handleCheck.id) setHandleHint(HANDLE_DEFAULT_HINT);
        }
    }, 400);
}

function showFormImage(kind, url) {
    const preview = $(kind === "avatar" ? "avatarPreview" : "coverPreview");
    const empty = $(kind === "avatar" ? "avatarEmpty" : "coverEmpty");
    setImage(preview, url);
    preview.hidden = !url;
    empty.hidden = Boolean(url);
}

function updateDescCounter() {
    $("descCounter").textContent = `${$("channelDescription").value.length}/1000`;
}

function openChannelForm(mode, user) {
    channelForm.mode = mode;
    channelForm.avatarFile = null;
    channelForm.coverFile = null;
    $("avatarInput").value = "";
    $("coverInput").value = "";
    showFormMessage("");

    const creating = mode === "create";
    const channel = user?.channel;

    $("channelFormTitle").textContent = creating ? "Create your channel" : "Edit your channel";
    $("channelFormSub").textContent = creating
        ? "Customize your channel and start sharing your content."
        : "Change your channel name, handle, description, avatar or cover.";
    $("channelSubmitText").textContent = creating ? "Save channel" : "Save changes";
    $("channelCancel").href = creating ? "#home" : "#my-channel";

    $("channelName").value = creating ? "" : channel.name;
    $("channelHandle").value = creating ? suggestHandle(user.username) : (channel.handle || "");
    $("channelDescription").value = creating ? "" : channel.description;
    updateDescCounter();
    checkHandle();

    showFormImage("cover", creating ? "" : channel.cover?.url);
    showFormImage("avatar", creating ? "" : channel.avatar?.url);
}

function handleFilePicked(kind, input) {
    const file = input.files[0];
    input.value = "";
    if (!file) return;

    if (!IMAGE_TYPES.includes(file.type)) return showFormMessage("Only JPG, PNG or WebP images are allowed.");
    if (file.size > IMAGE_MAX_BYTES) return showFormMessage("Images must be 5 MB or smaller.");

    showFormMessage("");
    channelForm[`${kind}File`] = file;
    if (channelForm.urls[kind]) URL.revokeObjectURL(channelForm.urls[kind]);
    channelForm.urls[kind] = URL.createObjectURL(file);
    showFormImage(kind, channelForm.urls[kind]);
}

async function submitChannelForm(e) {
    e.preventDefault();
    showFormMessage("");

    const creating = channelForm.mode === "create";
    const name = $("channelName").value.trim();
    const handle = normalizeHandle($("channelHandle").value);
    const description = $("channelDescription").value.trim();

    if (!name) return showFormMessage("Channel name is required.");
    if (creating && !handle) return showFormMessage("Choose a handle for your channel.");
    if (handle && !HANDLE_PATTERN.test(handle)) {
        return showFormMessage("Handle must be 3 to 30 characters: letters, numbers, dots, dashes or underscores.");
    }

    const data = new FormData();
    data.append("name", name);
    data.append("description", description);
    if (handle) data.append("handle", handle);
    if (channelForm.avatarFile) data.append("avatar", channelForm.avatarFile);
    if (channelForm.coverFile) data.append("cover", channelForm.coverFile);

    const button = $("channelSubmit");
    setLoading(button, true);
    try {
        const { channel } = creating
            ? await api.post("/channel", data)
            : await api.put("/channel", data);

        await Auth.refresh(); // pull the new channel data into the saved user and the avatar
        showToast(creating ? "Channel created!" : "Channel updated.");
        location.hash = `channel/${channel.id}`;
    } catch (err) {
        showFormMessage(err.message);
    } finally {
        setLoading(button, false);
    }
}

$("channelForm").addEventListener("submit", submitChannelForm);
$("channelHandle").addEventListener("input", checkHandle);
$("channelDescription").addEventListener("input", updateDescCounter);
$("avatarPick").addEventListener("click", () => $("avatarInput").click());
$("coverPick").addEventListener("click", () => $("coverInput").click());
$("avatarInput").addEventListener("change", (e) => handleFilePicked("avatar", e.target));
$("coverInput").addEventListener("change", (e) => handleFilePicked("cover", e.target));

/* ============================================================
   Register pages with the router
   ============================================================ */
App.register("channel", { show: showChannel });

App.register("my-channel", {
    show() {
        const user = Auth.user();
        if (user?.channel?.hasChannel) {
            location.replace(`#channel/${user.id}`); // already have one: go view it
            return false;
        }
        openChannelForm("create", user);
    },
});

App.register("channel-edit", {
    show() {
        const user = Auth.user();
        if (!user?.channel?.hasChannel) {
            location.replace("#my-channel");
            return false;
        }
        openChannelForm("edit", user);
    },
});