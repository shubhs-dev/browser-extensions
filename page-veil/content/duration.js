// Reads durations such as "7:00", "1:02:03", "35min 2 seconds", "1h 5m" or "7 minutes, 2 seconds".
// Loaded before hide.js in pages, and by the popup and options page to check and show a rule.
(() => {
  if (globalThis.pageVeilDuration) return;

  const UNIT = { h: 3600, m: 60, s: 1 };
  // Longest spellings first, and \b after each, so "5 months" or "3 ms" are not durations.
  const TOKEN = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi;
  const CLOCK = /(?<![\d:.])(\d{1,3}):([0-5]\d)(?::([0-5]\d))?(?![\d:])/;
  const JOIN = /^[\s,]*(?:and\s+)?$/i; // what may stand between "35 min" and "2 s"

  // The first duration in the text, in seconds, or null. Clock form m:ss or h:mm:ss; or a
  // run of number+unit pairs. A bare number is not a duration here: page text is full of them.
  function parse(text) {
    text = String(text ?? "");
    const clock = CLOCK.exec(text);
    let units = null;
    let unitsAt = -1;
    let end = -1;
    for (const m of text.matchAll(TOKEN)) {
      if (units !== null && !JOIN.test(text.slice(end, m.index))) break;
      if (units === null) {
        units = 0;
        unitsAt = m.index;
      }
      units += parseFloat(m[1]) * UNIT[m[2][0].toLowerCase()];
      end = m.index + m[0].length;
    }
    if (clock && (units === null || clock.index < unitsAt)) {
      const [, a, b, c] = clock;
      return c === undefined ? +a * 60 + +b : +a * 3600 + +b * 60 + +c;
    }
    return units === null ? null : Math.round(units);
  }

  // A rule's threshold: anything parse() reads, or a bare number meaning minutes.
  function parseThreshold(text) {
    const trimmed = String(text ?? "").trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Math.round(parseFloat(trimmed) * 60);
    return parse(trimmed);
  }

  // 125 → "2:05", 3725 → "1:02:05"
  function format(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = String(seconds % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
  }

  globalThis.pageVeilDuration = { parse, parseThreshold, format };
})();
