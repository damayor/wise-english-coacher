import { getFeedback } from "./src/feedback.js";
import { handleTelegramMessage } from "./src/handle-message.js";
import { createTelegramClient } from "./src/telegram.js";
import { createD1Storage } from "./src/storage/d1.js";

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
        const processed = await handleTelegramMessage(update.message || {}, {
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
};