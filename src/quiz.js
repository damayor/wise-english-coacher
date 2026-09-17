// The Anthropic call for the quiz feature, mirroring src/feedback.js: raw
// fetch, no SDK, JSON-only system prompt. Shared by scripts/quiz.js (manual /
// terminal runs) and the Worker's scheduled() handler (cron-triggered runs).

const MODEL =
  typeof process !== "undefined"
    ? process.env.MODEL || "claude-sonnet-4-6"
    : "claude-sonnet-4-6";

const MIN_QUESTIONS = 5;
const MAX_QUESTIONS = 10;
const DEFAULT_QUESTIONS = 5;

// Clamped so a bad env value can't ask the model for more questions than fit
// in a chat-sized quiz, or fewer than makes it worth sending at all.
export function clampQuestionCount(count) {
  const n = Number(count);
  if (!Number.isFinite(n)) return DEFAULT_QUESTIONS;
  return Math.min(MAX_QUESTIONS, Math.max(MIN_QUESTIONS, Math.round(n)));
}

function buildSystemPrompt(questionCount) {
  return `You are an English quiz generator for a Spanish-speaking Senior Fullstack Engineer (C1/C2 target) reviewing their own past mistakes.
You receive a JSON array of past mistakes: {category, original (wrong fragment), corrected (right fragment), explanation}.

Generate a mini-test mixing two question types, based only on the mistakes given. Both always give 3 short
fragment options (A, B, C, 2-6 words each) where the user picks the CORRECT one — never "spot the error":
1. "multiple_choice" — a sentence with a blank at the mistake; options are candidate fragments for the blank.
2. "fix_the_sentence" — shows the full original (mistaken) sentence; options are short corrected fragments,
   not full rewritten sentences.
Phrase every prompt as "which option is correct" — it must never ask the user to find or spot the mistake,
since the options themselves are already corrections.

Return ONLY valid JSON, no markdown fences, no preamble, matching exactly this shape:
{"questions":[{"type":"multiple_choice"|"fix_the_sentence","category":"one of the 5 fixed categories","prompt":"the sentence/question shown to the user","options":{"A":"...","B":"...","C":"..."},"answer":"A"|"B"|"C","explanation":"one short sentence on why the answer is correct"}]}

Rules:
- Cover a spread of categories, never invent a mistake not in the input.
- Keep prompts short (max ~25 words) and distractors plausible, not silly.
- At most ${questionCount} questions, fewer if the input is small.`;
}

export async function generateQuiz(mistakes, options = {}) {
  const apiKey =
    options.apiKey ??
    (typeof process !== "undefined" ? process.env.ANTHROPIC_API_KEY : undefined);
  const model = options.model || MODEL;
  const questionCount = clampQuestionCount(options.questionCount ?? DEFAULT_QUESTIONS);

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 2000,
      system: buildSystemPrompt(questionCount),
      messages: [{ role: "user", content: JSON.stringify(mistakes) }],
    }),
  });

  if (!response.ok) {
    throw new Error(`Anthropic API error ${response.status}`);
  }

  const data = await response.json();
  const textBlock = data.content.find((b) => b.type === "text");
  const clean = (textBlock ? textBlock.text : "")
    .trim()
    .replace(/^```json/, "")
    .replace(/^```/, "")
    .replace(/```$/, "")
    .trim();

  return JSON.parse(clean).questions || [];
}

// The Telegram message text for one question in an in-progress quiz.
export function formatQuestion(question, index, total) {
  const lines = [`Question ${index + 1}/${total} [${question.category}]`, "", question.prompt, ""];
  for (const key of ["A", "B", "C"]) {
    lines.push(`${key}) ${question.options[key]}`);
  }
  lines.push("", "Reply with A, B or C.");
  return lines.join("\n");
}

export function formatGradeResult({ correct, question }) {
  const verdict = correct ? "✅ Correct!" : `❌ Not quite — the answer was ${question.answer}.`;
  return `${verdict} ${question.explanation}`;
}

export function formatQuizSummary({ correctCount, total }) {
  return `Quiz done: ${correctCount}/${total} correct.`;
}
