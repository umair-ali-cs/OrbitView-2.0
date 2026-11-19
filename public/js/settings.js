"use strict";

// Reuses showAuthMessage() from auth.js, which works for any message element id

function clearMessage(id) {
    $(id).textContent = "";
    $(id).className = "auth-message";
}

/* ============================================================
   Show the current values
   ============================================================ */
function fillSettings() {
    const user = Auth.user();
    if (!user) return;

    $("setUsername").value = user.username;
    $("setEmail").value = user.email;
    $("setEmailPassword").value = "";
    $("emailPwField").hidden = true;
    $("passwordForm").reset();
    clearMessage("profileMessage");
    clearMessage("passwordMessage");

    // Channel card
    const actions = $("channelCardActions");
    if (user.channel?.hasChannel) {
        $("channelCardText").textContent = `Your channel: ${user.channel.name}`;
        actions.replaceChildren(
            Object.assign(el("a", "btn btn--secondary", "View channel"), { href: `#channel/${user.id}` }),
            Object.assign(el("a", "btn btn--secondary", "Edit channel"), { href: "#channel-edit" })
        );
    } else {
        $("channelCardText").textContent = "You don't have a channel yet. Create one to upload videos.";
        actions.replaceChildren(Object.assign(el("a", "btn btn--primary", "Create channel"), { href: "#my-channel" }));
    }
}

// The password field only appears when the email was actually changed
$("setEmail").addEventListener("input", () => {
    const changed = $("setEmail").value.trim().toLowerCase() !== Auth.user().email;
    $("emailPwField").hidden = !changed;
});

/* ============================================================
   Profile
   ============================================================ */
$("profileForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    clearMessage("profileMessage");

    const user = Auth.user();
    const username = $("setUsername").value.trim();
    const email = $("setEmail").value.trim().toLowerCase();

    // Send only what changed
    const changes = {};
    if (username !== user.username) changes.username = username;
    if (email !== user.email) {
        changes.email = email;
        changes.currentPassword = $("setEmailPassword").value;
    }

    if (Object.keys(changes).length === 0) return showAuthMessage("profileMessage", "Nothing to change.");
    if (changes.username !== undefined && (username.length < 3 || username.length > 50)) {
        return showAuthMessage("profileMessage", "Username must be 3 to 50 characters.");
    }
    if (changes.email !== undefined && !changes.currentPassword) {
        return showAuthMessage("profileMessage", "Enter your current password to change your email.");
    }

    const button = $("profileSubmit");
    setLoading(button, true);
    try {
        await api.put("/user/profile", changes);
        await Auth.refresh(); // pull the new values into the saved user and the account menu
        fillSettings();
        showAuthMessage("profileMessage", "Profile updated.", "success");
    } catch (err) {
        showAuthMessage("profileMessage", err.message);
    } finally {
        setLoading(button, false);
    }
});

/* ============================================================
   Password
   ============================================================ */
$("passwordForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    clearMessage("passwordMessage");

    const currentPassword = $("setPwCurrent").value;
    const newPassword = $("setPwNew").value;
    const confirm = $("setPwConfirm").value;

    if (!currentPassword || !newPassword || !confirm) return showAuthMessage("passwordMessage", "Please fill in all fields.");
    if (newPassword.length < 6) return showAuthMessage("passwordMessage", "New password must be at least 6 characters.");
    if (newPassword !== confirm) return showAuthMessage("passwordMessage", "The new passwords do not match.");
    if (newPassword === currentPassword) return showAuthMessage("passwordMessage", "New password must be different from the current one.");

    const button = $("passwordSubmit");
    setLoading(button, true);
    try {
        const { token } = await api.put("/auth/password", { currentPassword, newPassword });
        Session.save(token, Auth.user()); // other devices are signed out; this one keeps working
        $("passwordForm").reset();
        showAuthMessage("passwordMessage", "Password changed.", "success");
    } catch (err) {
        showAuthMessage("passwordMessage", err.message);
    } finally {
        setLoading(button, false);
    }
});

App.register("settings", { show: fillSettings });