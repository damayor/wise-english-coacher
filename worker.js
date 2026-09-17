import { getFeedback } from "./src/feedback.js";
import { handleTelegramMessage } from "./src/handle-message.js";
import { handleQuizAnswer } from "./src/handle-quiz-answer.js";
import { createTelegramClient } from "./src/telegram.js";
import { createD1Storage } from "./src/storage/d1.js";
import { generateQuiz, formatQuestion } from "./src/quiz.js";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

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
    ctx.waitUntil(
      (async () => {
        const chatId = env.QUIZ_CHAT_ID;
        if (!chatId) {
          console.error("scheduled quiz skipped: QUIZ_CHAT_ID is not set");
          return;
        }

        const storage = createD1Storage(env.DB);
        const mistakes = await storage.getMistakesSince(Date.now() - SEVEN_DAYS_MS, { chatId });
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
        await telegram.sendMessage(chatId, formatQuestion(questions[0], 0, questions.length));
      })()
    );
  },
};