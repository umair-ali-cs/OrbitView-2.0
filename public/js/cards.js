"use strict";

// Every card is built with DOM calls and textContent, so titles can never inject HTML.

// Shorts open in the vertical player, everything else on the watch page
const videoHref = (video) => (video.isShort ? `#shorts/${video.id}` : `#watch/${video.id}`);

function fallbackThumb() {
  const box = el("span", "thumb-fallback");
  box.appendChild(el("i", "fa-solid fa-play"));
  return box;
}

// The clickable thumbnail shared by both card types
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

  if (video.visibility && video.visibility !== "public") {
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

function createVideoCard(video) {
  const card = el("article", "video-card");
  card.appendChild(thumbNode(video, "video-card__thumb", true));

  const info = el("div", "video-card__info");
  info.appendChild(createAvatar(video.owner));

  const meta = el("div", "video-card__meta");

  const title = el("a", "video-card__title", video.title);
  title.href = videoHref(video);

  const channel = el("a", "video-card__channel", video.owner.name);
  channel.href = `#channel/${video.owner.id}`;

  const views = `${formatCount(video.views)} ${video.views === 1 ? "view" : "views"}`;
  const stats = el("p", "video-card__stats", `${views} · ${timeAgo(video.createdAt)}`);

  meta.append(title, channel, stats);
  info.appendChild(meta);
  card.appendChild(info);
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