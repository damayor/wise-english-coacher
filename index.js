import "dotenv/config";
import TelegramBot from "node-telegram-bot-api";
import fs from "fs/promises";

const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const LOG_FILE = "./error-log.json";

if (!TELEGRAM_TOKEN || !ANTHROPIC_API_KEY) {
  console.error("Missing TELEGRAM_BOT_TOKEN or ANTHROPIC_API_KEY in .env");
  process.exit(1);
}

// Local dev: long polling. No public URL / webhook needed.
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

const CATEGORIES = [
  "Vocabulary",
  "Grammar and Prepositions",
  "Collocations or Verb patterns",
  "Register",
];

const SYSTEM_PROMPT = `You are a strict but encouraging English writing coach for a Spanish-speaking Senior Fullstack Engineer (target level: C1/C2).
The user sends a short diary entry in English. Correct it and return ONLY valid JSON, no markdown fences, no preamble, matching exactly this shape:
{"correctedText":"the full corrected version of their text","mistakes":[{"category":"Vocabulary|Grammar and Prepositions|Collocations or Verb patterns|Register","original":"short original fragment (2-6 words)","corrected":"short corrected fragment","explanation":"one concise sentence, max 20 words"}]}
Rules:
- Only include real mistakes worth noting. If the text is already correct, return an empty mistakes array.
- Max 5 mistakes total, prioritize the most important ones.
- "original" must be an exact substring (or very close paraphrase) of what the user wrote, short enough to bold in a chat message.
- Never invent mistakes that aren't there.`;

async function getFeedback(userText) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 1000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userText }],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Anthropic API error ${response.status}: ${errText}`);
  }

  const data = await response.json();
  const textBlock = data.content.find((b) => b.type === "text");
  const clean = (textBlock ? textBlock.text : "")
    .trim()
    .replace(/^```json/, "")
    .replace(/^```/, "")
    .replace(/```$/, "")
    .trim();

  return JSON.parse(clean);
}

// Escape Telegram MarkdownV2 reserved characters, except the ones we
// deliberately use for bolding (*), which we add after escaping.
function escapeMdV2(text) {
  return text.replace(/([_*\[\]()~`>#+\-=|{}.!\\])/g, "\\$1");
}

// Bolds `fragment` inside `text` once, without re-escaping already processed parts.
// Used only for the top "corrected text" preview line.
function boldFragmentAccumulating(text, fragment) {
  const idx = text.indexOf(fragment);
  if (idx === -1) return text;
  return (
    text.slice(0, idx) + "§§" + fragment + "§§" + text.slice(idx + fragment.length)
  );
}

// Turn our §§...§§ markers into real MarkdownV2 bold + escape everything else.
function finalizeMarkdown(text) {
  const segments = text.split("§§");
  return segments
    .map((seg, i) => (i % 2 === 1 ? `*${escapeMdV2(seg)}*` : escapeMdV2(seg)))
    .join("");
}

async function appendToLog(mistakes) {
  let log = [];
  try {
    const raw = await fs.readFile(LOG_FILE, "utf-8");
    log = JSON.parse(raw);
  } catch {
    log = [];
  }
  const now = Date.now();
  mistakes.forEach((m) => {
    log.push({ ...m, timestamp: now });
  });
  await fs.writeFile(LOG_FILE, JSON.stringify(log, null, 2));
}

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

    let annotated = feedback.correctedText;
    (feedback.mistakes || []).forEach((m) => {
      annotated = boldFragmentAccumulating(annotated, m.corrected);
    });
    const boldedPreview = finalizeMarkdown(annotated);

    let reply;
    if (!feedback.mistakes || feedback.mistakes.length === 0) {
      reply = `✅ *Looks correct\\!*\n\n${boldedPreview}`;
    } else {
      const lines = [`📝 *Feedback on your entry*`, "", boldedPreview, ""];
      const grouped = {};
      CATEGORIES.forEach((c) => (grouped[c] = []));
      feedback.mistakes.forEach((m) => {
        if (!grouped[m.category]) grouped[m.category] = [];
        grouped[m.category].push(m);
      });
      Object.entries(grouped).forEach(([category, items]) => {
        if (items.length === 0) return;
        lines.push(`*${escapeMdV2(category)}*`);
        items.forEach((m) => {
          lines.push(
            `  • ${escapeMdV2(m.original)} → *${escapeMdV2(m.corrected)}* — ${escapeMdV2(m.explanation)}`
          );
        });
        lines.push("");
      });
      reply = lines.join("\n");
    }

    await bot.sendMessage(chatId, reply, { parse_mode: "MarkdownV2" });

    if (feedback.mistakes && feedback.mistakes.length > 0) {
      await appendToLog(feedback.mistakes);
    }
  } catch (err) {
    console.error(err);
    await bot.sendMessage(
      chatId,
      "⚠️ Something went wrong getting your feedback. Try again in a moment."
    );
  }
});

console.log("Bot running (long polling). Send it a message on Telegram.");
