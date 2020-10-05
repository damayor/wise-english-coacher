# English Feedback Bot

Telegram bot: the user sends short English diary entries, the bot calls the
Claude API to correct them and returns feedback with mistakes bolded and
grouped by category. Mistakes are also logged locally for future spaced-repetition
review (daily/weekly mini-tests — not built yet, see Roadmap).

## Commands

- `pnpm install` — install dependencies
- `pnpm start` (= `node index.js`) — run the bot locally via long polling (no webhook/deploy needed for dev)
- No test suite yet, no build step, no linter configured.

Package manager is **pnpm** (`pnpm-lock.yaml` is the committed lockfile). Don't use npm or
yarn here — a second lockfile would drift from the first.

## Architecture

- **Runtime:** plain Node.js (ESM, `"type": "module"`), no framework.
- **Entry point:** `index.js` — env checks, bot wiring and the message handler only.
  Everything else lives in `src/`: `feedback.js` (the API call), `feedback.fake.js`
  (canned stand-in), `reply.js` (`buildReply`), `format.js`, `log.js`, `categories.js`.
- **Keep `src/` importable without side effects.** `TelegramBot` is constructed only in
  `index.js`; importing anything under `src/` must never open a polling connection, or
  the local scripts and tests would start a second bot instance (Telegram answers that
  with a 409 and the running bot stops receiving updates).
- **Local testing without the API:** `MOCK_API=true` swaps in `feedback.fake.js`
  (`pnpm dev:mock`), and `pnpm preview` renders replies from `fixtures/` straight to
  the terminal. Add a fixture whenever you touch reply formatting.
- **Telegram transport:** `node-telegram-bot-api`, `polling: true` for local development.
  Production uses `worker.js`, a webhook, and the HTTP client in `src/telegram.js`; do not
  assume polling survives a serverless deploy.
- **Model calls:** raw `fetch` to `https://api.anthropic.com/v1/messages`, no SDK.
  Model ID: `claude-sonnet-4-6`, defined once in `src/feedback.js` and overridable through
  `MODEL`; do not inline another model ID in the request body. Note the ID carries no date suffix.
  System prompt forces strict JSON output
  (`correctedText` + `mistakes[]`), parsed manually — no `tools`/structured-output param used yet.
- **Storage:** local development uses `error-log.json`, a flat append-only JSON file. The
  Cloudflare Worker uses D1 through `src/storage/d1.js`; `processed_updates` deduplicates
  Telegram retries and `mistakes` stores the full error history. Do not build hosted features
  that assume the local file persists.
- **Two databases, one Worker.** `DB` is the English base (`eng-feedback-bot`); `DB_DE` is the
  German one (`de-berichtigung-db`, table `mistakes_de`), written **only** by the `/deu` skill
  and read here for the daily reminder. The Worker never writes to `DB_DE`, and `wrangler.toml`
  gives it no `migrations_dir` — this repo does not own that schema.
- **Scheduled jobs:** `scheduled()` receives every cron on the Worker, so it dispatches on
  `event.cron` — `0 16 * * 2,5` runs the English quiz, `45 10 * * *` and `0 16 * * *` the German
  reminder's morning and afternoon halves (`deu-berichter/src/reminder-de.js`). An unrecognised
  cron falls back to the quiz. Cloudflare crons are UTC and do not shift for DST; all three
  hours need bumping when CET resumes.
- **Everything German lives in `deu-berichter/`** — the D1 migrations, the Claude Project
  instructions, and the reminder's module and preview script. The one exception is the
  dispatch in `worker.js`, which must stay at the root because Cloudflare deploys from there.
  It is the only place the two languages touch: `deu-berichter/` imports `src/telegram.js`,
  but nothing under `src/` may import from `deu-berichter/`.
