import { CATEGORIES, abbreviate, MAX_PER_CATEGORY } from "./categories.js";
import { escapeMdV2, boldFragments } from "./format.js";

// Shown when the entry comes back with no mistakes at all.
const CONGRATULATIONS = [
  "🙌 High five\\! Not a single correction — that entry is clean\\.",
  "🎉 Nailed it\\! Nothing to fix in this one\\.",
  "✋ High five\\! This reads like a native wrote it\\.",
  "⭐ Flawless — no corrections needed today\\.",
];

// Deterministic pick, so the same entry always renders the same reply (keeps the
// snapshot tests in § 1.4 stable). Varies with the text so it doesn't feel canned.
function congratulate(correctedText) {
  const index = (correctedText || "").length % CONGRATULATIONS.length;
  return CONGRATULATIONS[index];
}

// Takes a parsed feedback object ({correctedText, mistakes[]}) and returns the
// final MarkdownV2 string to send. Pure: no network, no Telegram, no filesystem —
// which is what makes the reply format testable offline.
//
// Note the display cap: at most MAX_PER_CATEGORY mistakes are listed per category.
// This trims the *message* only — callers still log every mistake, since the
// spaced-repetition tests need the full set.
export function buildReply(feedback) {
  // Defensive: the model occasionally omits a field or returns a malformed
  // mistake. A missing explanation must not cost the user their whole reply,
  // so normalise here rather than letting a TypeError reach the catch-all.
  const correctedText = feedback.correctedText || "";
  const mistakes = (feedback.mistakes || []).filter(
    (m) => m && (m.original || m.corrected)
  );

  const boldedPreview = boldFragments(
    correctedText,
    mistakes.map((m) => m.corrected).filter(Boolean)
  );

  if (mistakes.length === 0) {
    return `${congratulate(correctedText)}\n\n${boldedPreview}`;
  }

  const lines = [`📝 *Feedback on your entry*`, "", boldedPreview, ""];

  // Seed with the known categories so the reply order follows CATEGORIES;
  // anything the model invented is appended after, in first-seen order.
  const grouped = {};
  CATEGORIES.forEach((c) => (grouped[c] = []));
  mistakes.forEach((m) => {
    // A mistake with no category still deserves to be shown, under "Other".
    const category = m.category || "Other";
    if (!grouped[category]) grouped[category] = [];
    grouped[category].push(m);
  });

  Object.entries(grouped).forEach(([category, items]) => {
    if (items.length === 0) return;
    lines.push(`*${escapeMdV2(abbreviate(category))}*`);
    items.slice(0, MAX_PER_CATEGORY).forEach((m) => {
      // Every field is optional in practice — render whatever came back.
      const parts = [`  • ${escapeMdV2(m.original || m.corrected || "")}`];
      if (m.corrected && m.corrected !== m.original) {
        parts.push(`→ *${escapeMdV2(m.corrected)}*`);
      }
      if (m.explanation) {
        parts.push(`— ${escapeMdV2(m.explanation)}`);
      }
      lines.push(parts.join(" "));
    });
    const hidden = items.length - MAX_PER_CATEGORY;
    if (hidden > 0) {
      // escapeMdV2 handles the "+" and "." — hand-escaping here is how the
      // italic version of this line shipped broken.
      lines.push(`  ${escapeMdV2(`+${hidden} more in this category.`)}`);
    }
    lines.push("");
  });

  return lines.join("\n");
}
