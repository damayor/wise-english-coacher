# English Feedback Bot

Telegram bot: the user sends short English diary entries, the bot calls the
Claude API to correct them and returns feedback with mistakes bolded and
grouped by category. Mistakes are also logged locally for future spaced-repetition
review (daily/weekly mini-tests — not built yet, see Roadmap).

## Commands

- `npm install` — install dependencies
- `npm start` (= `node index.js`) — run the bot locally via long polling (no webhook/deploy needed for dev)
- No test suite yet, no build step, no linter configured.

## Architecture

- **Runtime:** plain Node.js (ESM, `"type": "module"`), no framework.
- **Entry point:** `index.js` — single file, everything lives here for now.
- **Telegram transport:** `node-telegram-bot-api`, `polling: true` (dev mode). Production
  will switch to a webhook once deployed (see Roadmap) — do not assume polling survives deploy.
- **Model calls:** raw `fetch` to `https://api.anthropic.com/v1/messages`, no SDK.
  Model ID: `claude-sonnet-5`. System prompt forces strict JSON output
  (`correctedText` + `mistakes[]`), parsed manually — no `tools`/structured-output param used yet.
- **Storage:** `error-log.json`, a flat local JSON file, append-only. This is a placeholder —
  it will NOT survive a serverless deploy (ephemeral filesystem). When we move to Cloudflare
  Workers, this needs to become KV or D1. Don't build features that assume this file persists
  across restarts on a hosted platform.
- **Formatting:** Telegram MarkdownV2. All dynamic text MUST go through `escapeMdV2()` before
  sending — MarkdownV2 throws a 400 error on unescaped reserved characters
  (`_*[]()~\`>#+-=|{}.!\`). Bolding is done via a `§§...§§` marker pattern
  (`boldFragmentAccumulating` + `finalizeMarkdown`) so we can locate/wrap fragments
  before escaping the rest of the string.

## Error categories (fixed, used across prompt + log + UI)

`Vocabulary`, `Grammar and Prepositions`, `Collocations or Verb patterns`, `Register`

Don't add/rename categories without updating the system prompt in `getFeedback()` AND
the `CATEGORIES` array — they must stay in sync or the grouping in the reply breaks.

## Secrets

- `.env` (gitignored) needs `TELEGRAM_BOT_TOKEN` and `ANTHROPIC_API_KEY`.
- Never log or print the raw API key or bot token, even in error messages.
- `error-log.json` is also gitignored — it may contain personal writing samples.

## Roadmap (not built yet — ask before assuming any of this exists)

1. Daily mini-test: 1-2 multiple-choice questions generated from that day's `error-log.json` entries.
2. Weekly mini-test: broader review across the week's log.
3. Deploy target: Cloudflare Workers (webhook instead of polling, KV or D1 instead of
   the local JSON file, Cron Triggers for the daily/weekly tests). Chosen over Netlify/Vercel
   because CPU-time-only billing on the free tier doesn't penalize waiting on the Claude API call.

## Conventions

- Keep everything in English strings user-facing (bot replies), code comments in English.
- Spanish is fine in commit messages / chat with the human, not in source.
- Prefer small, incremental commits — this is a personal PoC, not a team repo.