"use strict";

// Reuses IMAGE_TYPES, IMAGE_MAX_BYTES and setImage() from channel.js (loaded before this file)
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
const VIDEO_MAX_BYTES = 100 * 1024 * 1024;
const MAX_SHORT_SECONDS = 60;
const THUMB_PLACEHOLDER = '<i class="fa-regular fa-image"></i><span>Generated from your video if you skip this</span>';

const uploadState = { video: null, duration: null, thumb: null, thumbUrl: null, busy: false };

const megabytes = (bytes) => (bytes / (1024 * 1024)).toFixed(1);

/* ============================================================
   Messages
   ============================================================ */
function showUploadMessage(text, type = "error") {
    $("uploadMessage").textContent = text;
    $("uploadMessage").className = `auth-message ${type}`;
}

function clearUploadMessage() {
    $("uploadMessage").textContent = "";
    $("uploadMessage").className = "auth-message";
}

/* ============================================================
   Video file: validate, read duration
   ============================================================ */

// Ask the browser for the video's length without uploading anything.
// Resolves null when it can't tell (some formats); the server checks again anyway.
function readVideoDuration(file) {
    return new Promise((resolve) => {
        const probe = document.createElement("video");
        const url = URL.createObjectURL(file);
        let finished = false;

        const done = (seconds) => {
            if (finished) return;
            finished = true;
            URL.revokeObjectURL(url);
            resolve(Number.isFinite(seconds) && seconds > 0 ? seconds : null);
        };

        probe.preload = "metadata";
        probe.onloadedmetadata = () => done(probe.duration);
        probe.onerror = () => done(null);
        setTimeout(() => done(null), 8000);
        probe.src = url;
    });
}

function shortRuleMessage() {
    if ($("isShortToggle").checked && uploadState.duration > MAX_SHORT_SECONDS) {
        return `This video is ${formatDuration(uploadState.duration)} long. Shorts must be ${MAX_SHORT_SECONDS} seconds or shorter.`;
    }
    return null;
}

function refreshShortWarning() {
    const message = shortRuleMessage();
    if (message) showUploadMessage(message);
    else clearUploadMessage();
}

async function acceptVideo(file) {
    clearUploadMessage();

    if (!VIDEO_TYPES.includes(file.type)) {
        return showUploadMessage("Only MP4, MOV or WebM videos are allowed.");
    }
    if (file.size > VIDEO_MAX_BYTES) {
        return showUploadMessage(`That file is ${megabytes(file.size)} MB. The limit is 100 MB.`);
    }

    uploadState.video = file;
    uploadState.duration = null;
    $("videoFileInfo").textContent = `${file.name} · ${megabytes(file.size)} MB`;
    $("videoDropzone").classList.add("has-file");

    // Save some typing: use the file name as the title
    if (!$("uploadTitle").value.trim()) {
        $("uploadTitle").value = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 100);
    }

    const duration = await readVideoDuration(file);
    if (uploadState.video !== file) return; // the user picked a different file meanwhile

    uploadState.duration = duration;
    if (duration) $("videoFileInfo").textContent += ` · ${formatDuration(duration)}`;
    refreshShortWarning();
}

/* ============================================================
   Thumbnail
   ============================================================ */
function acceptThumb(file) {
    if (!IMAGE_TYPES.includes(file.type)) {
        return showUploadMessage("Thumbnail must be a JPG, PNG or WebP image.");
    }
    if (file.size > IMAGE_MAX_BYTES) {
        return showUploadMessage("Thumbnail must be 5 MB or smaller.");
    }

    clearUploadMessage();
    if (uploadState.thumbUrl) URL.revokeObjectURL(uploadState.thumbUrl);
    uploadState.thumb = file;
    uploadState.thumbUrl = URL.createObjectURL(file);
    setImage($("thumbPreview"), uploadState.thumbUrl);
}

/* ============================================================
   Reset, busy state, progress
   ============================================================ */
