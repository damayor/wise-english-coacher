import { getFeedback } from "./src/feedback.js";
import { handleTelegramMessage } from "./src/handle-message.js";
import { handleQuizAnswer } from "./src/handle-quiz-answer.js";
import { createTelegramClient } from "./src/telegram.js";
import { createD1Storage } from "./src/storage/d1.js";
import { generateQuiz, formatQuestion } from "./src/quiz.js";
import {
  createGermanMistakeReader,
  selectSevereMistakes,
  formatReminder,
} from "./deu-berichter/src/reminder-de.js";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// Cron expressions as wrangler.toml declares them. scheduled() fires for every
// trigger on the Worker, so the handler must dispatch on which one ran.
const QUIZ_CRON = "0 16 * * 2,5";
const GERMAN_REMINDER_CRON = "0 18 * * *";

function jsonError(message, status) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "GET") {
      return new Response("English Feedback Bot is running.");
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    const receivedSecret = request.headers.get(
      "X-Telegram-Bot-Api-Secret-Token"
    );
    if (
      !env.TELEGRAM_WEBHOOK_SECRET ||
      receivedSecret !== env.TELEGRAM_WEBHOOK_SECRET
    ) {
      return new Response("Unauthorized", { status: 401 });
    }

    let update;
    try {
      update = await request.json();
    } catch {
      return jsonError("Invalid JSON", 400);
    }

    if (!Number.isInteger(update?.update_id)) {
      return jsonError("Missing update_id", 400);
    }

    const storage = createD1Storage(env.DB);
    const claimed = await storage.claimUpdate(update.update_id);
    if (!claimed) {
      // Telegram retries deliveries when it does not get a successful response.
      return new Response("Already processed");
    }

    const telegram = createTelegramClient(env.TELEGRAM_BOT_TOKEN);
    ctx.waitUntil(
      (async () => {
        // A quiz answer (bare A/B/C) is handled separately from the diary-entry
        // flow; only fall through to normal feedback handling when there is no
        // active quiz waiting on this chat's reply.
        const answeredQuiz = await handleQuizAnswer(update.message || {}, {
          sendMessage: telegram.sendMessage,
          getActiveQuiz: storage.getActiveQuiz,
          advanceQuiz: storage.advanceQuiz,
          logger: console,
        });

        const processed = answeredQuiz
          ? true
          : await handleTelegramMessage(update.message || {}, {
              sendMessage: telegram.sendMessage,
              sendChatAction: telegram.sendChatAction,
              getFeedback: (text) =>
                getFeedback(text, {
                  apiKey: env.ANTHROPIC_API_KEY,
                  model: env.MODEL,
                }),
              saveMistakes: storage.saveMistakes,
              logger: console,
            });

        if (!processed) {
          await storage.releaseUpdate(update.update_id);
        }
      })()
    );

    return new Response("OK");
  },

  async scheduled(event, env, ctx) {
    // Unknown cron: run the quiz, which is what the single trigger used to do.
    const task =
      event.cron === GERMAN_REMINDER_CRON ? runGermanReminder : runEnglishQuiz;
    ctx.waitUntil(task(env));
  },
};

async function runEnglishQuiz(env) {
  const chatId = env.QUIZ_CHAT_ID;
  if (!chatId) {
    console.error("scheduled quiz skipped: QUIZ_CHAT_ID is not set");
    return;
  }

  const storage = createD1Storage(env.DB);
  const mistakes = await storage.getMistakesSince(Date.now() - SEVEN_DAYS_MS, {
    chatId,
  });
  if (!mistakes.length) {
    console.log("scheduled quiz skipped: no mistakes in the last 7 days");
    return;
  }

  const questions = await generateQuiz(mistakes, {
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.MODEL,
    questionCount: env.QUIZ_QUESTION_COUNT,
  });
  if (!questions.length) {
    console.error("scheduled quiz skipped: no questions generated");
    return;
  }

  await storage.createQuiz(questions, { chatId });
  const telegram = createTelegramClient(env.TELEGRAM_BOT_TOKEN);
  await telegram.sendMessage(
    chatId,
    formatQuestion(questions[0], 0, questions.length)
  );
}

// Read-only on the German database: this sends a reminder, it never records a
// mistake. Writes to mistakes_de happen through the /deu skill only.
async function runGermanReminder(env) {
  // The German reminder goes through its own Telegram bot, so replying to it in
  // German never reaches the English correction flow. Both fall back to the
  // English bot's credentials so a missing secret degrades to a delivered
  // reminder in the wrong chat rather than no reminder at all.
  const token = env.TELEGRAM_BOT_TOKEN_DE || env.TELEGRAM_BOT_TOKEN;
  const chatId = env.DE_TELEGRAM_CHAT_ID || env.QUIZ_CHAT_ID;
  if (!token || !chatId) {
    console.error(
      "German reminder skipped: no Telegram token or chat id available"
    );
    return;
  }
  if (!env.TELEGRAM_BOT_TOKEN_DE) {
    console.warn(
      "German reminder: TELEGRAM_BOT_TOKEN_DE not set, using the English bot"
    );
  }
  if (!env.DB_DE) {
    console.error("German reminder skipped: DB_DE binding is missing");
    return;
  }

  const deChatId = env.DE_CHAT_ID || "david";
  const reader = createGermanMistakeReader(env.DB_DE);
  const { mistakes, cycle, cycleComplete } = await reader.getCandidates({
    chatId: deChatId,
  });
  if (!mistakes.length) {
    console.log("German reminder skipped: no mistakes recorded yet");
    return;
  }
  if (cycleComplete) {
    console.log(`German reminder: cycle complete, starting cycle ${cycle}`);
  }

  const reminders = await selectSevereMistakes(mistakes, {
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.MODEL,
    reminderCount: env.DE_REMINDER_COUNT,
  });
  if (!reminders.length) {
    console.error("German reminder skipped: no reminders selected");
    return;
  }

  const telegram = createTelegramClient(token);
  await telegram.sendMessage(chatId, formatReminder(reminders, { cycle }));

  // Recorded only after Telegram accepted the message: if the send throws, the
  // mistakes stay unsent and come back tomorrow rather than being skipped.
  await reader.markSent(reminders, { chatId: deChatId, cycle });
}