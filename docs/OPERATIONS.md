# English Feedback Bot

A Telegram bot for daily English practice. You send a short diary entry in English,
the bot corrects it with the Claude API and replies with the mistakes bolded and
grouped by category. Every mistake is logged — to `error-log.json` locally, to D1 in
production — so it can feed spaced-repetition mini-tests later.

It runs live on Cloudflare Workers; see
[Cloudflare Workers deployment](#cloudflare-workers-deployment) for the deployed URL,
logs and monitoring.

## Requirements

- Node.js 18+ (uses the built-in global `fetch`)
- A Telegram bot token from [@BotFather](https://t.me/BotFather)
- An Anthropic API key

## Setup

```bash
pnpm install
cp .env.example .env   # then fill in the two tokens
pnpm start
```

`pnpm start` runs the bot with long polling — no public URL, webhook or deploy needed
for local development. Open your bot in Telegram, send `/start`, then send a paragraph.

## Configuration

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | yes | — | Bot token from BotFather |
| `ANTHROPIC_API_KEY` | yes | — | Anthropic API key |
| `MODEL` | no | `claude-sonnet-4-6` | Model ID used for the feedback call |
| `MOCK_API` | no | — | `true` swaps in the canned feedback provider |
| `TELEGRAM_WEBHOOK_SECRET` | webhook only | — | Shared secret Telegram echoes back to the Worker |
| `WEBHOOK_URL` | webhook only | — | Deployed Worker URL, read by `pnpm webhook:set` |
| `QUIZ_CHAT_ID` | quiz only | — | Fixed chat_id the scheduled Tue/Fri quiz is sent to |
| `QUIZ_QUESTION_COUNT` | no | `5` | Questions per scheduled quiz (5–10, clamped) |

Locally these come from `.env`. In production the first three live as Cloudflare
secrets and `MODEL` as a plain var in `wrangler.toml`; `WEBHOOK_URL` is only ever
needed on your machine, when running `pnpm webhook:set`.

`.env` and `error-log.json` are gitignored — the log may contain personal writing.

## Error categories

Feedback is grouped into five fixed categories, shown abbreviated in the reply:

| Abbrev. | Category | What it means |
| --- | --- | --- |
| `S` | Spelling | The word is misspelled or isn't an English word |
| `G&P` | Grammar and Prepositions | Agreement, tense, articles, word order, wrong preposition |
| `V` | Vocabulary | Real word, wrong meaning — usually a false friend |
| `C&VP` | Collocations or Verb patterns | All words valid, but natives don't combine them that way |
| `R` | Register | Correct, but wrong formality for the context |

The `V` vs `C&VP` line matters and the model gets it wrong without guidance:
`correctur → corrector` is `S`, `actually → currently` is `V`, and
`following the use → monitoring the usage` is `C&VP` (every word was valid English).

Explanations are **conditional**: the model omits them when seeing the correction is
enough (spelling, agreement, plurals, articles) and includes them when there's a
reusable pattern (word order, collocations, false friends, governed prepositions,
register). This is enforced in the system prompt, so the tokens are never generated
in the first place — filtering them at display time would save nothing.

At most **`MAX_PER_CATEGORY` mistakes per category** (currently 3) are shown; any extra are summarised as a
"+N more in this category" line. Every mistake still reaches the log —
the cap trims the message, not the record, since the planned mini-tests need the
full set. An entry with no mistakes gets a high five instead of a list.

Changing the categories means updating `CATEGORIES` and `CATEGORY_ABBREVIATIONS` in
`src/categories.js` **and** the system prompt in `src/feedback.js`, or the grouping
in the reply breaks.

## Cloudflare Workers deployment

Production runs as a Cloudflare Worker with a Telegram webhook, so no local
Node process or laptop needs to stay online. The Worker uses D1 for mistakes and
for deduplicating Telegram update IDs. Local development keeps using Node polling
with `pnpm start`.

**Live deployment:** <https://eng-feedback-bot.dr-mayorga20.workers.dev> — a `GET`
returns a plain-text health line; every other path on that host is handled by the
same Worker, so the root URL is also the webhook endpoint.

> The `pnpm` scripts call `npx wrangler`, not a bare `wrangler`. On WSL a global
> `wrangler` is not on `PATH`, and `npx` resolves the version in `node_modules`.

### One-time setup

Already done for this project — kept here to rebuild from scratch or set up a
second environment.

1. Install dependencies with `pnpm install`.
2. Create the D1 database:

  ```bash
  npx wrangler d1 create eng-feedback-bot
  ```

  Copy the returned `database_id` into the `[[d1_databases]]` block of
  `wrangler.toml`. It is an identifier, not a secret, so it belongs in git.
3. Apply the schema remotely:

  ```bash
  pnpm d1:migrate:remote
  ```

4. Store secrets in Cloudflare, never in `wrangler.toml` or git. Generate the
  webhook secret first — it is invented here, not issued by anyone:

  ```bash
  openssl rand -hex 32   # this value is TELEGRAM_WEBHOOK_SECRET

  npx wrangler secret put TELEGRAM_BOT_TOKEN
  npx wrangler secret put ANTHROPIC_API_KEY
  npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
  npx wrangler secret put QUIZ_CHAT_ID
  ```

  Before the first deploy the Worker does not exist yet, so wrangler asks
  "There doesn't seem to be a Worker called eng-feedback-bot. Do you want to
  create it?" — answer yes. Secrets have to hang off a Worker, so it creates an
  empty one and step 5 uploads the code onto it.

5. Deploy the Worker:

  ```bash
  pnpm worker:deploy
  ```

6. Configure Telegram. `scripts/set-webhook.js` loads `.env` through dotenv, so
  add the deployed URL and the *same* webhook secret you stored in Cloudflare:

  ```bash
  # .env
  WEBHOOK_URL=https://eng-feedback-bot.dr-mayorga20.workers.dev
  TELEGRAM_WEBHOOK_SECRET=<the openssl hex from step 4>
  ```

  ```bash
  pnpm webhook:set
  ```

  **This is one-way for local development:** once the webhook is set, Telegram
  refuses long polling on the same token and `pnpm start` fails with a 409. To go
  back to local polling, delete the webhook first:

  ```bash
  curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/deleteWebhook"
  ```

Telegram sends the secret in `X-Telegram-Bot-Api-Secret-Token`; the Worker rejects
requests without the exact value. The Worker acknowledges a valid update quickly
and continues the Claude/Telegram work with `ctx.waitUntil`. D1 claims each update
ID first, preventing duplicate replies when Telegram retries delivery. A failed
processing attempt releases the claim so Telegram can retry it.

### Monitoring and logs

There is no log file in production. `console.log` inside the Worker goes to
Cloudflare, and the D1 tables are the only durable record.

**Live tail from the terminal** — the fastest way to watch a real message being
processed. It streams requests and `console` output as they happen; nothing is
shown retroactively, so start it *before* sending the Telegram message:

```bash
npx wrangler tail --format pretty
npx wrangler tail --status error      # only failed invocations
```

**Cloudflare dashboard** — <https://dash.cloudflare.com> → *Workers & Pages* →
*eng-feedback-bot* (account `dr.mayorga20@gmail.com`). The useful tabs:

| Where | What it answers |
| --- | --- |
| *Metrics* | Requests, errors, CPU time and subrequests over time |
| *Logs* → *Live* | The same stream as `wrangler tail`, in the browser |
| *Logs* → *Observability* | Past invocations, searchable — needs Workers Logs enabled |
| *Settings* → *Variables* | Which secrets exist (names only, values never readable) |
| *Deployments* | Every version, who deployed it, and rollback |
| *Storage & Databases* → *D1* | The `eng-feedback-bot` tables and a SQL console |

**From the CLI:**

```bash
npx wrangler deployments list          # deploy history and the active version ID
npx wrangler secret list               # secret names (values are write-only)
npx wrangler d1 list                   # databases and their IDs
```

### Reviewing your own mistakes

The corrections the bot sent you live in the `mistakes` table in D1.
`scripts/mistakes.js` reads production and prints them grouped by day:

```bash
pnpm mistakes           # the last 30, newest first
pnpm mistakes:today     # only today
pnpm mistakes:week      # the last 7 days
pnpm mistakes:stats     # count per category, with bars — where you actually struggle
```

For anything else, raw SQL against production:

```bash
pnpm d1:sql "SELECT COUNT(*) FROM mistakes;"
pnpm d1:sql "SELECT * FROM mistakes WHERE category = 'Vocabulary' ORDER BY id DESC LIMIT 10;"
```

That script passes `--remote`. Running `wrangler d1 execute` by hand without it
queries the local simulated D1 instead — a common source of "my rows disappeared".

**What is not stored:** one row per mistake (`category`, `original`, `corrected`,
`explanation`, `chat_id`, `created_at`) — not your original diary entry and not the
full corrected text. Reading back a whole past entry would need a new `entries`
table and a migration.

`processed_updates` is not history; it is the dedup guard that stops Telegram
retries producing duplicate replies.

**The weekly quiz.** A Cron Trigger fires Tue/Fri (`wrangler.toml` `[triggers]`)
and sends a question generated from the last 7 days of `mistakes` to
`QUIZ_CHAT_ID`. Reply `A`, `B` or `C` as a normal message to grade it and get
the next question; `quizzes` (`migrations/0002_quizzes.sql`) tracks the
in-progress state. `scripts/quiz.js` runs the same generation manually from
the terminal (`pnpm quiz:week`, `--count N`, `--dry-run` to skip the API call).

**Check the Telegram side** — Telegram reports webhook delivery failures that
never reach Cloudflare at all (bad URL, TLS problems, the Worker returning 5xx):

```bash
curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getWebhookInfo" | jq
```

A healthy response has `pending_update_count: 0` and no `last_error_message`.

### Local Worker preview

Copy `.dev.vars.example` to `.dev.vars`, fill the values, and run:

```bash
pnpm d1:migrate:local
pnpm worker:dev
```

`wrangler dev` exposes the Worker locally, but Telegram cannot reach a private
localhost URL. Use `pnpm start` for the normal local polling workflow, or expose
the Worker through a temporary HTTPS tunnel for webhook testing.

## Project layout

```
index.js              local entry point: polling bot wiring, env checks
worker.js             production entry point: webhook auth, dedup, ctx.waitUntil, scheduled()
wrangler.toml         Worker name, D1 binding, MODEL/QUIZ_QUESTION_COUNT vars, cron trigger
migrations/           D1 schema (mistakes, processed_updates, quizzes)
src/
  handle-message.js       the transport-agnostic diary-entry message handler
  handle-quiz-answer.js   grades a plain-text A/B/C reply against the active quiz
  feedback.js         the Anthropic call + system prompt + JSON parsing
  feedback.fake.js    canned replacement for it — no network
  quiz.js             the quiz Anthropic call + question/grade formatting
  telegram.js         plain fetch Telegram client used by the Worker
  storage/d1.js       D1 storage: mistakes, processed_updates, quizzes
  reply.js            buildReply(feedback) → the MarkdownV2 string
  format.js           MarkdownV2 escaping and bold markers
  log.js              appendToLog(mistakes) — local file log only
  categories.js       the five fixed categories
scripts/preview.js    render replies in the terminal
scripts/set-webhook.js  point Telegram at the deployed Worker
scripts/mistakes.js   read your mistake history back out of production D1
scripts/quiz.js       generate a quiz from D1 mistakes, from the terminal
fixtures/             one JSON file per interesting feedback shape
```

Nothing under `src/` may construct `TelegramBot` or open a connection at import
time: `pnpm preview` and the scripts import these modules, and a second polling
instance makes Telegram answer 409 and the running bot stops receiving updates.

## Local testing without the Claude API

Reply formatting can be checked from the terminal with no API calls and no Telegram.
It works because `buildReply()` doesn't care where the feedback object came from —
the fake provider returns the same `{correctedText, mistakes[]}` shape the API does.

```bash
pnpm preview                             # list the fixtures
pnpm preview one-per-category            # render one
pnpm preview --all                       # render all of them
pnpm preview --text "I have 25 years"    # render your own sentence
pnpm preview --file entry.txt            # render a text file

pnpm validate                            # check every fixture is valid MarkdownV2
pnpm render one-per-category             # preview as Telegram would show it
pnpm repl                                # interactive: type sentences, see replies
```

`pnpm preview` prints the raw MarkdownV2 that would be sent, backslash escapes
included. `pnpm render` shows the same thing with bold applied and escapes stripped,
for judging wording rather than escaping.

`pnpm validate` is the highest-value check: Telegram rejects malformed MarkdownV2
with a 400 that doesn't say what was wrong. It asserts reserved characters are
escaped, `*` delimiters pair without nesting, and the internal `§` bold marker never
leaks. It exits non-zero, so it works as a pre-commit hook. It currently passes all
10 fixtures.

To exercise the whole bot in Telegram without spending API calls:

```bash
pnpm dev:mock        # MOCK_API=true — real bot, canned feedback
```

The fake provider does **not** actually correct English (that needs a model). It
returns canned findings, which is enough to test formatting, escaping and grouping.
Some keywords select a specific fixture: `perfect` → the no-mistakes branch,
`markdown` → the reserved-character stress test, `overlap`, `unknown`, `many`.

No assertion test suite yet — `TASKS.md` § 1.3–1.5 covers `validate-md.js` and
`node:test`. Two known MarkdownV2 bugs are already reproducible via the fixtures;
see the note at the top of `TASKS.md` § 1.
