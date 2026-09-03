import "dotenv/config";
import TelegramBot from "node-telegram-bot-api";

import { buildReply } from "./src/reply.js";
import { appendToLog } from "./src/log.js";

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

bot.on("message", async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text;

  if (!text || text.startsWith("/")) {
    if (text === "/start") {
      bot.sendMessage(
        chatId,
        "Hi! Send me a short paragraph in English (your daily diary entry) and I'll correct it, category by category."
      );
    }
    return;
  }

  try {
    await bot.sendChatAction(chatId, "typing");
    const feedback = await getFeedback(text);

    await bot.sendMessage(chatId, buildReply(feedback), {
      parse_mode: "MarkdownV2",
    });

    if (feedback.mistakes && feedback.mistakes.length > 0) {
      await appendToLog(feedback.mistakes);
    }
    console.log(
      `${stamp()} replied to ${chatId} — ${feedback.mistakes?.length ?? 0} mistake(s)`
    );
  } catch (err) {
    // Log the message only — an error body from the API can echo request headers.
    console.error(`${stamp()} failed to handle message:`, err.message);
    await bot.sendMessage(
      chatId,
      "⚠️ Something went wrong getting your feedback. Try again in a moment."
    );
  }
});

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
