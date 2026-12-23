// Loaded after defaults.js, which defines SELECTOR_FIELDS, DEFAULT_SELECTORS, normalizeHost,
// getSelectors, getSettings, withoutIgnored and normalizeClipvaultUrl.

// The icon's menu. The action a click doesn't do (copy when a click sends, and the other way round).
const MENU_OTHER = "other-action";
const MENU_OPEN = "open-clipvault";
const MENU_SITE = "set-up-site";
const MENU_SETTINGS = "settings";
// On any link in a page.
const MENU_LINK = "send-link";

const LABELS = { send: "Send to clipvault", copy: "Copy URL + title" };

browser.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "install") {
    await browser.storage.local.set({ selectors: DEFAULT_SELECTORS });
  }
  await setUpMenus();
});

browser.runtime.onStartup.addListener(setUpMenus);

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && "click" in changes) setUpMenus();
});

// The menus and the toolbar tooltip follow the click setting.
async function setUpMenus() {
  const { click } = await getSettings();
  await browser.menus.removeAll();
  browser.menus.create({
    id: MENU_OTHER,
    title: LABELS[otherAction(click)],
    contexts: ["action"],
  });
  browser.menus.create({ id: MENU_OPEN, title: "Open clipvault", contexts: ["action"] });
  browser.menus.create({ id: "separator", type: "separator", contexts: ["action"] });
  // Named after the site as the menu opens (onShown).
  browser.menus.create({ id: MENU_SITE, title: "Set up this site…", contexts: ["action"] });
  browser.menus.create({ id: MENU_SETTINGS, title: "Clipper settings…", contexts: ["action"] });
  browser.menus.create({
    id: MENU_LINK,
    title: "Send link to clipvault",
    contexts: ["link"],
    targetUrlPatterns: ["*://*/*"],
  });
  await browser.action.setTitle({ title: LABELS[click] });
}

function otherAction(click) {
  return click === "send" ? "copy" : "send";
}

browser.menus.onShown.addListener(async (info, tab) => {
  if (!info.menuIds.includes(MENU_SITE)) return;
  const host = hostOf(tab?.url);
  await browser.menus.update(MENU_SITE, {
    // "&" marks the next letter as the item's access key; a hostname has none to escape.
    title: host ? `Set up ${host}…` : "Set up this site…",
    enabled: Boolean(host),
  });
  await browser.menus.refresh();
});

browser.menus.onClicked.addListener(async (info, tab) => {
  switch (info.menuItemId) {
    case MENU_OTHER: {
      const { click } = await getSettings();
      return run(otherAction(click), tab);
    }
    case MENU_OPEN:
      return openClipvault(tab);
    case MENU_SITE:
      return setUpSite(tab);
    case MENU_SETTINGS:
      return browser.runtime.openOptionsPage();
    case MENU_LINK:
      return sendLink(info, tab);
  }
});

// The settings with the tab's site ready to fill in.
function setUpSite(tab) {
  const host = hostOf(tab?.url);
  if (!host) return browser.runtime.openOptionsPage();
  const url = browser.runtime.getURL(`options/options.html?host=${encodeURIComponent(host)}`);
  return browser.tabs.create({ url, index: tab.index + 1 });
}

browser.action.onClicked.addListener(async (tab) => {
  const { click } = await getSettings();
  await run(click, tab);
});

function run(action, tab) {
  return action === "send" ? sendToClipvault(tab) : copy(tab);
}

