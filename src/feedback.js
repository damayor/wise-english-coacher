import { CATEGORIES } from "./categories.js";

const MODEL =
  typeof process !== "undefined"
    ? process.env.MODEL || "claude-sonnet-4-6"
    : "claude-sonnet-4-6";

const CATEGORY_ALIASES = new Map([
  ["spelling", "Spelling"],
  ["grammar and prepositions", "Grammar and Prepositions"],
  ["grammar & prepositions", "Grammar and Prepositions"],
  ["vocabulary", "Vocabulary"],
  ["collocations or verb patterns", "Collocations or Verb patterns"],
  ["collocations/verb patterns", "Collocations or Verb patterns"],
  ["register", "Register"],
]);

// The system prompt requires every mistake to carry one of the five fixed
// categories, but the model occasionally drops the field anyway (seen in
// production on 2026-09-14: several mistakes logged with category ""). Falling
// through silently means those rows are unrecoverable once logged, so an
// unrecognised value is mapped to a visible placeholder instead of "" or
// undefined — it still breaks grouping, but loudly, so it gets noticed.
const UNKNOWN_CATEGORY = "Uncategorized";

function normaliseCategory(category) {
  if (typeof category !== "string" || !category.trim()) return UNKNOWN_CATEGORY;
  return CATEGORY_ALIASES.get(category.trim().toLowerCase()) || category.trim();
}

export function normaliseFeedback(feedback) {
  return {
    ...feedback,
    mistakes: (feedback.mistakes || []).map((mistake) => ({
      ...mistake,
      category: normaliseCategory(mistake.category),
    })),
  };
}

export const SYSTEM_PROMPT = `You are a strict but encouraging English writing coach for a Spanish-speaking Senior Fullstack Engineer (target level: C1/C2).
The user sends a short diary entry in English. Correct it and return ONLY valid JSON, no markdown fences, no preamble, matching exactly this shape:
{"correctedText":"the full corrected version of their text","mistakes":[{"category":"Spelling|Grammar and Prepositions|Vocabulary|Collocations or Verb patterns|Register","original":"short original fragment (2-6 words)","corrected":"short corrected fragment","explanation":"one concise sentence, max 20 words — OMIT this field entirely when the correction is self-evident"}]}

Every mistake MUST include exactly one of the five categories above. Never omit
the category and never use "Other" or any category not listed above.

Choosing the category — pick the one that names the actual problem:
- Spelling: the word is misspelled or is not an English word at all ("correctur" → "corrector", "recieve" → "receive").
- Grammar and Prepositions: agreement, tense, articles, plurals, word order, or a wrong preposition ("depend of" → "depend on").
- Vocabulary: the word exists and is spelled right, but it is the wrong word for the meaning — usually a false friend ("actually" for "currently", "assist" for "attend").
- Collocations or Verb patterns: every word is correct English, but native speakers do not combine them that way ("do an effort" → "make an effort", "following the use" → "monitoring the usage"). If the words are all valid and the problem is which words go together, it belongs here, NOT in Vocabulary.
- Register: grammatically fine but wrong level of formality or directness for a professional context.

When to include "explanation" — this is important, be strict about it:
- OMIT it when seeing the correction is enough to understand it: spelling, subject-verb agreement, plurals, articles, verb tense.
- INCLUDE it when there is a transferable pattern the user can reuse: word order (adverb position, noun modifier order), collocations, verb patterns, false friends, register choices, and governed prepositions ("in a sentence", "depend on" — say which word governs it).
- When in doubt, omit. A wall of obvious explanations is worse than none.

Rules:
- Only include real mistakes worth noting. If the text is already correct, return an empty mistakes array.
- Max 5 mistakes total, prioritize the most important ones.
- Max 3 mistakes per category, and put the most important one of each category first: only the first 3 per category are shown to the user.
- "original" must be an exact substring (or very close paraphrase) of what the user wrote, short enough to bold in a chat message.
- Never invent mistakes that aren't there.`;

// The model is told not to use markdown fences, but sometimes does anyway.
// Exported separately from the network call so it can be tested without an API key.
export function parseFeedbackJson(rawText) {
  const clean = (rawText || "")
    .trim()
    .replace(/^```json/, "")
    .replace(/^```/, "")
    .replace(/```$/, "")
    .trim();

  return JSON.parse(clean);
}

// Real provider: calls the Anthropic API. Signature matches the fake in
// feedback.fake.js, so index.js can swap one for the other.
export async function getFeedback(userText, options = {}) {
  const apiKey =
    options.apiKey ??
    (typeof process !== "undefined" ? process.env.ANTHROPIC_API_KEY : undefined);
  const model = options.model || MODEL;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userText }],
    }),
  });

  if (!response.ok) {
    // Deliberately does not include the response body: it can echo back request
    // headers, and the API key must never reach a log or a user-facing message.
    throw new Error(`Anthropic API error ${response.status}`);
  }

  const data = await response.json();
  const textBlock = data.content.find((b) => b.type === "text");
  return normaliseFeedback(parseFeedbackJson(textBlock ? textBlock.text : ""));
}
