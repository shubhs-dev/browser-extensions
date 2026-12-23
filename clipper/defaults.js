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
// Beside its selectors a site has `ignore`: phrases the site adds that aren't part of a video's
// name, taken out of everything clipvault is asked about or sent (withoutIgnored).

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

// One stored entry → { page, people, title, collection, listing, ignore }. Before 1.3.0 an entry was the page
// selector alone, a string.
function siteSelectors(entry) {
  const value = typeof entry === "string" ? { page: entry } : (entry ?? {});
  return {
    ...Object.fromEntries(SITE_FIELDS.map((f) => [f, typeof value[f] === "string" ? value[f] : ""])),
    ignore: Array.isArray(value.ignore) ? value.ignore.filter((p) => typeof p === "string" && p.trim()) : [],
  };
}

const GAP = "\0"; // where a phrase was
// What a phrase can leave dangling: brackets around nothing, separators on either side.
const EMPTY_BRACKETS = /[([{][\s\0]*\0[\s\0]*[)\]}]/g;
const GAP_RUN = /[\s\0\-–—|·•:~,/&]*\0[\s\0\-–—|·•:~,/&]*/g;

// `text` without each of `phrases`, in any case and only as whole words ("HD" leaves "HDR"), and
// one separator where a phrase stood between two: "Alice - Watch Free - Lakes" → "Alice - Lakes".
function withoutIgnored(text, phrases) {
  let out = text;
  // Longest first: a phrase may contain a shorter one.
  for (const phrase of [...phrases].sort((a, b) => b.length - a.length)) {
    const words = phrase.trim().replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&").replace(/\s+/g, "\\s+");
    if (!words) continue;
    const before = /^[\p{L}\p{N}]/u.test(phrase.trim()) ? "(?<![\\p{L}\\p{M}\\p{N}])" : "";
    const after = /[\p{L}\p{M}\p{N}]$/u.test(phrase.trim()) ? "(?![\\p{L}\\p{M}\\p{N}])" : "";
    out = out.replace(new RegExp(`${before}${words}${after}`, "giu"), GAP);
  }
  if (out === text) return text;
  return out.replace(EMPTY_BRACKETS, GAP).replace(GAP_RUN, (run, offset, whole) => {
    if (offset === 0 || offset + run.length === whole.length) return "";
    const separator = run.match(/[^\s\0]/)?.[0];
    if (!separator) return " ";
    return /[:,]/.test(separator) ? `${separator} ` : ` ${separator} `;
  }).replace(/\s+/g, " ").trim();
}

// Hostname → { page, people, title, collection, listing, ignore }.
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
