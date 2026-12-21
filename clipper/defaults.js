// Shared by the background script and the options page.

// A site's selectors. `page` is the page title (copied after the URL, and sent to clipvault for
// it to split into people, title and collection); `people`, `title` and `collection` read
// those fields on their own, and clipvault takes them over what the split gives. Any may be "".
// people takes every matching element (one per person); the others take the first.
const SELECTOR_FIELDS = ["page", "people", "title", "collection"];
// `listing` is apart from those: on a channel, search or other listing page, the links to
// videos, each marked with what clipvault knows about it (content/listing.js). Never read as text.
const LISTING_FIELD = "listing";
const SITE_FIELDS = [...SELECTOR_FIELDS, LISTING_FIELD];

// Seeded into storage on first install; keyed by normalized hostname.
const DEFAULT_SELECTORS = {
  "youtube.com": {
    page: "h1.ytd-watch-metadata", people: "", title: "", collection: "",
    listing: "a#video-title-link, a#video-title, a.yt-lockup-metadata-view-model__title",
  },
};

// "www.youtube.com" and "youtube.com" share one entry.
function normalizeHost(host) {
  return host.trim().toLowerCase().replace(/^www\./, "");
}

// One stored entry → { page, people, title, collection, listing }. Before 1.3.0 an entry was the page
// selector alone, a string.
function siteSelectors(entry) {
  const value = typeof entry === "string" ? { page: entry } : (entry ?? {});
  return Object.fromEntries(SITE_FIELDS.map((f) => [f, typeof value[f] === "string" ? value[f] : ""]));
}

// Hostname → { page, people, title, collection, listing }.
async function getSelectors() {
  const { selectors = {} } = await browser.storage.local.get("selectors");
  return Object.fromEntries(Object.entries(selectors).map(([host, entry]) => [host, siteSelectors(entry)]));
}

// What a toolbar click does: "send" (to clipvault) or "copy"; the other is in the icon's
// right-click menu.
const DEFAULT_CLICK = "send";
// clipvault's address; the Tailscale address goes here later.
const DEFAULT_CLIPVAULT_URL = "http://localhost:8642";

// `token`: clipvault's extension token (its Settings → Browser extension), for checking pages
// against the library; "" for none, and then nothing is checked.
async function getSettings() {
  const { click = DEFAULT_CLICK, clipvaultUrl = DEFAULT_CLIPVAULT_URL, token = "" } =
    await browser.storage.local.get(["click", "clipvaultUrl", "token"]);
  return { click, clipvaultUrl, token };
}

// The match patterns the checks need: clipvault's address (to ask it) and each site with
// selectors (to read the page as it loads, not only after a click). A pattern can't name a
// port; Firefox matches any.
function checkOrigins(clipvaultUrl, hosts) {
  const origins = [];
  const base = normalizeClipvaultUrl(clipvaultUrl);
  if (base) {
    const { protocol, hostname } = new URL(base);
    origins.push(`${protocol}//${hostname}/*`);
  }
  for (const host of hosts) {
    origins.push(`*://${host}/*`, `*://*.${host}/*`);
  }
  return origins;
}

// An http(s) address with nothing after the host and port; null if it isn't one.
function normalizeClipvaultUrl(value) {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}
