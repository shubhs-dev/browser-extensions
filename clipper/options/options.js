// Loaded after defaults.js, which defines SITE_FIELDS, SELECTOR_FIELDS, normalizeHost, getSelectors,
// getSettings and normalizeClipvaultUrl.

const form = document.getElementById("form");
const rows = document.getElementById("rows");
const status = document.getElementById("status");
const clipvaultUrl = document.getElementById("clipvault-url");
const tokenInput = document.getElementById("token");
const connection = document.getElementById("connection");

function showStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
}

// ── The connection line ──
// Whether the saved address and token work, and which library answers: the same request the
// icon's check makes, about no page. Asked again after a save and on coming back to this page,
// since clipvault may have been started, stopped or switched to another library meanwhile.

const CONNECTION_TIMEOUT = 5000; // ms
let connectionCheck = 0; // the latest check: an older one's late answer is dropped

async function showConnection() {
  const check = ++connectionCheck;
  const { kind, message } = await askConnection();
  if (check !== connectionCheck) return;
  connection.className = kind;
  connection.textContent = message;
}

// { kind: "ok" | "error" | "", message }
async function askConnection() {
  const { clipvaultUrl: address, token } = await getSettings();
  const base = normalizeClipvaultUrl(address);
  if (!base) return { kind: "error", message: "Not connected: the saved address isn't valid" };
  if (!token) return { kind: "", message: "Not connected: no token saved. Clipper can still send links." };
  if (!(await browser.permissions.contains({ origins: checkOrigins(base, []) }))) {
    return { kind: "error", message: "Not connected: Firefox hasn't allowed Clipper to reach clipvault. Click Save to be asked again." };
  }
  let res;
  try {
    res = await fetch(`${base}/api/check`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(CONNECTION_TIMEOUT),
    });
  } catch {
    return { kind: "error", message: `Not connected: no answer from ${base}. Is clipvault running?` };
  }
  if (res.status === 401) {
    return { kind: "error", message: "Not connected: clipvault refused the token. It was replaced or revoked: make a new one in its Settings." };
  }
  const answer = res.ok ? await res.json().catch(() => null) : null;
  if (!Array.isArray(answer?.same_as)) {
    return { kind: "error", message: `Not connected: unexpected answer from ${base} (HTTP ${res.status})` };
  }
  return { kind: "ok", message: `✓ Connected to ${answer.library_name || "clipvault"}` };
}

window.addEventListener("focus", showConnection);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") showConnection();
});

function isValidSelector(sel) {
  try {
    document.createDocumentFragment().querySelector(sel);
    return true;
  } catch {
    return false;
  }
}

const FIELD_LABELS = {
  page: "Page title", people: "People", title: "Title", collection: "Collection", listing: "Listing links",
};
const FIELD_PLACEHOLDERS = {
  page: "h1.title", people: ".cast a", title: "h2.video-title", collection: ".channel-name",
  listing: "a.video-card-title",
};

function textInput(className, placeholder, value) {
  const input = document.createElement("input");
  input.className = className;
  input.type = "text";
  input.spellcheck = false;
  input.autocomplete = "off";
  input.placeholder = placeholder;
  input.value = value;
  return input;
}

// Gives each selector input its own id, for its label.
let rowCount = 0;

// The ignore box's lines, each phrase once.
function ignoredPhrases(text) {
  const phrases = new Map();
  for (const line of text.split("\n")) {
    const phrase = line.replace(/\s+/g, " ").trim();
    if (phrase && !phrases.has(phrase.toLowerCase())) phrases.set(phrase.toLowerCase(), phrase);
  }
  return [...phrases.values()];
}

