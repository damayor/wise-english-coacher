// Assert that what buildReply() produces is *valid* Telegram MarkdownV2.
//
//   node scripts/validate-md.js            # check every fixture
//   node scripts/validate-md.js <fixture>  # check one
//
// Exits 1 if any fixture fails, so it works as a pre-commit / CI check.
//
// Why this exists: Telegram rejects malformed MarkdownV2 with a 400 whose message
// doesn't say what was wrong. Catching it here is far cheaper than in the chat.
//
// Rules enforced (from Telegram's MarkdownV2 spec):
//  - every reserved character must be backslash-escaped, unless it is one of our
//    own `*` bold delimiters;
//  - `*` delimiters must pair up, and must not nest;
//  - no `§` may survive into the output — that's our internal bold marker leaking.

import { buildReply } from "../src/reply.js";
import { loadFixture, listFixtures } from "../src/feedback.fake.js";

// Reserved in MarkdownV2. `*` is handled separately: we emit it deliberately.
const RESERVED = "_[]()~`>#+-=|{}.!";

// Walks the string, consuming escapes, and reports the first structural problem.
// `expectedMarkers` is how many `§` legitimately came from the input text — only
// a count above that means our own marker leaked.
export function validateMarkdownV2(text, expectedMarkers = 0) {
  let markersSeen = 0;
  const errors = [];
  let depth = 0; // 0 = outside bold, 1 = inside
  let boldOpenedAt = -1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (ch === "\\") {
      // An escape consumes the next character, whatever it is.
      if (i + 1 >= text.length) {
        errors.push({ index: i, char: "\\", reason: "trailing backslash" });
      }
      i++;
      continue;
    }

    if (ch === "*") {
      if (depth === 0) {
        depth = 1;
        boldOpenedAt = i;
      } else {
        depth = 0;
        boldOpenedAt = -1;
      }
      continue;
    }

    if (ch === "§") {
      // A § the user actually wrote is fine; one we introduced is a leaked marker.
      markersSeen++;
      if (markersSeen > expectedMarkers) {
        errors.push({
          index: i,
          char: "§",
          reason: "internal bold marker leaked into the output",
        });
      }
      continue;
    }

    if (RESERVED.includes(ch)) {
      errors.push({
        index: i,
        char: ch,
        reason: `unescaped reserved character — Telegram will 400`,
      });
    }
  }

  if (depth !== 0) {
    errors.push({
      index: boldOpenedAt,
      char: "*",
      reason: "unclosed bold delimiter (odd number of *)",
    });
  }

  return errors;
}

// Nested bold — `*a *b**` — parses as balanced above but is invalid for Telegram.
// Detect it by checking for an empty or immediately-reopened bold run.
export function findNestedBold(text) {
  const stripped = text.replace(/\\./g, "");
  const errors = [];
  if (/\*\*/.test(stripped)) {
    errors.push({
      index: stripped.indexOf("**"),
      char: "**",
      reason: "adjacent/nested bold delimiters (`**`) — invalid MarkdownV2",
    });
  }
  return errors;
}

function context(text, index, width = 30) {
  if (index < 0) return "";
  const start = Math.max(0, index - width);
  const end = Math.min(text.length, index + width);
  return `…${text.slice(start, end).replace(/\n/g, "⏎")}…`;
}

// Count the § characters already present in a fixture's own text, so prose that
// happens to mention §§ isn't mistaken for a leaked marker.
function countInputMarkers(feedback) {
  const fields = [
    feedback.correctedText,
    ...(feedback.mistakes || []).flatMap((m) => [
      m.original,
      m.corrected,
      m.explanation,
    ]),
  ];
  return fields.join("").split("§").length - 1;
}

// Check one feedback object end to end. Exported so the REPL and the tests can
// reuse it without running the CLI below.
export function checkFeedback(feedback) {
  const output = buildReply(feedback);
  // § carries no special meaning since bolding moved to index ranges — it is
  // ordinary text now, so the input count is only used to keep the leaked-marker
  // check in validateMarkdownV2 honest.
  return [
    ...validateMarkdownV2(output, countInputMarkers(feedback)),
    ...findNestedBold(output),
  ];
}

async function main() {
  const requested = process.argv[2];
  const names = requested
    ? [requested.replace(/\.json$/, "")]
    : (await listFixtures()).map((f) => f.replace(/\.json$/, ""));

  let failed = 0;

  for (const name of names) {
    const feedback = await loadFixture(name);
    const output = buildReply(feedback);
    const errors = checkFeedback(feedback);

    if (errors.length === 0) {
      console.log(`PASS  ${name}`);
      continue;
    }

    failed++;
    console.log(
      `FAIL  ${name}  (${errors.length} problem${errors.length > 1 ? "s" : ""})`
    );
    // Several problems usually share one root cause; the first few are enough.
    errors.slice(0, 3).forEach((e) => {
      console.log(`        ${JSON.stringify(e.char)} at ${e.index}: ${e.reason}`);
      console.log(`        ${context(output, e.index)}`);
    });
    if (errors.length > 3) {
      console.log(`        … and ${errors.length - 3} more`);
    }
  }

  console.log(
    `\n${names.length - failed}/${names.length} fixtures produce valid MarkdownV2.`
  );
  process.exit(failed > 0 ? 1 : 0);
}

// Only run the CLI when executed directly — importing this module must not
// validate anything or call process.exit().
if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