// The text of each of the site's selectors as the page has it, each collapsed into one line (""
// when it has no selector or nothing matched), `people` a list. `selector` is the page-title
// selector, for the copy's badge; `ignore` the site's phrases to take out for clipvault.
async function readPage(tab) {
  const host = hostOf(tab.url);
  const selectors = host ? (await getSelectors())[host] : undefined;
  const texts = Object.fromEntries(SELECTOR_FIELDS.map((f) => [f, f === "people" ? [] : ""]));

  if (selectors && SELECTOR_FIELDS.some((f) => selectors[f])) {
    try {
      const [result] = await browser.scripting.executeScript({
        target: { tabId: tab.id },
        func: (sels) => {
          const oneLine = (el) => el.innerText.replace(/\s+/g, " ").trim();
          const out = {};
          for (const [field, sel] of Object.entries(sels)) {
            if (!sel) continue;
            if (field === "people") {
              // One element per person: every match, each name once.
              const names = [...document.querySelectorAll(sel)].map(oneLine).filter(Boolean);
              out[field] = [...new Set(names)];
            } else {
              const el = document.querySelector(sel);
              out[field] = el ? oneLine(el) : "";
            }
          }
          return out;
        },
        args: [Object.fromEntries(SELECTOR_FIELDS.map((f) => [f, selectors[f]]))],
      });
      Object.assign(texts, result?.result ?? {});
    } catch (err) {
      // Privileged pages (about:, addons.mozilla.org) block injection; fall back to URL only.
      console.warn("Clipper: could not read page", err);
    }
  }

  return { host, selector: selectors?.page ?? "", ignore: selectors?.ignore ?? [], texts };
}

// What clipvault is sent, or asked about, for the tab's page: its link, its title and the fields
// read on their own (these win over clipvault's split of the title), less the ignored phrases.
async function videoParams(tab) {
  const { texts, ignore } = await readPage(tab);
  const clean = (text) => withoutIgnored(text, ignore);
  // Without a selector, a match or Firefox's permission for the site, the tab's own title.
  const params = new URLSearchParams({ url: tab.url, title: clean(texts.page) || clean(tab.title || "") });
  const people = [...new Set(texts.people.map(clean).filter(Boolean))].join(", ");
  const named = { people, video_title: clean(texts.title), collection: clean(texts.collection) };
  for (const [param, value] of Object.entries(named)) {
    if (value) params.set(param, value);
  }
  return params;
}

async function copy(tab) {
  const { host, selector, texts } = await readPage(tab);
  const cleaned = texts.page;
  const output = cleaned ? `${tab.url} ${cleaned}` : tab.url;

  try {
    await navigator.clipboard.writeText(output);
  } catch (err) {
    console.error("Clipper: clipboard write failed", err);
    await flashBadge(tab.id, "✗", "#d70022", "Copy failed");
    return;
  }

  if (cleaned) {
    await flashBadge(tab.id, "✓", "#2ac3a2", `Copied: ${output}`);
  } else if (!selector) {
    await flashBadge(tab.id, "!", "#ff9400",
      `No selector set for ${host || "this page"} — copied URL only. Right-click the icon to set one.`);
  } else {
    await flashBadge(tab.id, "!", "#ff9400", `No element matched "${selector}" — copied URL only`);
  }
}

// Send the page itself, with what the site's selectors read off it.
async function sendToClipvault(tab) {
  if (!hostOf(tab.url)) {
    await flashBadge(tab.id, "✗", "#d70022", "Only a web page can be sent to clipvault");
    return;
  }
  await openClipvault(tab, await videoParams(tab));
}

// Send a link on the page without opening it. Only its text is known of the video; a thumbnail's
// is empty or just the length ("12:34"), and then the name is left for clipvault's form.
async function sendLink({ linkUrl, linkText }, tab) {
  // The text includes Clipper's own mark on a listing page's link.
  const text = (linkText ?? "").replace(/^\s*[✓↓↺≈]/, "").replace(/\s+/g, " ").trim();
  const isTitle = text !== linkUrl && !/^[\d:\s]*$/.test(text);
  const title = isTitle ? withoutIgnored(text, await ignoredOn(tab.url)) : "";
  await openClipvault(tab, new URLSearchParams({ url: linkUrl, title }));
}