- **The German reminder is a carousel, not a top-5.** `reminders_sent` records every mistake
  delivered; each run only ranks what is unsent in the current cycle, so nothing repeats until
  everything has been shown once. An exhausted cycle rolls over to the next, with the whole set
  eligible again. Two invariants: the model must return each mistake's `id` (validated against
  the rows actually offered, so a hallucinated id cannot retire a mistake David never saw), and
  `markSent` runs **only after** Telegram accepted the message — a failed send must leave those
  mistakes eligible tomorrow rather than burning them.
- **The German reminder sends twice a day from one model call.** The 12:45 run
  (`runGermanReminderMorning`) selects `DE_REMINDER_COUNT` (12) mistakes, sends the first half,
  and stashes the second half in `reminder_pending` (one row per `chat_id`, migration
  `0003_reminder_pending.sql`). The 18:00 run (`runGermanReminderAfternoon`) only reads and
  clears that row — it never calls the model. If nothing is pending (morning run failed, or the
  pool was too small), the afternoon run skips silently rather than paying for a second
  selection call. Both halves call `markSent` only once Telegram has accepted that half's
  message.
- **The German reminder uses its own Telegram bot** (`TELEGRAM_BOT_TOKEN_DE` +
  `DE_TELEGRAM_CHAT_ID`) so that replying to it in German never reaches the English
  correction flow, which would file the mistake in the wrong database. Both fall back to the
  English bot's credentials, which delivers to the wrong chat rather than not at all.
- **Formatting:** Telegram MarkdownV2. All dynamic text MUST go through `escapeMdV2()` before
  sending — MarkdownV2 throws a 400 error on unescaped reserved characters
  (`_*[]()~\`>#+-=|{}.!\`). Bolding uses **index ranges**, not inline markers:
  `boldFragments()` locates each fragment as a `[start, end)` range, `mergeRanges()`
  collapses overlapping ones, and `buildBoldedText()` walks the string once, escaping
  as it goes and emitting `*` only at range boundaries.
  Do not go back to a marker/sentinel character: the previous `§§...§§` scheme produced
  nested bold (`*a *b**`) whenever one corrected fragment was a substring of another,
  which Telegram rejects with an opaque 400. Overlaps are normal model output.
- **Before shipping any change to the reply format, run `pnpm validate`** (must stay 10/10).
  It catches unescaped reserved chars, unbalanced and nested `*`. Add a fixture for
  whatever shape you just introduced.

## Error categories (fixed, used across prompt + log + UI)

`Spelling` (S), `Grammar and Prepositions` (G&P), `Vocabulary` (V),
`Collocations or Verb patterns` (C&VP), `Register` (R). The reply shows the
abbreviations to keep headers compact.

Don't add/rename categories without updating the system prompt in `src/feedback.js`
AND both `CATEGORIES` and `CATEGORY_ABBREVIATIONS` in `src/categories.js` — they must
stay in sync or the grouping in the reply breaks.

- **Display cap:** `MAX_PER_CATEGORY` (currently 3) limits how many mistakes are *shown* per
  category; the rest collapse into a "+N more" line. The log still receives every
  mistake — the spaced-repetition tests need the full set, so don't push the cap
  into `appendToLog`.
- **No mistakes** → a congratulation line instead of the list. Picked deterministically
  from the text length so the same entry always renders identically (keeps snapshots
  stable).

## Secrets

- `.env` (gitignored) needs `TELEGRAM_BOT_TOKEN` and `ANTHROPIC_API_KEY`.
- Never log or print the raw API key or bot token, even in error messages.
- `error-log.json` is also gitignored — it may contain personal writing samples.

## Roadmap (production verification and future features)

1. Daily mini-test: 1-2 multiple-choice questions generated from that day's `error-log.json` entries.
2. Weekly mini-test: broader review across the week's log.
3. The Cloudflare Worker webhook and D1 path are implemented. Remaining work is production
  verification: create the remote D1 database, set secrets, configure the Telegram webhook,
  and test retries and availability. Cron Triggers remain for the daily/weekly tests.

## Conventions

- Keep everything in English strings user-facing (bot replies), code comments in English.
- Spanish is fine in commit messages / chat with the human, not in source.
- Prefer small, incremental commits — this is a personal PoC, not a team repo.