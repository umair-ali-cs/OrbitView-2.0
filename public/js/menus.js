"use strict";

// One shared popup menu for every ⋮ button.
const cardMenu = el("div", "popup-menu");
cardMenu.hidden = true;
cardMenu.setAttribute("role", "menu");
document.body.appendChild(cardMenu);

let menuButton = null;

function closeCardMenu() {
    cardMenu.hidden = true;
    menuButton = null;
}

function menuItemsFor(card) {
    const items = [{ icon: "fa-solid fa-share", label: "Share", onClick: () => copyLink(card.dataset.href) }];

    // Your own videos get a shortcut to the page that has the edit and delete buttons
    const owner = card.dataset.ownerId;
    if (owner && owner === Auth.user()?.id) {
        items.push({ icon: "fa-solid fa-pen", label: "Edit or delete", href: `#watch/${card.dataset.videoId}` });
    }
    return items;
}

function openCardMenu(button, items) {
    cardMenu.replaceChildren(...items.map((item) => {
        const row = el(item.href ? "a" : "button", "popup-menu__item");
        row.setAttribute("role", "menuitem");
        if (item.href) row.href = item.href;
        else row.type = "button";

        row.append(el("i", item.icon), document.createTextNode(item.label));
        row.addEventListener("click", () => { closeCardMenu(); item.onClick?.(); });
        return row;
    }));

    cardMenu.hidden = false;
    menuButton = button;

    // Place it under the button, keeping it on screen
    const rect = button.getBoundingClientRect();
    const width = cardMenu.offsetWidth;
    const height = cardMenu.offsetHeight;
    cardMenu.style.top = `${Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - height - 8))}px`;
    cardMenu.style.left = `${Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))}px`;
}

document.addEventListener("click", (e) => {
    const share = e.target.closest("[data-share]");
    if (share) return copyLink(share.dataset.share);
    const button = e.target.closest(".card-menu-btn");

    if (button) {
        if (menuButton === button) return closeCardMenu(); // second click closes it
        const card = button.closest("[data-video-id]");
        if (card) openCardMenu(button, menuItemsFor(card));
        return;
    }
    if (!e.target.closest(".popup-menu")) closeCardMenu();
});

document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCardMenu(); });
window.addEventListener("hashchange", closeCardMenu);
window.addEventListener("scroll", closeCardMenu, { passive: true, capture: true });
window.addEventListener("resize", closeCardMenu);