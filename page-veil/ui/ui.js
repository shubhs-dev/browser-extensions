// Shared by the toolbar popup (rules for the current site) and the options page (all sites).
const mode = document.body.dataset.mode;
const $ = (id) => document.getElementById(id);
const form = $("form");
const status = $("status");
let currentHost = null; // popup: the active tab's hostname
let currentTabId = null;
let editing = null; // rule being edited, or null for a new one
let cachedRules = []; // kept current so a save can start without an await (see submit)

const patternFor = (host) => `*://${host}/*`;
const isDuration = (m) => m === "longer" || m === "shorter";
const { parseThreshold, format } = globalThis.pageVeilDuration;

async function getRules() {
  const { rules = [] } = await browser.storage.local.get("rules");
  cachedRules = rules;
  return rules;
}

function setRules(rules) {
  cachedRules = rules;
  return browser.storage.local.set({ rules });
}

async function getDisabledHosts() {
  const { disabledHosts = [] } = await browser.storage.local.get("disabledHosts");
  return disabledHosts;
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  for (const child of children) node.append(child);
  return node;
}

function code(text) {
  return el("code", { textContent: text });
}

function describe(rule) {
  const desc = el("div", { className: "desc" }, "Find ", code(rule.matchSelector));
  if (isDuration(rule.mode)) {
    const seconds = parseThreshold(rule.text);
    const limit = seconds === null ? `“${rule.text}” (not a duration)` : format(seconds);
    desc.append(` whose duration is ${rule.mode} than ${limit}`);
  } else if ((rule.text || "").trim()) {
    desc.append(` whose text ${rule.mode === "equals" ? "equals" : "contains"} “${rule.text.trim()}”`);
  }
  const hide = (rule.hideSelector || "").trim();
  if (!hide) desc.append(", hide it");
  else if (rule.scope === "page") desc.append(", hide every ", code(hide), " on the page");
  else desc.append(", hide the closest ", code(hide));
  return desc;
}

function ruleRow(rule) {
  const toggle = el("input", { type: "checkbox", checked: rule.enabled !== false, title: "Enabled" });
  toggle.addEventListener("change", () => update(rule.id, { enabled: toggle.checked }));
  const edit = el("button", { type: "button", textContent: "Edit" });
  edit.addEventListener("click", () => startEdit(rule));
  const del = el("button", { type: "button", textContent: "Delete" });
  del.addEventListener("click", async () => {
    await setRules((await getRules()).filter((r) => r.id !== rule.id));
    if (editing?.id === rule.id) resetForm();
    render();
  });
  return el("div", { className: `rule${rule.enabled === false ? " disabled" : ""}` }, toggle, describe(rule), el("div", { className: "actions" }, edit, del));
}

async function update(id, changes) {
  const rules = await getRules();
  await setRules(rules.map((r) => (r.id === id ? { ...r, ...changes } : r)));
  render();
}

async function render() {
  const rules = await getRules();
  const list = $("list");
  list.replaceChildren();

  if (mode === "popup") {
    const mine = rules.filter((r) => r.host === currentHost);
    $("count").textContent = mine.length;
    $("list-wrap").hidden = !mine.length;
    mine.forEach((r) => list.append(ruleRow(r)));
    refreshSiteStatus();
    return;
  }

  const disabledHosts = await getDisabledHosts();
  const hosts = [...new Set(rules.map((r) => r.host))].sort();
  if (!hosts.length) list.append(el("p", { className: "empty", textContent: "No rules yet. Open a site and click the Page Veil toolbar button to add one." }));
  for (const host of hosts) {
    const heading = el("h3", { textContent: host });
    if (disabledHosts.includes(host)) heading.append(el("span", { className: "off", textContent: " · turned off" }));
    if (!(await browser.permissions.contains({ origins: [patternFor(host)] }))) {
      const grant = el("button", { type: "button", textContent: "Allow access" });
      grant.addEventListener("click", () => browser.permissions.request({ origins: [patternFor(host)] }).then(render));
      heading.append(" ", grant);
    }
    list.append(heading);
    rules.filter((r) => r.host === host).forEach((r) => list.append(ruleRow(r)));
  }
}

function fillForm(rule) {
  $("match").value = rule?.matchSelector || "";
  $("mode").value = rule?.mode || "contains";
  $("text").value = rule?.text || "";
  $("scope").value = rule?.scope || "closest";
  $("hide").value = rule?.hideSelector || "";
  updateTextField();
}

// The search-text box doubles as the duration box; its hint follows the chosen mode.
const textPlaceholder = $("text").placeholder;
function updateTextField() {
  $("text").placeholder = isDuration($("mode").value) ? "e.g. 7:00, 35 min 2 s, 1h (a bare number is minutes)" : textPlaceholder;
}
$("mode").addEventListener("change", updateTextField);

