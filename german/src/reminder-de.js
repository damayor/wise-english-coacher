// Daily German reminder: picks the mistakes that most signal a sub-B2 level and
// sends them as a short Telegram message. Mirrors src/quiz.js — raw fetch, no
// SDK, JSON-only system prompt — but reads the German D1 (`mistakes_de`).
//
// It works as a carousel: `reminders_sent` records every mistake delivered, and
// each run only considers what has not been sent in the current cycle. Nothing
// repeats until everything else has been shown once. When the pool empties the
// cycle increments and all mistakes become eligible again, severest first — so
// a bad error does come back, but never before the rest have had their turn.

const MODEL =
  typeof process !== "undefined"
    ? process.env.MODEL || "claude-sonnet-4-6"
    : "claude-sonnet-4-6";

const DEFAULT_REMINDER_COUNT = 5;
const MIN_REMINDERS = 1;
const MAX_REMINDERS = 12;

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

You receive a JSON array of his past German mistakes: {id, category, original (wrong fragment), corrected (right fragment), explanation, context (the sentence it came from, may be null), created_at}.

Select the ${reminderCount} mistakes that would MOST mark him as B1 or below to a native ear, and drop the rest.

Rank by how much an error betrays a low level, not by how often it appears:
- HIGHEST: errors a B2+ speaker essentially never makes — wrong case after a fixed preposition, verb not in second position in a main clause, verb not final in a subordinate clause, wrong auxiliary (haben/sein), plural/gender agreement breaking a whole phrase, missing or wrong reflexive.
- MEDIUM: wrong gender on a common noun, wrong verb valency, Spanish-calqued collocations.
- LOWEST (usually exclude): pure spelling slips, capitalisation, comma placement, and nuances that only separate C1 from C2. A typo does not make anyone sound B1.
Prefer a recurring error over a one-off when severity ties, and cover different problems rather than five variations of one.

Return ONLY valid JSON, no markdown fences, no preamble, matching exactly this shape:
{"reminders":[{"id":the id of the input row, copied exactly as a number,"category":"the category exactly as given in the input","wrong":"the wrong fragment","right":"the corrected fragment","rule":"the rule as a compact German tag, e.g. 'warten AUF + Akkusativ' or 'Nebensatz: Verb am Ende'"}]}

Rules:
- Never invent a mistake that is not in the input.
- "id" must be copied verbatim from the input row you picked. It is how the sent mistake is recorded, so a wrong or missing id breaks the review cycle.
- Never return the same input id twice in one response.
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

  // Only keep reminders whose id maps back to a row that was actually offered.
  // A hallucinated or duplicated id would otherwise be written to
  // reminders_sent, silently retiring a mistake David never saw — or, worse,
  // violating the foreign key and failing the whole send.
  const offered = new Map(mistakes.map((m) => [Number(m.id), m]));
  const seen = new Set();
  const valid = [];

  for (const reminder of parsed.reminders || []) {
    const id = Number(reminder.id);
    if (!offered.has(id) || seen.has(id)) continue;
    seen.add(id);
    // category and context come from the offered row, not the model's reply:
    // the sentence is shown verbatim, so it must not be something paraphrased.
    const row = offered.get(id);
    valid.push({
      ...reminder,
      id,
      category: row.category,
      context: row.context || null,
    });
    if (valid.length === reminderCount) break;
  }

  return valid;
}

// Categories where the bare fragment is hard to learn from without the sentence
// around it. Grammar and spelling errors read fine on their own.
const CONTEXT_CATEGORIES = new Set([
  "Vokabeln",
  "Kollokationen & Satzbau",
  "Präpositionen und Verbvalenz",
]);

