"use strict";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

function setImage(container, url, alt = "") {
    container.replaceChildren();
    if (!url) return;
    const img = document.createElement("img");
    img.src = url;
    img.alt = alt;
    container.appendChild(img);
}

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

/* ============================================================
   Channel page:  #channel/<userId>
   ============================================================ */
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
    const joined = c.createdAt
        ? ` · Joined ${new Date(c.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}`
        : "";
    $("chStats").textContent = `${plural(c.subscribersCount, "subscriber")} · ${plural(c.videoCount, "video")}${joined}`;
    $("chDesc").textContent = c.description;
    $("chDesc").hidden = !c.description;
    $("chActions").hidden = !c.isOwner;

    $("channelView").hidden = false;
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

document.querySelectorAll(".channel-tab").forEach((tab) =>
    tab.addEventListener("click", () => {
        document.querySelectorAll(".channel-tab").forEach((t) => t.classList.toggle("active", t === tab));
        $("chTabEmpty").textContent = tab.dataset.tab === "shorts" ? "No Shorts yet." : "No videos yet.";
    }));

/* ============================================================
   Create / edit form:  #my-channel (create)  #channel-edit (edit)
   ============================================================ */
const channelForm = { mode: "create", avatarFile: null, coverFile: null, urls: {} };

function showFormMessage(text, type = "error") {
    $("channelFormMessage").textContent = text;
    $("channelFormMessage").className = `auth-message ${type}`;
}

function clearFormMessage() {
    $("channelFormMessage").textContent = "";
    $("channelFormMessage").className = "auth-message";
}

function previewFile(kind, file) {
    const box = $(kind === "avatar" ? "avatarPreview" : "coverPreview");
    if (channelForm.urls[kind]) URL.revokeObjectURL(channelForm.urls[kind]);
    channelForm.urls[kind] = URL.createObjectURL(file);
    setImage(box, channelForm.urls[kind]);
}

function openChannelForm(mode, user) {
    channelForm.mode = mode;
    channelForm.avatarFile = null;
    channelForm.coverFile = null;
    $("avatarInput").value = "";
    $("coverInput").value = "";
    clearFormMessage();

    const creating = mode === "create";
    const channel = user?.channel;

    $("channelFormTitle").textContent = creating ? "Create your channel" : "Edit your channel";
    $("channelFormSub").textContent = creating
        ? "Pick a name, add a description, and make it yours. Images are optional."
        : "Change your channel name, description, avatar or cover.";
    $("channelSubmitText").textContent = creating ? "Create channel" : "Save changes";
    $("channelCancel").href = creating ? "#home" : "#my-channel";

    $("channelName").value = creating ? "" : channel.name;
    $("channelDescription").value = creating ? "" : channel.description;

    // Existing images (edit) or empty placeholders (create)
    const coverBox = $("coverPreview");
    const avatarBox = $("avatarPreview");
    coverBox.innerHTML = '<i class="fa-regular fa-image"></i>';
    avatarBox.innerHTML = '<i class="fa-regular fa-user"></i>';
    if (!creating) {
        setImage(coverBox, channel.cover?.url);
        setImage(avatarBox, channel.avatar?.url);
    }
}

function handleFilePicked(kind, input) {
    const file = input.files[0];
    if (!file) return;

    if (!IMAGE_TYPES.includes(file.type)) {
        input.value = "";
        return showFormMessage("Only JPG, PNG or WebP images are allowed.");
    }
    if (file.size > IMAGE_MAX_BYTES) {
        input.value = "";
        return showFormMessage("Images must be 5 MB or smaller.");
    }

    clearFormMessage();
    channelForm[kind === "avatar" ? "avatarFile" : "coverFile"] = file;
    previewFile(kind, file);
}

async function submitChannelForm(e) {
    e.preventDefault();
    clearFormMessage();

    const name = $("channelName").value.trim();
    const description = $("channelDescription").value.trim();
    if (!name) return showFormMessage("Channel name is required.");

    const data = new FormData();
    data.append("name", name);
    data.append("description", description);
    if (channelForm.avatarFile) data.append("avatar", channelForm.avatarFile);
    if (channelForm.coverFile) data.append("cover", channelForm.coverFile);

    const button = $("channelSubmit");
    setLoading(button, true);
    try {
        const creating = channelForm.mode === "create";
        const { channel } = creating
            ? await api.post("/channel", data)
            : await api.put("/channel", data);

        await Auth.refresh(); // pull the new channel data into the saved user + avatar
        showToast(creating ? "Channel created!" : "Channel updated.");
        location.hash = `channel/${channel.id}`;
    } catch (err) {
        showFormMessage(err.message);
    } finally {
        setLoading(button, false);
    }
}

$("channelForm").addEventListener("submit", submitChannelForm);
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