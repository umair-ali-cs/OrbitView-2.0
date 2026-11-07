"use strict";

// Relative URL: works on localhost and on Render with no changes
const API_BASE = "/api";
const TOKEN_KEY = "orbitview_token";
const USER_KEY = "orbitview_user";

// Everything about the saved login lives here
const Session = {
    getToken() { return localStorage.getItem(TOKEN_KEY); },
    getUser() {
        try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; }
    },
    save(token, user) {
        localStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(USER_KEY, JSON.stringify(user));
    },
    setUser(user) { localStorage.setItem(USER_KEY, JSON.stringify(user)); },
    clear() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
    },
    isLoggedIn() { return Boolean(this.getToken()); },
};

class ApiError extends Error {
    constructor(message, status) {
        super(message);
        this.name = "ApiError";
        this.status = status; // 0 means the server could not be reached
    }
}

// One place for every request: JSON handling, token header, error shape
async function apiRequest(path, { method = "GET", body, auth = true } = {}) {
    const headers = {};
    const options = { method, headers };

    if (body instanceof FormData) {
        options.body = body; // file uploads: the browser sets the multipart header itself
    } else if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
    }

    const token = Session.getToken();
    if (auth && token) headers.Authorization = `Bearer ${token}`;

    let res;
    try {
        res = await fetch(API_BASE + path, options);
    } catch {
        throw new ApiError("Cannot reach the server. Check your connection.", 0);
    }

    let data = null;
    try { data = await res.json(); } catch { /* empty or non-JSON body */ }

    if (!res.ok) {
        // A 401 on a request that carried a token means the session is dead
        if (res.status === 401 && auth && token) {
            window.dispatchEvent(new CustomEvent("auth:expired"));
        }
        throw new ApiError(data?.message || "Something went wrong.", res.status);
    }
    return data;
}

// Upload with progress. fetch() can't report upload progress, XHR can.
function apiUpload(path, formData, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", API_BASE + path);

        const token = Session.getToken();
        if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
        };

        xhr.onload = () => {
            let data = null;
            try { data = JSON.parse(xhr.responseText); } catch { /* non-JSON body */ }

            if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
            if (xhr.status === 401 && token) window.dispatchEvent(new CustomEvent("auth:expired"));
            reject(new ApiError(data?.message || "Upload failed.", xhr.status));
        };

        xhr.onerror = () => reject(new ApiError("Network error during upload.", 0));
        xhr.ontimeout = () => reject(new ApiError("Upload timed out.", 0));
        xhr.timeout = 10 * 60 * 1000; // 10 minutes

        xhr.send(formData);
    });
}

const api = {
    get: (path, opts) => apiRequest(path, opts),
    post: (path, body, opts) => apiRequest(path, { ...opts, method: "POST", body }),
    put: (path, body, opts) => apiRequest(path, { ...opts, method: "PUT", body }),
    del: (path, opts) => apiRequest(path, { ...opts, method: "DELETE" }),
    upload: (path, body, onProgress) => apiUpload(path, body, onProgress),
};