// Plain text, no MarkdownV2: this message is built from model output and past
// diary text, so escaping every reserved character would be one more way to
// earn an opaque Telegram 400 for no gain. See CLAUDE.md § Formatting.
export function formatReminder(reminders, { cycle = 1 } = {}) {
  // From the second cycle on, these are repeats by design — say so, so a
  // familiar mistake reads as deliberate revision rather than a stuck job.
  const heading =
    cycle > 1
      ? `🇩🇪 Fehler des Tages — repaso, vuelta ${cycle}`
      : "🇩🇪 Fehler des Tages — tus más graves";
  const lines = [heading, ""];

  reminders.forEach((reminder, index) => {
    lines.push(`${index + 1}. ❌ ${reminder.wrong} → ✅ ${reminder.right}`);
    if (reminder.rule) lines.push(`   [${reminder.rule}]`);
    if (reminder.context && CONTEXT_CATEGORIES.has(reminder.category)) {
      lines.push(`   📝 ${reminder.context}`);
    }
    lines.push("");
  });

  lines.push("Kein Test — nur zum Wiederlesen.");
  return lines.join("\n");
}

export function createGermanMistakeReader(db) {
  async function currentCycle(chatId) {
    const row = await db
      .prepare(
        `SELECT MAX(cycle) AS cycle FROM reminders_sent WHERE chat_id = ?`
      )
      .bind(String(chatId))
      .first();
    return row?.cycle || 1;
  }

  return {
    // The candidates for one run: everything not yet sent in this cycle. When
    // that comes back empty the cycle is complete, so the caller is told to
    // start the next one rather than being handed nothing.
    async getCandidates({ chatId = "david", limit = CANDIDATE_LIMIT } = {}) {
      const cycle = await currentCycle(chatId);

      const unsent = await db
        .prepare(
          `SELECT m.id, m.category, m.original, m.corrected, m.explanation, m.context, m.created_at
             FROM mistakes_de m
            WHERE m.chat_id = ?
              AND m.id NOT IN (
                SELECT mistake_id FROM reminders_sent
                 WHERE chat_id = ? AND cycle = ?
              )
            ORDER BY m.created_at DESC LIMIT ?`
        )
        .bind(String(chatId), String(chatId), cycle, limit)
        .all();

      if ((unsent.results ?? []).length > 0) {
        return { mistakes: unsent.results, cycle, cycleComplete: false };
      }

      // Every mistake has been shown once: open a new cycle over the full set.
      const all = await db
        .prepare(
          `SELECT id, category, original, corrected, explanation, context, created_at
             FROM mistakes_de WHERE chat_id = ?
            ORDER BY created_at DESC LIMIT ?`
        )
        .bind(String(chatId), limit)
        .all();

      return {
        mistakes: all.results ?? [],
        cycle: cycle + 1,
        cycleComplete: true,
      };
    },

    // Called only after Telegram accepted the message, so a failed send leaves
    // the mistakes eligible for tomorrow instead of burning them.
    async markSent(reminders, { chatId = "david", cycle, at = Date.now() }) {
      if (!reminders?.length) return;
      const sentAt = new Date(at).toISOString();
      const statements = reminders.map((reminder) =>
        db
          .prepare(
            `INSERT INTO reminders_sent (mistake_id, chat_id, cycle, sent_at)
             VALUES (?, ?, ?, ?)`
          )
          .bind(Number(reminder.id), String(chatId), cycle, sentAt)
      );
      await db.batch(statements);
    },

    // Stashes the afternoon's half of a split selection so the 18:00 run can
    // send it without a second model call. Replaces any leftover pending
    // batch for this chat — there should never be more than one in flight.
    async savePending(reminders, { chatId = "david", cycle }) {
      if (!reminders?.length) return;
      await db
        .prepare(
          `INSERT INTO reminder_pending (chat_id, cycle, reminders, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT (chat_id) DO UPDATE SET
             cycle = excluded.cycle,
             reminders = excluded.reminders,
             created_at = excluded.created_at`
        )
        .bind(String(chatId), cycle, JSON.stringify(reminders), new Date().toISOString())
        .run();
    },

    // Reads back and clears the stashed afternoon batch. Deleting on read
    // means a retry of the 18:00 run finds nothing rather than resending.
    async takePending({ chatId = "david" } = {}) {
      const row = await db
        .prepare(`SELECT cycle, reminders FROM reminder_pending WHERE chat_id = ?`)
        .bind(String(chatId))
        .first();
      if (!row) return null;

      await db.prepare(`DELETE FROM reminder_pending WHERE chat_id = ?`).bind(String(chatId)).run();
      return { cycle: row.cycle, reminders: JSON.parse(row.reminders) };
    },
  };
}