function startEdit(rule) {
  editing = rule;
  form.hidden = false;
  $("form-title").textContent = mode === "options" ? `Edit rule for ${rule.host}` : "Edit rule";
  fillForm(rule);
  $("save").textContent = "Save changes";
  $("cancel").hidden = false;
  status.textContent = "";
  form.scrollIntoView({ block: "start" });
  $("text").focus();
}

// A new rule starts from the site's most recent rule, minus its search text: on one site the
// selectors usually stay the same and only the text changes.
function resetForm() {
  editing = null;
  if (mode === "options") {
    form.hidden = true;
    return;
  }
  const last = cachedRules.filter((r) => r.host === currentHost).at(-1);
  fillForm(last && { ...last, text: "" });
  $("form-title").textContent = "New rule";
  $("save").textContent = "Save rule";
  $("cancel").hidden = true;
  (last ? $("text") : $("match")).focus();
}

function validSelector(selector) {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

function showStatus(message, isError = false) {
  status.textContent = message;
  status.className = isError ? "error" : "";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const matchSelector = $("match").value.trim();
  const hideSelector = $("hide").value.trim();
  if (!validSelector(matchSelector)) return showStatus("The first selector isn't valid CSS.", true);
  if (hideSelector && !validSelector(hideSelector)) return showStatus("The hide selector isn't valid CSS.", true);
  if (isDuration($("mode").value) && parseThreshold($("text").value) === null) {
    return showStatus("Enter a duration such as 7:00, 35 min 2 s or 1h 30m.", true);
  }

  const host = editing ? editing.host : currentHost;
  const fields = { matchSelector, mode: $("mode").value, text: $("text").value.trim(), scope: $("scope").value, hideSelector };
  // Start both calls before any await: the permission request must run inside the click, and
  // Firefox may close the popup when its prompt opens, so the save has to be under way by then.
  const granted = browser.permissions.request({ origins: [patternFor(host)] });
  const saved = setRules(
    editing
      ? cachedRules.map((r) => (r.id === editing.id ? { ...r, ...fields } : r))
      : [...cachedRules, { id: crypto.randomUUID(), host, enabled: true, ...fields }],
  );
  await saved;
  resetForm();
  await render();

  if (await granted.catch(() => false)) {
    showStatus("Saved.");
    refreshAccess();
  } else {
    showStatus("Saved, but the site access request was declined, so the rule won't run yet.", true);
    refreshAccess();
  }
});

$("cancel").addEventListener("click", () => {
  resetForm();
  status.textContent = "";
});

async function refreshAccess() {
  if (mode !== "popup" || !currentHost) return;
  const hasRules = cachedRules.some((r) => r.host === currentHost);
  $("access").hidden = !hasRules || (await browser.permissions.contains({ origins: [patternFor(currentHost)] }));
}

// Asks the page how many elements it is hiding; silent if Page Veil isn't running there.
let statusTimer = null;
function refreshSiteStatus(delay = 400) {
  if (mode !== "popup" || currentTabId === null) return;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(async () => {
    const line = $("site-status");
    if (!$("site-on").checked) {
      line.textContent = "Turned off on this site.";
      return;
    }
    const reply = await browser.tabs.sendMessage(currentTabId, { type: "page-veil-status" }).catch(() => null);
    if (!reply) line.textContent = "";
    else line.textContent = reply.hidden === 1 ? "Hiding 1 element on this page." : `Hiding ${reply.hidden} elements on this page.`;
  }, delay);
}

async function setSiteOn(on) {
  const disabledHosts = (await getDisabledHosts()).filter((h) => h !== currentHost);
  if (!on) disabledHosts.push(currentHost);
  await browser.storage.local.set({ disabledHosts });
  if (on) {
    // Turning it back on doubles as "apply again": restart or re-run the script in this tab.
    await browser.runtime.sendMessage({ type: "page-veil-apply", tabId: currentTabId }).catch(() => false);
  }
  refreshSiteStatus(on ? 400 : 0);
}

async function init() {
  if (mode === "options") {
    browser.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && (changes.rules || changes.disabledHosts)) render();
    });
    render();
    return;
  }

  $("manage").addEventListener("click", (e) => {
    e.preventDefault();
    browser.runtime.openOptionsPage();
    window.close();
  });
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ? new URL(tab.url) : null;
  if (!url || !/^https?:$/.test(url.protocol)) {
    $("unsupported").hidden = false;
    return;
  }
  currentHost = url.hostname;
  currentTabId = tab.id;
  $("host").textContent = currentHost;
  $("grant").addEventListener("click", () => browser.permissions.request({ origins: [patternFor(currentHost)] }).then(refreshAccess));

  const siteOn = $("site-on");
  siteOn.checked = !(await getDisabledHosts()).includes(currentHost);
  siteOn.addEventListener("change", () => setSiteOn(siteOn.checked));
  $("switch-wrap").hidden = false;

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.rules) cachedRules = changes.rules.newValue || [];
  });

  await getRules();
  form.hidden = false;
  resetForm();
  await refreshAccess();
  render();
}

init();