function resetUploadForm() {
    if (uploadState.busy) return; // never wipe a form that is mid-upload

    $("uploadForm").reset();
    if (uploadState.thumbUrl) URL.revokeObjectURL(uploadState.thumbUrl);
    Object.assign(uploadState, { video: null, duration: null, thumb: null, thumbUrl: null });

    $("videoFileInfo").textContent = "No file selected";
    $("videoDropzone").classList.remove("has-file");
    $("thumbPreview").innerHTML = THUMB_PLACEHOLDER;
    $("uploadProgress").hidden = true;
    $("uploadBar").style.width = "0%";
    $("uploadBar").classList.remove("processing");
    clearUploadMessage();
}

const warnBeforeLeaving = (e) => { e.preventDefault(); e.returnValue = ""; };

function setBusy(busy) {
    uploadState.busy = busy;
    setLoading($("uploadSubmit"), busy);
    $("uploadCancel").classList.toggle("is-disabled", busy);
    $("uploadProgress").hidden = !busy;

    if (busy) {
        $("uploadBar").style.width = "0%";
        $("uploadBar").classList.remove("processing");
        $("uploadLabel").textContent = "Uploading… 0%";
        window.addEventListener("beforeunload", warnBeforeLeaving);
    } else {
        window.removeEventListener("beforeunload", warnBeforeLeaving);
    }
}

// The bar tracks the browser -> our server transfer. After that the server
// forwards the file to Cloudinary, which takes a moment, so we say so.
function onUploadProgress(percent) {
    $("uploadBar").style.width = `${percent}%`;
    if (percent >= 100) {
        $("uploadBar").classList.add("processing");
        $("uploadLabel").textContent = "Processing video… this can take a moment";
    } else {
        $("uploadLabel").textContent = `Uploading… ${percent}%`;
    }
}

/* ============================================================
   Submit
   ============================================================ */
async function submitUpload(e) {
    e.preventDefault();
    if (uploadState.busy) return;
    clearUploadMessage();

    if (!uploadState.video) return showUploadMessage("Choose a video file first.");

    const title = $("uploadTitle").value.trim();
    if (!title) return showUploadMessage("Title is required.");

    const shortProblem = shortRuleMessage();
    if (shortProblem) return showUploadMessage(shortProblem);

    const data = new FormData();
    data.append("title", title);
    data.append("description", $("uploadDescription").value.trim());
    data.append("tags", $("uploadTags").value.trim());
    data.append("category", $("uploadCategory").value);
    data.append("visibility", document.querySelector("input[name='visibility']:checked").value);
    data.append("isShort", $("isShortToggle").checked ? "true" : "false");
    if (uploadState.thumb) data.append("thumbnail", uploadState.thumb);
    data.append("video", uploadState.video);

    setBusy(true);
    try {
        const { video } = await api.upload("/video", data, onUploadProgress);
        showToast(video.moderationStatus === "pending"
            ? "Uploaded. Others will see it once it passes our automatic check."
            : "Video uploaded!");
        location.hash = `channel/${Auth.user().id}`;
    } catch (err) {
        showUploadMessage(err.message);
        $("uploadProgress").hidden = true;
    } finally {
        setBusy(false);
    }
}

/* ============================================================
   Events
   ============================================================ */
$("uploadForm").addEventListener("submit", submitUpload);
$("isShortToggle").addEventListener("change", refreshShortWarning);

$("videoInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // lets the user pick the same file again later
    if (file) acceptVideo(file);
});

$("thumbPick").addEventListener("click", () => $("thumbInput").click());
$("thumbInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) acceptThumb(file);
});

const dropzone = $("videoDropzone");
dropzone.addEventListener("dragover", (e) => { e.preventDefault(); dropzone.classList.add("drag-over"); });
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("drag-over"));
dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("drag-over");
    const file = e.dataTransfer.files[0];
    if (file) acceptVideo(file);
});
dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("videoInput").click(); }
});

/* ============================================================
   Register with the router
   ============================================================ */
App.register("upload", {
    show() {
        if (!Auth.user()?.channel?.hasChannel) {
            showToast("Create a channel before uploading videos.");
            location.replace("#my-channel");
            return false;
        }
        resetUploadForm();
    },
});