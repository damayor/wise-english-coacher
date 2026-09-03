// Telegram MarkdownV2 helpers.
//
// MarkdownV2 returns a 400 on any unescaped reserved character, so every piece of
// dynamic text must pass through escapeMdV2() before being sent. Because escaping
// would also neutralise the `*` we use for bolding, the fragments to bold are
// collected as index ranges first; buildBoldedText() then walks the string once,
// escaping as it goes and emitting `*` only at range boundaries.
//
// An earlier version wrapped fragments in a §§...§§ marker and split on it. That
// broke in two ways — overlapping fragments produced nested bold (`*a *b**`), and
// a § in the user's own text shifted the split parity — so ranges replaced it.

// Escape Telegram MarkdownV2 reserved characters, except the ones we
// deliberately use for bolding (*), which we add after escaping.
export function escapeMdV2(text) {
  return text.replace(/([_*\[\]()~`>#+\-=|{}.!\\])/g, "\\$1");
}

// Locate `fragment` in `text` and return its [start, end) range, or null if it
// isn't there (the model sometimes returns a fragment it paraphrased away).
export function findFragmentRange(text, fragment) {
  if (!fragment) return null;
  const start = text.indexOf(fragment);
  if (start === -1) return null;
  return { start, end: start + fragment.length };
}

// Merge overlapping or touching ranges so no fragment is ever bolded twice.
// Bolding "make an effort" and then "effort" must yield one bold run, not nested
// delimiters — nested bold is invalid MarkdownV2 and Telegram rejects it with a 400.
export function mergeRanges(ranges) {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const merged = [];

  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }

  return merged;
}

// Build the final MarkdownV2 string: everything escaped, with the given ranges
// wrapped in `*`. Ranges are merged first, so the output can never nest bold.
export function buildBoldedText(text, ranges) {
  const merged = mergeRanges(ranges);
  let out = "";
  let cursor = 0;

  for (const { start, end } of merged) {
    out += escapeMdV2(text.slice(cursor, start));
    out += `*${escapeMdV2(text.slice(start, end))}*`;
    cursor = end;
  }

  return out + escapeMdV2(text.slice(cursor));
}

// Convenience wrapper: bold every fragment that actually occurs in `text`.
export function boldFragments(text, fragments) {
  const ranges = fragments
    .map((f) => findFragmentRange(text, f))
    .filter((r) => r !== null);
  return buildBoldedText(text, ranges);
}
