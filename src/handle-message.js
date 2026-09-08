import { buildReply } from "./reply.js";

const START_MESSAGE =
  "Hi! Send me a short paragraph in English (your daily diary entry) and I'll correct it, category by category.";
const ERROR_MESSAGE =
  "⚠️ Something went wrong getting your feedback. Try again in a moment.";

// Shared message flow for local polling and the Cloudflare webhook transport.
// Transport-specific functions are injected so this module has no Telegram or
// filesystem dependency.
export async function handleTelegramMessage(
  msg,
  { sendMessage, sendChatAction, getFeedback, saveMistakes, logger = console }
) {
  const chatId = msg.chat?.id;
  const text = msg.text;

  if (!chatId || !text || text.startsWith("/")) {
    if (chatId && text === "/start") {
      await sendMessage(chatId, START_MESSAGE);
    }
    return true;
  }

  try {
    await sendChatAction(chatId, "typing");
    const feedback = await getFeedback(text);

    await sendMessage(chatId, buildReply(feedback), {
      parse_mode: "MarkdownV2",
    });

    if (feedback.mistakes?.length > 0) {
      await saveMistakes(feedback.mistakes, { chatId, at: Date.now() });
    }
    logger.info?.(
      `replied to ${chatId} — ${feedback.mistakes?.length ?? 0} mistake(s)`
    );
    return true;
  } catch (err) {
    logger.error?.("failed to handle message:", err.message);
    try {
      await sendMessage(chatId, ERROR_MESSAGE);
    } catch (sendError) {
      logger.error?.("failed to send error message:", sendError.message);
    }
    return false;
  }
}