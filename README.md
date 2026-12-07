# Wise English Coacher

An AI agent that runs a full learning loop on Telegram, unattended: you write a short
English diary entry, Claude corrects it, every mistake is stored, and twice a week the
bot quizzes you on your own mistakes. Runs in production on Cloudflare Workers + D1.

**Stack:** Node.js (no framework) · Claude API via raw `fetch` · Telegram webhook ·
Cloudflare Workers + Cron Triggers · D1 (SQLite) · Claude Code skills

## What it does, end to end

```mermaid
flowchart LR
  U[Telegram user] -->|message| W[Worker webhook]
  W -->|verify secret + dedup update_id| D[(D1)]
  W -->|diary entry| C[Claude API]
  C -->|JSON: corrected text + mistakes| W
  W -->|bolded, grouped reply| U
  W -->|one row per mistake| D
  CR[Cron Tue/Fri] --> Q[Quiz generator]
  D -->|last 7 days of mistakes| Q
  Q -->|Claude writes the questions| U
  U -->|A / B / C| W
```

1. **Correct.** The entry goes to Claude with a strict system prompt. The model returns
   JSON (`correctedText` + `mistakes[]`); the bot renders it as Telegram MarkdownV2 with
   the mistakes bolded and grouped into five fixed categories.
2. **Remember.** Every mistake is written to D1 with its category, original fragment,
   correction and explanation.
3. **Review.** A cron trigger builds a quiz from the last 7 days of *your* mistakes,
   sends it, and grades your `A`/`B`/`C` replies.

## How it is evaluated

The correction prompt is tested against 30 hand-labelled cases (24 with known errors,
6 clean texts that must come back empty). `pnpm eval` runs them against the real API.

| Metric (`claude-sonnet-4-6`, 2026-12-07, 1 run) | Result |
| --- | --- |
| Recall of labelled errors | 100% |
| False positives on clean texts | 0% |
| Correct category, when the error was found | 86.2% |
| Replies with a valid category on every mistake | 90% |
| Calls that failed or returned unparseable JSON | 0% |
| Median latency | 1.7 s |

The eval already paid for itself: it caught the model omitting `category` in 3 of 30
replies, the same failure seen in production on 2026-09-14. The bot maps such rows to a
visible `Uncategorized` placeholder instead of dropping them silently.

```bash
pnpm eval                                   # default model
pnpm eval -- --model <id> --runs 3          # compare models / measure variance
```

## Reliability decisions

- **Webhook authentication.** Telegram sends a shared secret in a header; the Worker
  rejects any request without the exact value.
- **Idempotent processing.** Telegram retries deliveries. The Worker claims each
  `update_id` in D1 before doing any work, and releases the claim if processing fails,
  so retries never produce duplicate replies and failures stay retryable.
- **Fast acknowledgement.** The Worker answers Telegram immediately and finishes the
  Claude and Telegram calls in `ctx.waitUntil`.
- **Never lose a mistake to a display limit.** The reply shows at most 3 per category;
  the database receives all of them, because the quiz needs the full set.
- **Formatting that cannot nest.** Telegram's MarkdownV2 rejects malformed bold with an
  opaque 400. Overlapping corrected fragments are merged as index ranges before any
  `*` is emitted. `pnpm validate` checks every fixture for unescaped characters and
  unbalanced or nested markers.
- **Secrets stay out of logs.** API errors report only the status code, never the body,
  which can echo request headers.
- **Mark sent only after delivery.** In the German reminder, a mistake is retired only
  after Telegram accepted the message, so a failed send retries the next day.

## A second domain: German

The same architecture drives a German correction flow and a daily reminder that rotates
through every stored mistake before repeating any (a carousel, not a top-N). It uses its
own bot and its own D1 database, written only by the `/deu` skill and read-only from
the Worker. Details in [`german/`](german/).

## Claude Code skills

[`skills/eng`](skills/eng) and [`skills/deu`](skills/deu) are Claude Code skills that
correct text on demand and log each mistake to the same D1 databases the bot uses, so
the bot and the chat assistant share one history.

## Run it

```bash
pnpm install
cp .env.example .env        # TELEGRAM_BOT_TOKEN, ANTHROPIC_API_KEY
pnpm start                  # local long polling, no deploy needed
pnpm dev:mock               # real bot, canned feedback, zero API cost
pnpm preview --all          # render replies in the terminal
pnpm validate               # MarkdownV2 check, must stay 10/10
pnpm eval                   # score the prompt against the labelled cases
```

Deployment, secrets, monitoring and D1 queries: see [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## Layout

```
index.js        local polling entry point
worker.js       production entry: webhook auth, dedup, scheduled() dispatch
src/            feedback, quiz, reply formatting, Telegram client, D1 storage
german/         German migrations, reminder module, Claude Project instructions
skills/         Claude Code skills (eng, deu)
evals/          labelled cases; results are gitignored
fixtures/       one JSON per reply shape, used by preview and validate
scripts/        preview, validate, eval, mistakes, quiz, set-webhook
migrations/     D1 schema
```

## Roadmap

Next, in order (full list in [`TASKS.md`](TASKS.md) § 7):

1. **n8n integration.** A workflow that sends a weekly summary of mistakes from D1 to
   email or Google Sheets, and alerts me when the Worker fails.
2. **Tool-use output.** Replace manual JSON parsing with a `tools` schema that requires
   `category`, then re-run the evals to confirm 100% valid categories.
3. **Cost tracking.** Store tokens and cost per call, and add prompt caching.
4. **Model comparison.** Evals across Sonnet and Haiku, with several runs per model.
5. **CI.** `pnpm validate` on every push.
