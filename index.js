import "dotenv/config";
import TelegramBot from "node-telegram-bot-api";

import { appendToLog } from "./src/log.js";
import { handleTelegramMessage } from "./src/handle-message.js";

const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

// MOCK_API=true swaps the Anthropic call for canned fixtures: the real Telegram
// bot, zero API cost. Useful for checking formatting end to end.
const MOCK_API = process.env.MOCK_API === "true";

const { getFeedback } = MOCK_API
  ? await import("./src/feedback.fake.js")
  : await import("./src/feedback.js");

if (!TELEGRAM_TOKEN) {
  console.error("Missing TELEGRAM_BOT_TOKEN in .env");
  process.exit(1);
}
if (!ANTHROPIC_API_KEY && !MOCK_API) {
  console.error("Missing ANTHROPIC_API_KEY in .env (or set MOCK_API=true)");
  process.exit(1);
}

// Local dev: long polling. No public URL / webhook needed.
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// Timestamps make an unattended all-day run readable after the fact.
const stamp = () => new Date().toTimeString().slice(0, 8);
const logger = {
  info: (...args) => console.log(`${stamp()} ${args[0]}`, ...args.slice(1)),
  error: (...args) => console.error(`${stamp()} ${args[0]}`, ...args.slice(1)),
};

bot.on("message", (msg) =>
  handleTelegramMessage(msg, {
    sendMessage: (chatId, text, options) => bot.sendMessage(chatId, text, options),
    sendChatAction: (chatId, action) => bot.sendChatAction(chatId, action),
    getFeedback,
    saveMistakes: (mistakes) => appendToLog(mistakes),
    logger,
  })
);

// Polling errors don't crash the process but do stop updates arriving, so make
// them visible: a silent bot for hours is worse than a noisy log.
bot.on("polling_error", (err) => {
  console.error(`${stamp()} polling error:`, err.message);
});

// A rejection nobody handled would otherwise kill the process silently.
process.on("unhandledRejection", (reason) => {
  console.error(`${stamp()} unhandled rejection:`, reason);
});

console.log(
  `${stamp()} bot running (long polling${MOCK_API ? ", MOCK_API — no real API calls" : ""}). Send it a message on Telegram.`
);
