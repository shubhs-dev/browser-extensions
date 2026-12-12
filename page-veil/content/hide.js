// Hides elements on this page according to the saved rules for its hostname.
// Injected by background.js only on hosts the user granted access to.
(() => {
  if (window.__pageVeilLoaded) return;
  window.__pageVeilLoaded = true;

  const ATTR = "data-page-veil-hidden";
  const host = location.hostname;
  let rules = [];
  let pending = false;

  function textMatches(el, rule) {
    const query = (rule.text || "").trim().toLowerCase();
    if (!query) return true;
    const text = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    return rule.mode === "equals" ? text === query : text.includes(query);
  }

  function queryAll(root, selector) {
    try {
      return root.querySelectorAll(selector);
    } catch {
      return [];
    }
  }

  function targetsFor(rule) {
    const out = new Set();
    const matched = [...queryAll(document, rule.matchSelector)].filter((el) => textMatches(el, rule));
    if (!matched.length) return out;

    const hideSelector = (rule.hideSelector || "").trim();
    if (!hideSelector) {
      matched.forEach((el) => out.add(el));
    } else if (rule.scope === "page") {
      queryAll(document, hideSelector).forEach((el) => out.add(el));
    } else {
      for (const el of matched) {
        let target = null;
        try {
          target = el.closest(hideSelector);
        } catch {
          return out;
        }
        if (target) out.add(target);
      }
    }
    return out;
  }

  function apply() {
    pending = false;
    const hide = new Set();
    for (const rule of rules) {
      for (const el of targetsFor(rule)) hide.add(el);
    }
    for (const el of document.querySelectorAll(`[${ATTR}]`)) {
      if (!hide.has(el)) el.removeAttribute(ATTR);
    }
    for (const el of hide) {
      if (!el.hasAttribute(ATTR)) el.setAttribute(ATTR, "");
    }
  }

  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(apply, 150);
  }

  async function load() {
    const { rules: all = [] } = await browser.storage.local.get("rules");
    rules = all.filter((r) => r.host === host && r.enabled !== false && r.matchSelector);
    apply();
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.rules) load();
  });

  new MutationObserver(() => {
    if (rules.length) schedule();
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  load();
})();
