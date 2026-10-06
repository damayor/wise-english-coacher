import "dotenv/config";
import { execFileSync } from "node:child_process";
import {
  selectSevereMistakes,
  formatReminder,
  clampReminderCount,
} from "../src/reminder-de.js";

// Note: this script lives in deu-berichter/, but dotenv/config and the shared
// Telegram client resolve against the repo root — it is run through the root
// package.json (`pnpm reminder:de`), not from inside this folder.

// Terminal preview of the daily German reminder the Worker's cron sends at
// 20:00 Europe/Berlin. Reads the real D1 through wrangler, exactly like
// scripts/quiz.js does for the English quiz. It mirrors the Worker's carousel:
// only mistakes unsent in the current cycle are candidates. It never writes to
// mistakes_de — that is the /deu skill's job — and only writes to
// reminders_sent when --send actually delivered a message.

const CANDIDATE_LIMIT = 200;

function d1(sql) {
  const output = execFileSync(
    "npx",
    [
      "wrangler", "d1", "execute", "de-berichtigung-db",
      "--remote", "--json", "--command", sql.replace(/\s+/g, " ").trim(),
    ],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }
  );

  const start = output.indexOf("[");
  if (start === -1) throw new Error("No JSON found in the wrangler output");
  return JSON.parse(output.slice(start))[0]?.results ?? [];
}

// Same two-step as the Worker's getCandidates: unsent rows for this cycle, and
// if there are none, the whole set under a new cycle number.
function fetchCandidates(chatId) {
  const cycleRow = d1(
    `SELECT MAX(cycle) AS cycle FROM reminders_sent WHERE chat_id = '${chatId}'`
  );
  const cycle = cycleRow[0]?.cycle || 1;

  const unsent = d1(
    `SELECT m.id, m.category, m.original, m.corrected, m.explanation, m.context, m.created_at
       FROM mistakes_de m
      WHERE m.chat_id = '${chatId}'
        AND m.id NOT IN (
          SELECT mistake_id FROM reminders_sent
           WHERE chat_id = '${chatId}' AND cycle = ${cycle}
        )
      ORDER BY m.created_at DESC LIMIT ${CANDIDATE_LIMIT}`
  );

  if (unsent.length > 0) return { mistakes: unsent, cycle, cycleComplete: false };

  const all = d1(
    `SELECT id, category, original, corrected, explanation, context, created_at
       FROM mistakes_de WHERE chat_id = '${chatId}'
      ORDER BY created_at DESC LIMIT ${CANDIDATE_LIMIT}`
  );
  return { mistakes: all, cycle: cycle + 1, cycleComplete: true };
}

function markSent(reminders, chatId, cycle) {
  const sentAt = new Date().toISOString();
  const values = reminders
    .map((r) => `(${Number(r.id)}, '${chatId}', ${cycle}, '${sentAt}')`)
    .join(", ");
  d1(
    `INSERT INTO reminders_sent (mistake_id, chat_id, cycle, sent_at) VALUES ${values}`
  );
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
// --send actually delivers to Telegram, to verify the German bot end to end
// before trusting the 20:00 cron. Without it the script only prints.
const send = args.includes("--send");
const chatId = process.env.DE_CHAT_ID || "david";
const countFlagIndex = args.indexOf("--count");
const reminderCount = clampReminderCount(
  countFlagIndex !== -1 ? args[countFlagIndex + 1] : process.env.DE_REMINDER_COUNT
);

const { mistakes, cycle, cycleComplete } = fetchCandidates(chatId);
if (!mistakes.length) {
  console.log(`\nNo German mistakes recorded for "${chatId}" — nothing to remind.\n`);
  process.exit(0);
}
if (cycleComplete) {
  console.log(`\nEvery mistake has been reviewed. Starting cycle ${cycle}.`);
}

// --dry-run makes no Anthropic call: it dumps the candidate rows so a chat
// model can do the ranking by reading the output, at zero API cost.
if (dryRun) {
  console.log(`=== CANDIDATES (${reminderCount} reminders requested) ===\n`);
  console.log(JSON.stringify(mistakes, null, 2));
  process.exit(0);
}

console.log(
  `\nCycle ${cycle}: ranking ${mistakes.length} unseen mistakes, picking the ${reminderCount} most severe...\n`
);
const reminders = await selectSevereMistakes(mistakes, { reminderCount });
if (!reminders.length) {
  console.log("No reminders selected.\n");
  process.exit(0);
}

const message = formatReminder(reminders, { cycle });
console.log("--- Telegram message ---\n");
console.log(message);
console.log();

if (send) {
  const token = process.env.TELEGRAM_BOT_TOKEN_DE;
  const telegramChatId = process.env.DE_TELEGRAM_CHAT_ID;
  if (!token || !telegramChatId) {
    console.error(
      "--send needs TELEGRAM_BOT_TOKEN_DE and DE_TELEGRAM_CHAT_ID in .env"
    );
    process.exit(1);
  }

  const { createTelegramClient } = await import("../../src/telegram.js");
  await createTelegramClient(token).sendMessage(telegramChatId, message);

  // Only after the send succeeded, so a Telegram failure leaves these mistakes
  // eligible tomorrow instead of retiring them unseen.
  markSent(reminders, chatId, cycle);
  console.log(`Sent to Telegram and recorded in cycle ${cycle}.\n`);
} else {
  console.log("(preview only — nothing recorded; use --send to deliver)\n");
}
