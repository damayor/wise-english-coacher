// Daily German reminder: picks the mistakes that most signal a sub-B2 level and
// sends them as a short Telegram message. Mirrors src/quiz.js — raw fetch, no
// SDK, JSON-only system prompt — but reads the German D1 (`mistakes_de`), not
// the English one, and never writes.

const MODEL =
  typeof process !== "undefined"
    ? process.env.MODEL || "claude-sonnet-4-6"
    : "claude-sonnet-4-6";

const DEFAULT_REMINDER_COUNT = 5;
const MIN_REMINDERS = 1;
const MAX_REMINDERS = 8;

// How many rows are handed to the model. The whole history is the selection
// pool, but a diary habit grows it without bound, so cap what one call carries.
const CANDIDATE_LIMIT = 200;

export function clampReminderCount(count) {
  const n = Number(count);
  if (!Number.isFinite(n)) return DEFAULT_REMINDER_COUNT;
  return Math.min(MAX_REMINDERS, Math.max(MIN_REMINDERS, Math.round(n)));
}

function buildSystemPrompt(reminderCount) {
  return `Du bewertest die Fehler eines spanischsprachigen Deutschlerners (David) nach ihrer Schwere.

You receive a JSON array of his past German mistakes: {category, original (wrong fragment), corrected (right fragment), explanation, created_at}.

Select the ${reminderCount} mistakes that would MOST mark him as B1 or below to a native ear, and drop the rest.

Rank by how much an error betrays a low level, not by how often it appears:
- HIGHEST: errors a B2+ speaker essentially never makes — wrong case after a fixed preposition, verb not in second position in a main clause, verb not final in a subordinate clause, wrong auxiliary (haben/sein), plural/gender agreement breaking a whole phrase, missing or wrong reflexive.
- MEDIUM: wrong gender on a common noun, wrong verb valency, Spanish-calqued collocations.
- LOWEST (usually exclude): pure spelling slips, capitalisation, comma placement, and nuances that only separate C1 from C2. A typo does not make anyone sound B1.
Prefer a recurring error over a one-off when severity ties, and cover different problems rather than five variations of one.

Return ONLY valid JSON, no markdown fences, no preamble, matching exactly this shape:
{"reminders":[{"category":"the category exactly as given in the input","wrong":"the wrong fragment","right":"the corrected fragment","why":"one short sentence in SPANISH saying which rule was broken and why it sounds B1","rule":"the rule as a compact German tag, e.g. 'warten AUF + Akkusativ' or 'Nebensatz: Verb am Ende'"}]}

Rules:
- Never invent a mistake that is not in the input.
- "why" is always in Spanish, max ~20 words, concrete — name the rule, do not moralise.
- "rule" is always German, a tag not a sentence, max ~6 words.
- Return at most ${reminderCount} reminders, fewer if the input genuinely has fewer severe ones.`;
}

// The model sees the mistake data only; created_at is kept so it can prefer
// recurring problems, but it is never asked to reason about the schedule.
export async function selectSevereMistakes(mistakes, options = {}) {
  const apiKey =
    options.apiKey ??
    (typeof process !== "undefined" ? process.env.ANTHROPIC_API_KEY : undefined);
  const model = options.model || MODEL;
  const reminderCount = clampReminderCount(
    options.reminderCount ?? DEFAULT_REMINDER_COUNT
  );

  if (!mistakes?.length) return [];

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
      system: buildSystemPrompt(reminderCount),
      messages: [{ role: "user", content: JSON.stringify(mistakes) }],
    }),
  });

  if (!response.ok) {
    // Same as src/feedback.js: the status only, never the body — it can echo
    // the request and the key must not reach a log.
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

  const parsed = JSON.parse(clean);
  return (parsed.reminders || []).slice(0, reminderCount);
}

// Plain text, no MarkdownV2: this message is built from model output and past
// diary text, so escaping every reserved character would be one more way to
// earn an opaque Telegram 400 for no gain. See CLAUDE.md § Formatting.
export function formatReminder(reminders) {
  const lines = ["🇩🇪 Fehler des Tages — tus 5 más graves", ""];

  reminders.forEach((reminder, index) => {
    lines.push(`${index + 1}. ❌ ${reminder.wrong} → ✅ ${reminder.right}`);
    if (reminder.rule) lines.push(`   [${reminder.rule}]`);
    if (reminder.why) lines.push(`   ${reminder.why}`);
    lines.push("");
  });

  lines.push("Kein Test — nur zum Wiederlesen.");
  return lines.join("\n");
}

export function createGermanMistakeReader(db) {
  return {
    // The whole history is the pool (spaced repetition: an old severe error
    // still deserves a reminder), newest first so the cap keeps recent ones.
    async getAllMistakes({ chatId = "david", limit = CANDIDATE_LIMIT } = {}) {
      const result = await db
        .prepare(
          `SELECT category, original, corrected, explanation, created_at
           FROM mistakes_de WHERE chat_id = ?
           ORDER BY created_at DESC LIMIT ?`
        )
        .bind(String(chatId), limit)
        .all();
      return result.results ?? [];
    },
  };
}