// Bring clipvault up, in its open tab when there is one, else in a new tab next to `tab`. With
// `send`, on its Add page with the link and title filled in (clipvault's
// `/add#send?url=…&title=…`, plus `people`, `video_title` and `collection` when the site's
// selectors read them). The values go in the fragment, so a reused tab only changes its hash:
// clipvault isn't reloaded, and asks before replacing a link it hasn't added yet.
async function openClipvault(tab, send) {
  const { clipvaultUrl } = await getSettings();
  const base = normalizeClipvaultUrl(clipvaultUrl);
  if (!base) {
    await flashBadge(tab.id, "✗", "#d70022", "The clipvault address in the settings isn't valid");
    return;
  }
  const fragment = send ? `#send?${send}` : "";

  // A match pattern can't name a port: ask by host, then keep clipvault's own origin.
  const { protocol, hostname } = new URL(base);
  const candidates = await browser.tabs.query({ url: `${protocol}//${hostname}/*` });
  const open = candidates.find((t) => originOf(t.url) === base);
  if (open) {
    // Keep the tab's own page: clipvault moves to Add itself.
    const url = send && open.url.split("#")[0] + fragment;
    await browser.tabs.update(open.id, { active: true, ...(url && { url }) });
    await browser.windows.update(open.windowId, { focused: true });
  } else {
    await browser.tabs.create({ url: `${base}/${send ? `add${fragment}` : ""}`, index: tab.index + 1 });
  }
}

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function hostOf(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol.startsWith("http") ? normalizeHost(hostname) : null;
  } catch {
    return null;
  }
}

// A click's result for two seconds, then the page's check again (which a send may have changed).
async function flashBadge(tabId, text, color, title) {
  await setBadge(tabId, { text, color, title });
  setTimeout(async () => {
    await setBadge(tabId, null);
    try {
      scheduleCheck(await browser.tabs.get(tabId), 0);
    } catch {
      // The tab closed meanwhile.
    }
  }, 2000);
}

// null clears the tab's badge and tooltip.
async function setBadge(tabId, badge) {
  if (badge) {
    await browser.action.setBadgeBackgroundColor({ tabId, color: badge.color });
    await browser.action.setBadgeText({ tabId, text: badge.text });
    await browser.action.setTitle({ tabId, title: badge.title });
  } else {
    await browser.action.setBadgeText({ tabId, text: "" });
    await browser.action.setTitle({ tabId, title: null });
  }
}

// ── Checking pages against clipvault ──
// On a site with selectors, with a token set: as a page loads (or a single-page site moves to
// another video), ask clipvault's `/api/check` what it knows, and show it on the icon:
//   ✓ green   in the library (a video with the same name), or downloaded before and still there
//   ↓ blue    in clipvault's queue
//   ≈ grey    possibly in the library: the same title, with other people or another collection
//   ↺ amber   downloaded before, but no longer in clipvault, and nothing like it is
// Nothing known, no token, or clipvault unreachable: no badge.

const CHECK_DELAY = 1200; // ms after the last change: a single-page site updates in steps
const RETURN_DELAY = 200; // ms after coming back to a tab: its window's focus may follow
const pending = new Map(); // tabId → timer

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" || changeInfo.url || changeInfo.title) {
    scheduleCheck(tab, CHECK_DELAY);
  }
});
// Back on a tab, or on its window: clipvault may know more than when the page loaded (a link just
// queued, a download finished, another library running).
browser.tabs.onActivated.addListener(({ tabId }) => {
  recheck(tabId);
});
// Firefox for Android has no windows.
browser.windows?.onFocusChanged.addListener(async (windowId) => {
  if (windowId === browser.windows.WINDOW_ID_NONE) return;
  const [tab] = await browser.tabs.query({ active: true, windowId });
  if (tab) recheck(tab.id);
});
// A check already waiting is for a page that's still changing: it stays, or it would be read early.
function recheck(tabId) {
  if (!pending.has(tabId)) scheduleCheck({ id: tabId }, RETURN_DELAY);
}
browser.tabs.onRemoved.addListener((tabId) => {
  clearTimeout(pending.get(tabId));
  pending.delete(tabId);
});

function scheduleCheck(tab, delay) {
  clearTimeout(pending.get(tab.id));
  pending.set(tab.id, setTimeout(() => {
    pending.delete(tab.id);
    checkTab(tab.id).catch((err) => console.warn("Clipper: check failed", err));
  }, delay));
}

