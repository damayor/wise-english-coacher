import "dotenv/config";

const token = process.env.TELEGRAM_BOT_TOKEN;
const webhookUrl = process.env.WEBHOOK_URL;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

if (!token || !webhookUrl || !secret) {
  console.error(
    "Missing TELEGRAM_BOT_TOKEN, WEBHOOK_URL or TELEGRAM_WEBHOOK_SECRET"
  );
  process.exit(1);
}

const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ["message"],
  }),
});

if (!response.ok) {
  console.error(`Telegram setWebhook failed with HTTP ${response.status}`);
  process.exit(1);
}

const result = await response.json();
if (!result.ok) {
  console.error("Telegram rejected the webhook configuration");
  process.exit(1);
}

console.log("Telegram webhook configured successfully.");