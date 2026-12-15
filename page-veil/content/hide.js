// Hides elements on this page according to the saved rules for its hostname.
// Registered by background.js only on hosts the user granted access to.
// The value of the last expression is returned to scripting.executeScript:
// "loaded" on first run, "reloaded" if it was already running here (it then re-applies).
(() => {
  if (window.__pageVeil) {
    window.__pageVeil.load();
    return "reloaded";
  }

  const ATTR = "data-page-veil-hidden";
  const host = location.hostname;
  let rules = [];
  let timer = null;
  let staleWhileHidden = false;
  let observing = false;

  // "longer" / "shorter" rules compare the first duration in the element's text (see
  // duration.js) with the rule's threshold; an element without a duration never matches.
  function textMatches(el, rule) {
    if (rule.mode === "longer" || rule.mode === "shorter") {
      const seconds = pageVeilDuration.parse(el.textContent);
      if (seconds === null || rule.threshold === null) return false;
      return rule.mode === "longer" ? seconds > rule.threshold : seconds < rule.threshold;
    }
    const query = (rule.text || "").trim().toLowerCase();
    if (!query) return true;
    const text = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    return rule.mode === "equals" ? text === query : text.includes(query);
  }

  function queryAll(selector) {
    try {
      return document.querySelectorAll(selector);
    } catch {
      return [];
    }
  }

  function targetsFor(rule, out) {
    const matched = [...queryAll(rule.matchSelector)].filter((el) => textMatches(el, rule));
    if (!matched.length) return;

    const hideSelector = (rule.hideSelector || "").trim();
    if (!hideSelector) {
      matched.forEach((el) => out.add(el));
    } else if (rule.scope === "page") {
      queryAll(hideSelector).forEach((el) => out.add(el));
    } else {
      for (const el of matched) {
        let target;
        try {
          target = el.closest(hideSelector);
        } catch {
          return;
        }
        if (target) out.add(target);
      }
    }
  }

  function apply() {
    const hide = new Set();
    for (const rule of rules) targetsFor(rule, hide);
    for (const el of document.querySelectorAll(`[${ATTR}]`)) {
      if (!hide.has(el)) el.removeAttribute(ATTR);
    }
    for (const el of hide) {
      if (!el.hasAttribute(ATTR)) el.setAttribute(ATTR, "");
    }
  }

  // At most one pass per 150 ms however busy the page is; none while the tab is in the background.
  function schedule() {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      if (document.hidden) staleWhileHidden = true;
      else apply();
    }, 150);
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && staleWhileHidden) {
      staleWhileHidden = false;
      apply();
    }
  });

  const observer = new MutationObserver(schedule);
  function setObserving(on) {
    if (on && !observing) observer.observe(document, { childList: true, subtree: true, characterData: true });
    if (!on && observing) observer.disconnect();
    observing = on;
  }

  async function load() {
    const { rules: all = [], disabledHosts = [] } = await browser.storage.local.get(["rules", "disabledHosts"]);
    rules = disabledHosts.includes(host)
      ? []
      : all
          .filter((r) => r.host === host && r.enabled !== false && r.matchSelector)
          .map((r) => ({ ...r, threshold: pageVeilDuration.parseThreshold(r.text) }));
    setObserving(rules.length > 0);
    apply();
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.rules || changes.disabledHosts)) load();
  });

  browser.runtime.onMessage.addListener((message) => {
    if (message?.type === "page-veil-status") {
      return Promise.resolve({ hidden: document.querySelectorAll(`[${ATTR}]`).length });
    }
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => load());

  window.__pageVeil = { load };
  load();
  return "loaded";
})();