// One site: its hostname, a selector for each field, and the text to ignore.
function addRow(host = "", selectors = {}) {
  const row = document.createElement("div");
  row.className = "site";

  const head = document.createElement("div");
  head.className = "site-head";
  const hostInput = textInput("host", "example.com", host);
  hostInput.setAttribute("aria-label", "Hostname");
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "Remove";
  remove.title = "Remove (takes effect on Save)";
  remove.addEventListener("click", () => row.remove());
  head.append(hostInput, remove);

  const grid = document.createElement("div");
  grid.className = "selectors";
  for (const field of SITE_FIELDS) {
    const label = document.createElement("label");
    label.textContent = FIELD_LABELS[field];
    const input = textInput(`selector-${field}`, FIELD_PLACEHOLDERS[field], selectors[field] ?? "");
    input.dataset.field = field;
    input.id = `selector-${field}-${++rowCount}`;
    label.htmlFor = input.id;
    grid.append(label, input);
  }

  const ignoreLabel = document.createElement("label");
  ignoreLabel.textContent = "Ignore text";
  const ignore = document.createElement("textarea");
  ignore.className = "ignore";
  ignore.rows = Math.min(8, Math.max(2, selectors.ignore?.length ?? 0));
  ignore.spellcheck = false;
  ignore.placeholder = "Watch Free Online\nFull Episode";
  ignore.value = (selectors.ignore ?? []).join("\n");
  ignore.id = `ignore-${++rowCount}`;
  ignoreLabel.htmlFor = ignore.id;
  grid.append(ignoreLabel, ignore);

  row.append(head, grid);
  rows.append(row);
  return row;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const click = form.elements.click.value || DEFAULT_CLICK;
  const address = clipvaultUrl.value.trim() ? normalizeClipvaultUrl(clipvaultUrl.value) : DEFAULT_CLIPVAULT_URL;
  if (!address) {
    showStatus("The clipvault address must start http:// or https://", true);
    clipvaultUrl.focus();
    return;
  }
  const selectors = {};

  for (const row of rows.children) {
    const host = normalizeHost(row.querySelector(".host").value);
    const site = {};
    for (const input of row.querySelectorAll("[data-field]")) {
      site[input.dataset.field] = input.value.trim();
    }
    const set = SITE_FIELDS.filter((f) => site[f]);
    const ignore = ignoredPhrases(row.querySelector(".ignore").value);
    if (!host && !set.length && !ignore.length) continue;
    if (!host) {
      showStatus("Every site needs a hostname", true);
      return;
    }
    if (!set.length) {
      showStatus(`Set at least one selector for ${host}`, true);
      return;
    }
    const invalid = set.find((f) => !isValidSelector(site[f]));
    if (invalid) {
      showStatus(`Invalid ${FIELD_LABELS[invalid]} selector for ${host}`, true);
      return;
    }
    if (host in selectors) {
      showStatus(`${host} is listed twice`, true);
      return;
    }
    selectors[host] = { ...site, ignore };
  }

  // Checks need to reach clipvault and read the sites. Firefox asks only in answer to a click,
  // so this comes before anything else is awaited.
  const token = tokenInput.value.trim();
  let granted = true;
  if (token) {
    try {
      granted = await browser.permissions.request({ origins: checkOrigins(address, Object.keys(selectors)) });
    } catch (err) {
      console.warn("Clipper: permission request failed", err);
      granted = false;
    }
  }

  await browser.storage.local.set({ selectors, click, clipvaultUrl: address, token });
  clipvaultUrl.value = address;
  showStatus(granted ? "Saved" : "Saved, but without Firefox's permission the icon can't check pages", !granted);
  showConnection();
});

document.getElementById("add").addEventListener("click", () => {
  addRow().querySelector(".host").focus();
});

(async () => {
  const settings = await getSettings();
  form.elements.click.value = settings.click;
  clipvaultUrl.value = settings.clipvaultUrl;
  tokenInput.value = settings.token;
  showConnection();

  const selectors = await getSelectors();
  for (const [host, site] of Object.entries(selectors).sort(([a], [b]) => a.localeCompare(b))) {
    addRow(host, site);
  }

  // Opened from the toolbar context menu: focus (or create) the current site's row.
  const requested = new URLSearchParams(location.search).get("host");
  if (requested) {
    const host = normalizeHost(requested);
    const existing = [...rows.children].find((r) => r.querySelector(".host").value === host);
    const row = existing ?? addRow(host);
    row.querySelector(".selector-page").focus();
  } else if (!rows.children.length) {
    addRow();
  }
})();
