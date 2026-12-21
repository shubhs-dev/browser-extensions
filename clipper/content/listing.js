// Marks each video link on a listing page (a channel, search results) with what clipvault knows
// about it: ✓ in the library, ↓ on its way in, ↺ downloaded before but no longer there, ≈ possibly in it. Runs only
// on sites with a listing-link selector (background.js registers it); asks clipvault through the
// background script, which holds the token. The marks are built with DOM calls only.

(() => {
  if (window.__videoHelperListing) return; // registered twice (a settings change mid-load)
  window.__videoHelperListing = true;

  const MARK_CLASS = "clipper-mark";
  const BATCH = 200; // clipvault's limit per request
  const DELAY = 600; // ms after the page last changed (infinite scroll adds rows in bursts)

  let selector = "";
  const asked = new WeakMap(); // link → the href it was marked for
  const answers = new Map(); // href → mark (or null), for links the page draws again
  let timer = null;
  let running = false;
  let again = false;

  // The link's own text, without our mark, in one line.
  function titleOf(link) {
    let text = "";
    for (const node of link.childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE && node.classList.contains(MARK_CLASS)) continue;
      text += node.textContent;
    }
    text = text.replace(/\s+/g, " ").trim();
    return text || link.getAttribute("title") || link.getAttribute("aria-label") || "";
  }

  function draw(link, mark) {
    let el = link.querySelector(`:scope > .${MARK_CLASS}`);
    if (!mark) {
      el?.remove();
      return;
    }
    if (!el) {
      el = document.createElement("span");
      el.className = MARK_CLASS;
      el.setAttribute("role", "img");
      link.prepend(el);
    }
    el.textContent = mark.text;
    el.dataset.kind = mark.kind;
    el.title = mark.title;
    el.setAttribute("aria-label", mark.title);
  }

  // Links not asked about yet (or that now point somewhere else: sites reuse rows).
  function unasked() {
    const found = [];
    for (const link of document.querySelectorAll(selector)) {
      if (!(link instanceof HTMLAnchorElement) || !link.href.startsWith("http")) continue;
      if (asked.get(link) === link.href) continue;
      asked.set(link, link.href);
      if (answers.has(link.href)) {
        draw(link, answers.get(link.href));
      } else {
        found.push(link);
      }
    }
    return found;
  }

  async function check() {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      const links = unasked();
      for (let i = 0; i < links.length; i += BATCH) {
        const chunk = links.slice(i, i + BATCH);
        const marks = await browser.runtime.sendMessage({
          type: "check-links",
          items: chunk.map((link) => ({ url: link.href, title: titleOf(link) })),
        });
        if (!Array.isArray(marks)) {
          // clipvault didn't answer: ask again on the next change.
          for (const link of chunk) asked.delete(link);
          continue;
        }
        chunk.forEach((link, n) => {
          answers.set(link.href, marks[n] ?? null);
          if (asked.get(link) === link.href) draw(link, marks[n] ?? null);
        });
      }
    } catch (err) {
      console.warn("Clipper: could not mark the listing", err);
    } finally {
      running = false;
      if (again) {
        again = false;
        schedule();
      }
    }
  }

  function schedule(delay = DELAY) {
    clearTimeout(timer);
    timer = setTimeout(check, delay);
  }

  // Back on the tab: what clipvault knows may have changed, so ask about every link again.
  function refresh() {
    answers.clear();
    for (const link of document.querySelectorAll(selector)) asked.delete(link);
    schedule(0);
  }

  (async () => {
    selector = await browser.runtime.sendMessage({ type: "listing-selector" });
    if (!selector) return;
    try {
      document.querySelector(selector);
    } catch {
      return; // an invalid selector: the options page refuses one, but be safe
    }
    new MutationObserver((records) => {
      // Our own marks change the page too: ignore those.
      const ours = records.every((r) => [...r.addedNodes, ...r.removedNodes].every(
        (n) => n.nodeType === Node.ELEMENT_NODE && n.classList.contains(MARK_CLASS)));
      if (!ours) schedule();
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") refresh();
    });
    schedule(0);
  })();
})();
