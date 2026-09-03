import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

// Fake feedback provider: same signature and return shape as getFeedback() in
// feedback.js, but with zero network calls. Used by MOCK_API=true and by the
// local scripts, so reply formatting can be exercised without spending API calls.
//
// It does NOT actually correct English — that would need a model. It returns
// canned feedback, which is enough to test formatting, escaping and grouping.

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(here, "..", "fixtures");

export async function loadFixture(name) {
  const file = name.endsWith(".json") ? name : `${name}.json`;
  const raw = await fs.readFile(path.join(FIXTURES_DIR, file), "utf-8");
  return JSON.parse(raw);
}

export async function listFixtures() {
  const files = await fs.readdir(FIXTURES_DIR);
  return files.filter((f) => f.endsWith(".json")).sort();
}

// Picks a fixture based on the user's text, so the fake still feels responsive:
// a keyword in the message selects a specific case, anything else rotates through
// the interesting ones by text length (deterministic — same input, same output).
const KEYWORD_FIXTURES = [
  [/\bperfect\b|\bcorrect\b/i, "no-mistakes"],
  [/\bmarkdown\b|\bescap/i, "markdown-hostile"],
  [/\bmany\b|\bmax\b/i, "max-mistakes"],
  [/\boverlap/i, "overlapping-fragments"],
  [/\bunknown\b/i, "unknown-category"],
];

// Categories cycled through when inventing mistakes from arbitrary text.
const ROTATING_CATEGORIES = [
  "Vocabulary",
  "Grammar and Prepositions",
  "Collocations or Verb patterns",
];

// For free-form text we can't reuse a fixture's mistakes: their `corrected`
// fragments wouldn't appear in the user's own sentence, so nothing would be
// bolded and the preview line would be untested. Instead, pick real words out
// of the text and mark them — the fragments are guaranteed to be present.
function inventMistakes(text) {
  const words = text.split(/\s+/).filter((w) => w.replace(/\W/g, "").length > 3);
  if (words.length === 0) return [];

  const picks = [];
  const step = Math.max(1, Math.floor(words.length / 3));
  for (let i = 0; i < words.length && picks.length < 3; i += step) {
    picks.push(words[i]);
  }

  return picks.map((word, i) => ({
    category: ROTATING_CATEGORIES[i % ROTATING_CATEGORIES.length],
    original: word,
    corrected: word,
    explanation: `Fake finding #${i + 1} — canned text, no model was called.`,
  }));
}

export async function getFeedback(userText) {
  const text = (userText || "").trim();

  for (const [pattern, fixture] of KEYWORD_FIXTURES) {
    if (pattern.test(text)) return loadFixture(fixture);
  }

  if (!text) return loadFixture("no-mistakes");

  // Echo the user's own text back as "corrected" so the reply is recognisable.
  return { correctedText: text, mistakes: inventMistakes(text) };
}
