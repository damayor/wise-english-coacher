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
// scripts/quiz.js does for the English quiz. Read-only: never writes to
// mistakes_de — that is the /deu skill's job.

const CANDIDATE_LIMIT = 200;

function fetchMistakes(chatId) {
  const sql = `SELECT category, original, corrected, explanation, created_at
               FROM mistakes_de WHERE chat_id = '${chatId}'
               ORDER BY created_at DESC LIMIT ${CANDIDATE_LIMIT}`
    .replace(/\s+/g, " ")
    .trim();

  const output = execFileSync(
    "npx",
    [
      "wrangler", "d1", "execute", "de-berichtigung-db",
      "--remote", "--json", "--command", sql,
    ],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }
  );

  const start = output.indexOf("[");
  if (start === -1) throw new Error("No JSON found in the wrangler output");
  return JSON.parse(output.slice(start))[0]?.results ?? [];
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

const mistakes = fetchMistakes(chatId);
if (!mistakes.length) {
  console.log(`\nNo German mistakes recorded for "${chatId}" — nothing to remind.\n`);
  process.exit(0);
}

// --dry-run makes no Anthropic call: it dumps the candidate rows so a chat
// model can do the ranking by reading the output, at zero API cost.
if (dryRun) {
  console.log(`=== CANDIDATES (${reminderCount} reminders requested) ===\n`);
  console.log(JSON.stringify(mistakes, null, 2));
  process.exit(0);
}

console.log(
  `\nRanking ${mistakes.length} mistakes, picking the ${reminderCount} most severe...\n`
);
const reminders = await selectSevereMistakes(mistakes, { reminderCount });
if (!reminders.length) {
  console.log("No reminders selected.\n");
  process.exit(0);
}

const message = formatReminder(reminders);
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
  console.log("Sent to Telegram.\n");
}
