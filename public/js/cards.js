"use strict";

// Every card is built with DOM calls and textContent, so titles can never inject HTML.

// Shorts open in the vertical player, everything else on the watch page
const videoHref = (video) => (video.isShort ? `#shorts/${video.id}` : `#watch/${video.id}`);

function fallbackThumb() {
  const box = el("span", "thumb-fallback");
  box.appendChild(el("i", "fa-solid fa-play"));
  return box;
}

// The clickable thumbnail shared by every card type
function thumbNode(video, className, showShortBadge = false) {
  const link = el("a", className);
  link.href = videoHref(video);
  link.setAttribute("aria-label", video.title);

  if (video.thumbnailUrl) {
    const img = el("img");
    img.src = video.thumbnailUrl;
    img.alt = "";
    img.loading = "lazy";
    img.onerror = () => img.replaceWith(fallbackThumb()); // thumbnail missing or still processing
    link.appendChild(img);
  } else {
    link.appendChild(fallbackThumb());
  }

  link.appendChild(el("span", "thumb-duration", formatDuration(video.duration)));

  if (video.moderationStatus === "pending") {
    link.appendChild(el("span", "thumb-badge thumb-badge--warn", "Checking"));
  } else if (video.moderationStatus === "rejected") {
    link.appendChild(el("span", "thumb-badge thumb-badge--bad", "Rejected"));
  } else if (video.visibility && video.visibility !== "public") {
    // Only the owner ever receives non-public videos in a list
    link.appendChild(el("span", "thumb-badge", video.visibility));
  } else if (showShortBadge && video.isShort) {
    link.appendChild(el("span", "thumb-badge thumb-badge--short", "Short"));
  }
  return link;
}

function createAvatar(owner) {
  const link = el("a", "video-card__avatar");
  link.href = `#channel/${owner.id}`;
  link.setAttribute("aria-label", owner.name);

  if (owner.avatarUrl) {
    const img = el("img");
    img.src = owner.avatarUrl;
    img.alt = "";
    img.loading = "lazy";
    link.appendChild(img);
  } else {
    link.textContent = initials(owner.name);
    link.style.background = avatarColor(owner.username);
  }
  return link;
}

// The ⋮ button. menus.js listens for clicks on it.
function createMenuButton() {
  const button = el("button", "card-menu-btn");
  button.type = "button";
  button.setAttribute("aria-label", "More options");
  button.setAttribute("aria-haspopup", "menu");
  button.appendChild(el("i", "fa-solid fa-ellipsis-vertical"));
  return button;
}

// What the ⋮ menu needs to know about a card
function tagCard(card, video) {
  card.dataset.videoId = video.id;
  card.dataset.href = videoHref(video);
  card.dataset.ownerId = video.owner.id || "";
}

const statsLine = (video) =>
  `${formatCount(video.views)} ${video.views === 1 ? "view" : "views"} · ${timeAgo(video.createdAt)}`;

function createVideoCard(video, options = {}) {
  const card = el("article", "video-card");
  tagCard(card, video);
  card.appendChild(thumbNode(video, "video-card__thumb", true));

  const info = el("div", "video-card__info");
  if (!options.compact) info.appendChild(createAvatar(video.owner));

  const meta = el("div", "video-card__meta");
  const title = el("a", "video-card__title", video.title);
  title.href = videoHref(video);
  meta.appendChild(title);

  if (!options.compact) {
    const channel = el("a", "video-card__channel", video.owner.name);
    channel.href = `#channel/${video.owner.id}`;
    meta.appendChild(channel);
  }
  meta.appendChild(el("p", "video-card__stats", statsLine(video)));

  info.append(meta, createMenuButton());
  card.appendChild(info);
  return card;
}

// Search results: a wide row with the description under the channel
function createResultCard(video) {
  const card = el("article", "result-card");
  tagCard(card, video);
  card.appendChild(thumbNode(video, "result-card__thumb", true));

  const body = el("div", "result-card__body");
  const title = el("a", "result-card__title", video.title);
  title.href = videoHref(video);

  const channel = el("div", "result-card__channel");
  const name = el("a", "", video.owner.name);
  name.href = `#channel/${video.owner.id}`;
  channel.append(createAvatar(video.owner), name);

  body.append(title, el("p", "result-card__stats", statsLine(video)), channel);
  if (video.description) body.appendChild(el("p", "result-card__desc", video.description));

  card.append(body, createMenuButton());
  return card;
}

function createShortCard(video) {
  const card = el("article", "short-card");
  card.appendChild(thumbNode(video, "short-card__thumb"));

  const info = el("div", "short-card__info");
  const title = el("a", "short-card__title", video.title);
  title.href = videoHref(video);

  info.append(title, el("p", "short-card__stats", `${formatCount(video.views)} ${video.views === 1 ? "view" : "views"}`));
  card.appendChild(info);
  return card;
}

// A Short on a channel page: the title and a like count sit on top of the picture
function createShortTile(video) {
  const card = el("article", "short-tile");
  tagCard(card, video);
  card.appendChild(thumbNode(video, "short-tile__media"));

  const caption = el("div", "short-tile__caption");
  const title = el("a", "short-tile__title", video.title);
  title.href = videoHref(video);
  caption.append(title, el("p", "short-tile__tag", video.tags[0] ? `#${video.tags[0]}` : "#shorts"));

  const side = el("div", "short-tile__side");
  const likes = el("span", "short-tile__stat");
  likes.append(el("i", "fa-solid fa-thumbs-up"), el("span", "", formatCount(video.likesCount)));

  const share = el("button", "short-tile__share");
  share.type = "button";
  share.dataset.share = videoHref(video);
  share.setAttribute("aria-label", "Share");
  share.appendChild(el("i", "fa-solid fa-share"));

  side.append(likes, share);
  card.append(caption, side);
  return card;
}