// Shared by the toolbar popup (rules for the current site) and the options page (all sites).
const mode = document.body.dataset.mode;
const $ = (id) => document.getElementById(id);
const form = $("form");
const status = $("status");
let currentHost = null; // popup: the active tab's hostname
let editing = null; // rule being edited, or null for a new one
let cachedRules = []; // kept current so a save can start without an await (see submit)

const patternFor = (host) => `*://${host}/*`;

async function getRules() {
  const { rules = [] } = await browser.storage.local.get("rules");
  cachedRules = rules;
  return rules;
}

function setRules(rules) {
  cachedRules = rules;
  return browser.storage.local.set({ rules });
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
  if ((rule.text || "").trim()) desc.append(` whose text ${rule.mode === "equals" ? "equals" : "contains"} “${rule.text.trim()}”`);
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
    if (!mine.length) list.append(el("p", { className: "empty", textContent: "No rules for this site yet." }));
    mine.forEach((r) => list.append(ruleRow(r)));
    return;
  }

  const hosts = [...new Set(rules.map((r) => r.host))].sort();
  if (!hosts.length) list.append(el("p", { className: "empty", textContent: "No rules yet. Open a site and click the Page Veil toolbar button to add one." }));
  for (const host of hosts) {
    const heading = el("h3", { textContent: host });
    if (!(await browser.permissions.contains({ origins: [patternFor(host)] }))) {
      const grant = el("button", { type: "button", textContent: "Allow access" });
      grant.addEventListener("click", () => browser.permissions.request({ origins: [patternFor(host)] }).then(render));
      heading.append(" ", grant);
    }
    list.append(heading);
    rules.filter((r) => r.host === host).forEach((r) => list.append(ruleRow(r)));
  }
}

function startEdit(rule) {
  editing = rule;
  form.hidden = false;
  $("form-title").textContent = mode === "options" ? `Edit rule for ${rule.host}` : "Edit rule";
  $("match").value = rule.matchSelector;
  $("mode").value = rule.mode || "contains";
  $("text").value = rule.text || "";
  $("scope").value = rule.scope || "closest";
  $("hide").value = rule.hideSelector || "";
  $("save").textContent = "Save changes";
  $("cancel").hidden = false;
  status.textContent = "";
  $("match").focus();
}

function resetForm() {
  editing = null;
  form.reset();
  $("form-title").textContent = "New rule";
  $("save").textContent = "Save rule";
  $("cancel").hidden = true;
  form.hidden = mode === "options";
}

function validSelector(selector) {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

function showError(message) {
  status.textContent = message;
  status.className = "error";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const matchSelector = $("match").value.trim();
  const hideSelector = $("hide").value.trim();
  if (!validSelector(matchSelector)) return showError("The first selector isn't valid CSS.");
  if (hideSelector && !validSelector(hideSelector)) return showError("The hide selector isn't valid CSS.");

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
    status.textContent = "Saved.";
    status.className = "";
    $("access").hidden = true;
  } else {
    showError("Saved, but the site access request was declined, so the rule won't run yet.");
    refreshAccess();
  }
});

$("cancel").addEventListener("click", () => {
  resetForm();
  status.textContent = "";
});

async function refreshAccess() {
  if (mode !== "popup" || !currentHost) return;
  $("access").hidden = await browser.permissions.contains({ origins: [patternFor(currentHost)] });
}

async function init() {
  if (mode === "popup") {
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
    $("host").textContent = currentHost;
    $("grant").addEventListener("click", () => browser.permissions.request({ origins: [patternFor(currentHost)] }).then(refreshAccess));
    const hasRules = (await getRules()).some((r) => r.host === currentHost);
    if (hasRules) await refreshAccess();
    form.hidden = false;
  }
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.rules) {
      cachedRules = changes.rules.newValue || [];
      if (mode === "options") render();
    }
  });
  render();
}

init();
