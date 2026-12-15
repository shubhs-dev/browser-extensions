// Keeps the content script registered on exactly the hosts that have enabled rules
// and that the user has granted access to.
const SCRIPT_ID = "page-veil";
const JS = ["content/duration.js", "content/hide.js"]; // hide.js last: its result is the one returned
const CSS = ["content/hide.css"];

const patternFor = (host) => `*://${host}/*`;

async function grantedPatterns() {
  const { rules = [] } = await browser.storage.local.get("rules");
  const hosts = [...new Set(rules.filter((r) => r.enabled !== false).map((r) => r.host))];
  const patterns = [];
  for (const host of hosts) {
    const pattern = patternFor(host);
    if (await browser.permissions.contains({ origins: [pattern] })) patterns.push(pattern);
  }
  return patterns;
}

// Registrations persist across restarts (the default), so they survive the add-on being
// disabled and re-enabled; startup still re-syncs in case permissions changed meanwhile.
async function register() {
  const patterns = await grantedPatterns();
  const existing = await browser.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (existing.length) await browser.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  if (patterns.length) {
    await browser.scripting.registerContentScripts([
      { id: SCRIPT_ID, matches: patterns, js: JS, css: CSS, runAt: "document_start" },
    ]);
  }
  return patterns;
}

// Runs hide.js in a tab: starts it if it isn't running there yet, otherwise makes it re-apply.
// The stylesheet is added only on a first start, so repeated calls don't stack copies of it.
async function injectTab(tabId) {
  const [frame] = await browser.scripting.executeScript({ target: { tabId }, files: JS });
  if (frame?.result === "loaded") await browser.scripting.insertCSS({ target: { tabId }, files: CSS });
}

// Also inject into tabs that are already open, so a new rule works without a reload.
async function injectOpenTabs(patterns) {
  if (!patterns.length) return;
  const tabs = await browser.tabs.query({ url: patterns });
  for (const tab of tabs) {
    try {
      await injectTab(tab.id);
    } catch {
      // Tab not scriptable (e.g. still loading or a privileged page); the registration covers it next load.
    }
  }
}

let queue = Promise.resolve();
function sync({ inject = false } = {}) {
  queue = queue
    .then(async () => {
      const patterns = await register();
      if (inject) await injectOpenTabs(patterns);
    })
    .catch((e) => console.error("Page Veil sync failed:", e));
  return queue;
}

browser.runtime.onStartup.addListener(() => sync());
browser.runtime.onInstalled.addListener(() => sync({ inject: true }));
browser.permissions.onAdded.addListener(() => sync({ inject: true }));
browser.permissions.onRemoved.addListener(() => sync());
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.rules) sync({ inject: true });
});

// The popup's on/off switch asks for a re-apply in its tab when turned back on.
browser.runtime.onMessage.addListener((message) => {
  if (message?.type === "page-veil-apply") return injectTab(message.tabId).then(() => true, () => false);
});