async function checkTab(tabId) {
  const tab = await browser.tabs.get(tabId);
  const host = hostOf(tab.url);
  const { clipvaultUrl, token } = await getSettings();
  const base = normalizeClipvaultUrl(clipvaultUrl);
  const selectors = host ? (await getSelectors())[host] : undefined;
  if (!token || !base || !selectors || tab.url.startsWith(base)) {
    await setBadge(tabId, null);
    return;
  }

  const params = await videoParams(tab);

  let answer;
  try {
    const res = await fetch(`${base}/api/check?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: "omit",
      cache: "no-store",
    });
    if (res.status === 401) {
      await setBadge(tabId, { text: "?", color: "#8f8f9d",
        title: "clipvault refused the token: make a new one in its Settings and paste it here" });
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    answer = await res.json();
  } catch (err) {
    // clipvault isn't running or reachable: say nothing rather than something wrong.
    console.warn("Clipper: clipvault didn't answer", err);
    await setBadge(tabId, null);
    return;
  }

  // The tab moved on while clipvault answered: that page's check will follow.
  const now = await browser.tabs.get(tabId).catch(() => null);
  if (!now || now.url !== tab.url) return;
  await setBadge(tabId, badgeFor(answer));
}

// What a download of the page is doing, as clipvault's check reports it.
const ACTIVE_WHAT = {
  naming: (library) => `In the queue for ${library}, waiting for a name`,
  queued: (library) => `In the queue for ${library}`,
  downloading: (library) => `Downloading for ${library}`,
  waiting: (library) => `Downloaded for ${library}, waiting to be encoded`,
  encoding: (library) => `Being encoded for ${library}`,
};

// The library that answered, for the tooltips: clipvault may run any of several at its address.
// Older clipvaults don't name it.
function libraryOf(answer) {
  return answer.library_name || "clipvault";
}

function badgeFor(answer) {
  const library = libraryOf(answer);
  const { name, same_as: sameAs, similar = [], seen, active, on_the_way: onTheWay = [] } = answer;
  const inLibrary = sameAs.length > 0;
  const present = seen.find((s) => s.present);
  if (inLibrary || present) {
    const lines = [`Already in ${library}`];
    for (const path of sameAs) lines.push(`• ${path}`);
    if (present) lines.push(`Downloaded ${present.added_at.slice(0, 10)}: ${present.where}`);
    return { text: "✓", color: "#2ac3a2", title: lines.join("\n") };
  }
  if (active.length) {
    const what = (ACTIVE_WHAT[active[0].status] ?? ACTIVE_WHAT.queued)(library);
    return { text: "↓", color: "#0060df", title: `${what}${active[0].name ? `: ${active[0].name}` : ""}` };
  }
  // Another link, the same video by name, on its way in.
  if (onTheWay.length) {
    return { text: "↓", color: "#0060df", title: `On its way into ${library} (another link): ${onTheWay[0].name}` };
  }
  const last = seen[0];
  const gone = last && `Downloaded before (${last.added_at.slice(0, 10)}${last.name ? `, as ${last.name}` : ""}), but it's no longer in ${library}`;
  // Before a download that's gone: a likely copy says more, and the tooltip has both.
  if (similar.length) {
    const lines = [`Possibly in ${library} already:`, ...similar.slice(0, 5).map((path) => `• ${path}`)];
    if (similar.length > 5) lines.push(`and ${similar.length - 5} more`);
    if (gone) lines.push(gone);
    return { text: "≈", color: "#5b5b66", title: lines.join("\n") };
  }
  if (gone) return { text: "↺", color: "#ff9400", title: gone };
  return name ? { text: "", color: "#2ac3a2", title: `New to ${library}: would be ${name}` } : null;
}

// ── Marking the links on listing pages ──
// On each site with a listing-link selector, while a token is set and Firefox lets the
// extension read the site, content/listing.js runs and marks every video link it finds with what
// clipvault knows about it. It asks through here: only the background script holds the token.

const LISTING_SCRIPT_PREFIX = "listing:";
// How many links clipvault answers at once (its CHECK_BATCH_LIMIT).
const BATCH_LIMIT = 200;

browser.runtime.onStartup.addListener(syncListingScripts);
browser.runtime.onInstalled.addListener(syncListingScripts);
browser.permissions.onAdded.addListener(syncListingScripts);
browser.permissions.onRemoved.addListener(syncListingScripts);
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && ("selectors" in changes || "token" in changes || "clipvaultUrl" in changes)) {
    syncListingScripts();
  }
});

