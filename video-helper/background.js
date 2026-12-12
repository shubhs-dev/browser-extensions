// Loaded after defaults.js, which defines SELECTOR_FIELDS, DEFAULT_SELECTORS, normalizeHost,
// getSelectors, getSettings and normalizeClipvaultUrl.

const MENU_CONFIGURE = "configure-selector";
// The action a toolbar click doesn't do (copy when a click sends, and the other way round).
const MENU_OTHER = "other-action";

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
  browser.menus.create({
    id: MENU_CONFIGURE,
    title: "Set CSS selectors for this site…",
    contexts: ["action"],
  });
  await browser.action.setTitle({ title: LABELS[click] });
}

function otherAction(click) {
  return click === "send" ? "copy" : "send";
}

browser.menus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === MENU_OTHER) {
    const { click } = await getSettings();
    await run(otherAction(click), tab);
    return;
  }
  if (info.menuItemId !== MENU_CONFIGURE) return;

  const host = hostOf(tab?.url);
  if (host) {
    const url = browser.runtime.getURL(`options/options.html?host=${encodeURIComponent(host)}`);
    browser.tabs.create({ url });
  } else {
    browser.runtime.openOptionsPage();
  }
});

browser.action.onClicked.addListener(async (tab) => {
  const { click } = await getSettings();
  await run(click, tab);
});

function run(action, tab) {
  return action === "send" ? sendToClipvault(tab) : copy(tab);
}

// The text of each of the site's selectors, each collapsed into one line ("" when it has no
// selector or nothing matched). `selector` is the page-title selector, for the copy's badge.
async function readPage(tab) {
  const host = hostOf(tab.url);
  const selectors = host ? (await getSelectors())[host] : undefined;
  const texts = Object.fromEntries(SELECTOR_FIELDS.map((f) => [f, ""]));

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
              out[field] = [...new Set(names)].join(", ");
            } else {
              const el = document.querySelector(sel);
              out[field] = el ? oneLine(el) : "";
            }
          }
          return out;
        },
        args: [selectors],
      });
      Object.assign(texts, result?.result ?? {});
    } catch (err) {
      // Privileged pages (about:, addons.mozilla.org) block injection; fall back to URL only.
      console.warn("Video Helper: could not read page", err);
    }
  }

  return { host, selector: selectors?.page ?? "", texts };
}

async function copy(tab) {
  const { host, selector, texts } = await readPage(tab);
  const cleaned = texts.page;
  const output = cleaned ? `${tab.url} ${cleaned}` : tab.url;

  try {
    await navigator.clipboard.writeText(output);
  } catch (err) {
    console.error("Video Helper: clipboard write failed", err);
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

// Open clipvault's Add page with the link and title filled in (clipvault's
// `/add#send?url=…&title=…`, plus `people`, `video_title` and `collection` when the site's
// selectors read them), in an open clipvault tab when there is one. The values go
// in the fragment, so a reused tab only changes its hash: clipvault isn't reloaded, and asks
// before replacing a link it hasn't added yet.
async function sendToClipvault(tab) {
  if (!hostOf(tab.url)) {
    await flashBadge(tab.id, "✗", "#d70022", "Only a web page can be sent to clipvault");
    return;
  }
  const { clipvaultUrl } = await getSettings();
  const base = normalizeClipvaultUrl(clipvaultUrl);
  if (!base) {
    await flashBadge(tab.id, "✗", "#d70022", "The clipvault address in the settings isn't valid");
    return;
  }

  // Without a selector (or a match), the tab's own title: clipvault splits it either way.
  const { texts } = await readPage(tab);
  const title = texts.page || tab.title || "";
  const params = new URLSearchParams({ url: tab.url, title });
  // Read on their own, these win over clipvault's split for their fields.
  const named = { people: texts.people, video_title: texts.title, collection: texts.collection };
  for (const [param, value] of Object.entries(named)) {
    if (value) params.set(param, value);
  }
  const fragment = `#send?${params}`;

  // A match pattern can't name a port: ask by host, then keep clipvault's own origin.
  const { protocol, hostname } = new URL(base);
  const candidates = await browser.tabs.query({ url: `${protocol}//${hostname}/*` });
  const open = candidates.find((t) => originOf(t.url) === base);
  if (open) {
    // Keep the tab's own page: clipvault moves to Add itself.
    const page = open.url.split("#")[0];
    await browser.tabs.update(open.id, { url: page + fragment, active: true });
    await browser.windows.update(open.windowId, { focused: true });
  } else {
    await browser.tabs.create({ url: `${base}/add${fragment}`, index: tab.index + 1 });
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
//   ↺ amber   downloaded before, but no longer where it was put
// Nothing known, no token, or clipvault unreachable: no badge.

const CHECK_DELAY = 1200; // ms after the last change: a single-page site updates in steps
const pending = new Map(); // tabId → timer

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" || changeInfo.url || changeInfo.title) {
    scheduleCheck(tab, CHECK_DELAY);
  }
});
browser.tabs.onRemoved.addListener((tabId) => {
  clearTimeout(pending.get(tabId));
  pending.delete(tabId);
});

function scheduleCheck(tab, delay) {
  clearTimeout(pending.get(tab.id));
  pending.set(tab.id, setTimeout(() => {
    pending.delete(tab.id);
    checkTab(tab.id).catch((err) => console.warn("Video Helper: check failed", err));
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

  // Without permission for the site, the page can't be read before a click: the tab's
  // title stands in, as it does for a send.
  const { texts } = await readPage(tab);
  const params = new URLSearchParams({ url: tab.url, title: texts.page || tab.title || "" });
  const named = { people: texts.people, video_title: texts.title, collection: texts.collection };
  for (const [param, value] of Object.entries(named)) {
    if (value) params.set(param, value);
  }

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
    console.warn("Video Helper: clipvault didn't answer", err);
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
  naming: "In clipvault's queue, waiting for a name",
  queued: "In clipvault's queue",
  downloading: "Downloading in clipvault",
  waiting: "Downloaded, waiting for clipvault to encode it",
  encoding: "Being encoded by clipvault",
};

function badgeFor({ name, same_as: sameAs, seen, active, on_the_way: onTheWay = [] }) {
  const inLibrary = sameAs.length > 0;
  const present = seen.find((s) => s.present);
  if (inLibrary || present) {
    const lines = ["Already in clipvault"];
    for (const path of sameAs) lines.push(`• ${path}`);
    if (present) lines.push(`Downloaded ${present.added_at.slice(0, 10)}: ${present.where}`);
    return { text: "✓", color: "#2ac3a2", title: lines.join("\n") };
  }
  if (active.length) {
    const what = ACTIVE_WHAT[active[0].status] ?? "In clipvault's queue";
    return { text: "↓", color: "#0060df", title: `${what}${active[0].name ? `: ${active[0].name}` : ""}` };
  }
  // Another link, the same video by name, on its way in.
  if (onTheWay.length) {
    return { text: "↓", color: "#0060df", title: `On its way into clipvault (another link): ${onTheWay[0].name}` };
  }
  if (seen.length) {
    const last = seen[0];
    return { text: "↺", color: "#ff9400",
      title: `Downloaded before (${last.added_at.slice(0, 10)}${last.name ? `, as ${last.name}` : ""}), but it's no longer where it was put` };
  }
  return name ? { text: "", color: "#2ac3a2", title: `New to clipvault: would be ${name}` } : null;
}
