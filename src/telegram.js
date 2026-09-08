const TELEGRAM_API = "https://api.telegram.org/bot";

export function createTelegramClient(token) {
  async function call(method, body) {
    const response = await fetch(`${TELEGRAM_API}${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`Telegram API error ${method} ${response.status}`);
    }

    const result = await response.json();
    if (!result.ok) {
      throw new Error(`Telegram API rejected ${method}`);
    }
    return result.result;
  }

  return {
    sendMessage: (chatId, text, options = {}) =>
      call("sendMessage", { chat_id: chatId, text, ...options }),
    sendChatAction: (chatId, action) =>
      call("sendChatAction", { chat_id: chatId, action }),
  };
}