let syncing = Promise.resolve();

// One registered content script per site, kept in step with the settings and the permissions.
function syncListingScripts() {
  syncing = syncing.then(registerListingScripts).catch((err) =>
    console.warn("Clipper: could not set up listing marks", err));
  return syncing;
}

async function registerListingScripts() {
  const registered = await browser.scripting.getRegisteredContentScripts();
  const ours = registered.map((s) => s.id).filter((id) => id.startsWith(LISTING_SCRIPT_PREFIX));
  if (ours.length) await browser.scripting.unregisterContentScripts({ ids: ours });

  const { clipvaultUrl, token } = await getSettings();
  if (!token || !normalizeClipvaultUrl(clipvaultUrl)) return;
  const scripts = [];
  for (const [host, site] of Object.entries(await getSelectors())) {
    if (!site.listing) continue;
    const matches = [`*://${host}/*`, `*://*.${host}/*`];
    if (!(await browser.permissions.contains({ origins: matches }))) continue;
    scripts.push({
      id: `${LISTING_SCRIPT_PREFIX}${host}`,
      matches,
      js: ["content/listing.js"],
      css: ["content/listing.css"],
      runAt: "document_idle",
      persistAcrossSessions: false,
    });
  }
  if (scripts.length) await browser.scripting.registerContentScripts(scripts);
}

browser.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== browser.runtime.id || !sender.tab) return undefined;
  if (message?.type === "listing-selector") return listingSelector(sender.tab.url);
  if (message?.type === "check-links") return checkLinks(message.items, sender.tab.url);
  return undefined;
});

// The phrases to take out of names on the page's site.
async function ignoredOn(url) {
  const host = hostOf(url);
  return (host && (await getSelectors())[host]?.ignore) || [];
}

// The listing-link selector for the tab's site ("" for none).
async function listingSelector(url) {
  const host = hostOf(url);
  const site = host ? (await getSelectors())[host] : undefined;
  return site?.listing ?? "";
}

// [{url, title}] → clipvault's answer for each, in order; null when it can't be asked.
async function checkLinks(items, pageUrl) {
  if (!Array.isArray(items) || !items.length) return [];
  const { clipvaultUrl, token } = await getSettings();
  const base = normalizeClipvaultUrl(clipvaultUrl);
  if (!token || !base) return null;
  const ignore = await ignoredOn(pageUrl);
  const clean = items.slice(0, BATCH_LIMIT).map((i) => ({
    url: String(i?.url ?? ""), title: withoutIgnored(String(i?.title ?? "").slice(0, 500), ignore),
  }));
  try {
    const res = await fetch(`${base}/api/check/batch`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ items: clean }),
      credentials: "omit",
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const answer = await res.json();
    const library = libraryOf(answer);
    return answer.items.map((item) => markFor(item, library));
  } catch (err) {
    // clipvault isn't running, or is older than 0.6.0: no marks rather than wrong ones.
    console.warn("Clipper: clipvault didn't answer for the listing", err);
    return null;
  }
}

// One link's mark, matching the toolbar badge: { text, kind, title }, or null for none.
function markFor({ state, detail }, library) {
  if (state === "library") {
    return { text: "✓", kind: "have", title: `Already in ${library}${detail ? `: ${detail}` : ""}` };
  }
  if (state in ACTIVE_WHAT) {
    return { text: "↓", kind: "coming", title: `${ACTIVE_WHAT[state](library)}${detail ? `: ${detail}` : ""}` };
  }
  if (state === "on_the_way") {
    return { text: "↓", kind: "coming", title: `On its way into ${library} (another link): ${detail}` };
  }
  if (state === "similar") {
    return { text: "≈", kind: "maybe", title: `Possibly in ${library} already: ${detail}` };
  }
  if (state === "gone") {
    return { text: "↺", kind: "gone",
      title: `Downloaded before${detail ? ` (${detail})` : ""}, but it's no longer in ${library}` };
  }
  return null;
}
