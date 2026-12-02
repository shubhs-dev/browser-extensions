// Shared by the background script and the options page.

// Seeded into storage on first install; keyed by normalized hostname.
const DEFAULT_SELECTORS = {
  "youtube.com": "h1.ytd-watch-metadata",
};

// "www.youtube.com" and "youtube.com" share one entry.
function normalizeHost(host) {
  return host.trim().toLowerCase().replace(/^www\./, "");
}

async function getSelectors() {
  const { selectors = {} } = await browser.storage.local.get("selectors");
  return selectors;
}

// What a toolbar click does: "send" (to clipvault) or "copy"; the other is in the icon's
// right-click menu.
const DEFAULT_CLICK = "send";
// clipvault's address; the Tailscale address goes here later.
const DEFAULT_CLIPVAULT_URL = "http://localhost:8642";

async function getSettings() {
  const { click = DEFAULT_CLICK, clipvaultUrl = DEFAULT_CLIPVAULT_URL } =
    await browser.storage.local.get(["click", "clipvaultUrl"]);
  return { click, clipvaultUrl };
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
