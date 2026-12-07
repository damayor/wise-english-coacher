# TASKS

Backlog for the English Feedback Bot. Derived from `CLAUDE.md`.
Order is roughly the order things should be built. Check items off as they land.

Legend: `[ ]` todo · `[~]` in progress · `[x]` done

---

## 0. Housekeeping / known inconsistencies — DONE

- [x] **Fix model ID mismatch.** Settled on `claude-sonnet-4-6` (a valid, current model
      ID — it takes no date suffix). `CLAUDE.md` had `claude-sonnet-5`, which was the
      doc being wrong, not the code. Docs now match the code.
- [x] **Extract the model ID into a constant.** `const MODEL = process.env.MODEL ||
      "claude-sonnet-4-6"` at the top of `index.js`; the request body uses `MODEL`.
      Overridable via `.env` without touching source.
- [x] **Add `TASKS.md` + `README.md` to the repo root.** Both exist. README covers what
      it does, setup, env vars, categories, layout.
- [x] **Verify `.gitignore` covers** `.env`, `error-log.json`, `node_modules/` — already
      did, no change needed.
- [x] **Confirm the lockfile story.** pnpm it is. Only `pnpm-lock.yaml` is present (no
      stray `package-lock.json`); `CLAUDE.md` now says `pnpm install` / `pnpm start`.

---

## 1. Local testing WITHOUT the Claude API  (1.1–1.3 and 1.6 done; 1.4–1.5 pending)

> **Two MarkdownV2 bugs found and fixed (2026-09-03).** `pnpm validate` is now 10/10.
> Both came from the `§§` marker scheme, which § 1.6 replaced with index ranges.
>
> 1. **Overlapping fragments nested the bold** — the one that would have hit in real
>    use. When one `corrected` fragment was a substring of another, bolding
>    `make an effort` then `effort` produced `*make an *effort**` — invalid, and a
>    guaranteed 400 as soon as the model returned two overlapping corrections.
> 2. **`§` in user text corrupted the split** — defensive only; nobody types `§` in
>    an English diary entry outside a legal citation. Fixed for free by the rewrite.
>
> Ordinary special characters (`*`, `_`, backticks, parens, `#`, emoji, accents) were
> always handled correctly — verified, and covered by `fixtures/markdown-hostile.json`.

Goal: be able to iterate on **response formatting, MarkdownV2 escaping, category
grouping and the error log** without spending API calls or opening Telegram.
Everything here runs from the repo with plain `node`.

### 1.1 Make the code testable (refactor first) — DONE

- [x] **Split `index.js` into modules** so logic can be imported without starting the bot:
  - `src/format.js` → `escapeMdV2`, `boldFragmentAccumulating`, `finalizeMarkdown`
  - `src/reply.js` → `buildReply(feedback)`, pulled out of the message handler verbatim
  - `src/feedback.js` → `getFeedback(userText)` + `SYSTEM_PROMPT` + `parseFeedbackJson`
    (the fence-stripping split out so it can be tested without an API key)
  - `src/log.js` → `appendToLog(mistakes, logFile)` — path is now a parameter with the
    same default, so tests can write to a temp file
  - `src/categories.js` → the `CATEGORIES` array
  - `index.js` → only: env check, bot wiring, message handler.
- [x] **Guard the bot startup** — `TelegramBot` is constructed only in `index.js`;
      importing anything under `src/` opens no connection.
- [x] **Stop leaking the API error body.** `getFeedback` used to put the raw response
      body in the thrown error, which `console.error` then printed — `CLAUDE.md` forbids
      the key reaching a log. Now only the status code is included.

### 1.2 Fake / mock provider — DONE

- [x] **Add a fake feedback provider** `src/feedback.fake.js` — same signature and
      return shape as the real one, zero network. Keyword-driven fixture selection
      (`"perfect"` → no-mistakes, `"markdown"` → markdown-hostile, …); for free-form
      text it marks real words from the input, so the bolding path is actually exercised.
      It does **not** correct English — canned findings only.
- [x] **Add a `MOCK_API=true` env flag** — `index.js` picks the provider by dynamic
      import. `pnpm dev:mock` runs the real Telegram bot at zero API cost.
- [x] **Add fixtures in `fixtures/`** — 8 files: `no-mistakes`, `one-per-category`,
      `max-mistakes`, `markdown-hostile`, `unknown-category`, `fragment-not-found`,
      `overlapping-fragments`, `fragment-with-marker`.
- [x] **`scripts/preview.js`** — renders a fixture, all fixtures, a `--text` string or
      a `--file` path. `pnpm preview` with no args lists the fixtures.

### 1.3 Local runner scripts (no Telegram, no API)

- [x] **`scripts/preview.js`** — renders a fixture, `--all`, a `--text` string or a
      `--file` path through `buildReply()` and prints the raw MarkdownV2 to stdout.
- [x] **Add package scripts**: `pnpm preview`, `pnpm dev:mock` (done); `pnpm test:local`
      lands with § 1.4.
- [x] **`scripts/render.js`** — renders the MarkdownV2 roughly as Telegram would
      (bold → ANSI bold, escapes stripped), so wording can be eyeballed without the app.
- [x] **`scripts/validate-md.js`** — asserts the output is *valid* MarkdownV2: reserved
      chars escaped, `*` paired and never nested, no leaked `§` marker. Exits non-zero,
      so it works as a pre-commit / CI check. `pnpm validate`.
- [x] **`scripts/repl.js`** — stdin loop with the fake provider; `/raw`, `/fixtures`,
      `/<name>`, `/quit`. Flags malformed MarkdownV2 inline as you type.
- [x] **Keep the scripts importable** — `render.js` and `validate-md.js` only run their
      CLI under an `import.meta.url === process.argv[1]` guard, so `repl.js` can reuse
      `toTerminal()` and `checkFeedback()` without triggering a run or a `process.exit`.

### 1.4 Assertion tests (still no API)

- [ ] **Adopt `node:test` + `node:assert`** (built into Node, no new dependency,
      no build step — fits the current setup).
- [ ] **`test/format.test.js`** — unit tests for `escapeMdV2`, `boldFragmentAccumulating`
      and `finalizeMarkdown`, including the hostile-characters case.
- [ ] **`test/reply.test.js`** — snapshot-style tests: every fixture in `fixtures/`
      produces the expected reply string. Store expected output in `test/__snapshots__/`.
- [ ] **`test/log.test.js`** — `appendToLog` on a temp file: creates the file if absent,
      appends without dropping earlier entries, survives a corrupted/invalid JSON file.
- [ ] **`test/parse.test.js`** — the JSON-cleanup logic in `getFeedback` (the
      ` ```json ` fence stripping) against: clean JSON, fenced JSON, JSON with a
      preamble sentence, and truncated/invalid JSON (must fail loudly, not silently).
- [ ] **Wire `pnpm test`** to `node --test`.

### 1.5 Offline end-to-end

- [ ] **Stub the Telegram transport** — a `FakeBot` with `sendMessage` /
      `sendChatAction` that records calls instead of hitting the network, so the whole
      `bot.on("message")` handler can be exercised offline.
- [ ] **`test/e2e.test.js`** — feed a message through the handler with the fake provider
      + `FakeBot`, and assert: one message sent, `parse_mode: "MarkdownV2"`, and the
      log file got the right number of entries.
- [ ] **Error-path test** — provider throws → user gets the "⚠️ Something went wrong"
      message and nothing is written to the log.
- [ ] **Secret-leak test** — force an API error containing the key and assert the string
      sent to the user (and the console output) never contains it. `CLAUDE.md` requires
      the token/key never be logged. (The leak itself was fixed in § 1.1 — `getFeedback`
      no longer puts the response body in the error; this test locks that in.)

### 1.6 Fix the two MarkdownV2 bugs the fixtures exposed — DONE

- [x] **Replaced the marker scheme with index ranges.** `src/format.js` now exposes
      `findFragmentRange`, `mergeRanges` and `buildBoldedText`: fragments are located
      as `[start, end)` ranges, overlapping ranges are merged, then the string is
      built in one pass, escaping as it goes. `boldFragmentAccumulating` and
      `finalizeMarkdown` are gone, and with them the `§§` marker.
- [x] **Overlapping fragments merge into one bold run** instead of nesting.
      Identical repeated fragments collapse to a single range too.
- [x] **`§` is ordinary text now** — no marker left to collide with.
- [x] **`pnpm validate` is green: 10/10.** Also spot-checked against realistic diary
      entries with three deliberate overlaps.

### 1.7 Category assignment and provider output — DONE

- [x] **Keep category grouping working after the September 3 refactor.** The local
      bot now displays mistakes under their actual category instead of collapsing
      valid classifications into one heading.
- [x] **Strengthen the Claude contract.** The system prompt requires exactly one of
      the five known categories and explicitly forbids `Other` or a missing category.
- [x] **Normalize harmless label variations** such as `grammar & prepositions`
      before grouping, while preserving unexpected values for diagnosis instead of
      silently guessing a category.
- [x] **Verify locally with the real Telegram path.** Category divisions were tested
      successfully on 2026-09-06; the MarkdownV2 fixture suite remains 10/10.

---

## Goal: bot running with the laptop off, plus a daily quiz at noon

The remaining larger feature is a scheduled noon quiz over the last 24h. The bot
deployment path is now implemented, while the quiz still needs richer storage
queries and a scheduler.

Do **not** write the quiz against `error-log.json`: production mistakes now go to
D1, and the quiz must use the same durable store.

### Hosting decision (settled 2026-09-08): Cloudflare Workers + webhook

The host is **Cloudflare Workers with a webhook and D1**. Telegram delivers updates
to the Worker, so there is no permanent process to keep alive and nothing to pay for
while the bot is idle. This section is closed — do not reopen the comparison without
a new reason.

Why the alternatives were dropped:

- **An always-on host (Fly.io) — removed from the repo.** Long polling needs a
      process running 24/7, which on Fly means `auto_stop_machines = 'off'` and a
      `shared-cpu-1x`/1GB machine at roughly $5.92/month for a bot that works seconds
      per day. Fly's permanent free tier ended for organizations created after
      2024-10-07; what remains is a 2-VM-hour / 7-day trial. The app was destroyed and
      all Fly and Docker files (`fly.toml`, `Dockerfile`, `.dockerignore`, the
      `fly-deploy.yml` workflow, `@flydotio/dockerfile`) were deleted.
- **Python migration.** Rejected: it buys nothing here and pushes the bot off the
      free path. Python on Workers runs on Pyodide with worse cold starts and a reduced
      package ecosystem, and any other host reintroduces the always-on cost. The risky
      logic is the MarkdownV2 range-bolding, which would have to be rewritten and
      revalidated from scratch. If the spaced-repetition work later wants pandas or
      notebooks, read D1 from a separate Python script — the bot need not share its
      language.

Cost ceiling on the chosen path: the Workers free plan has no overage billing. Past
the limits (100k requests/day, 10ms CPU per invocation, D1 5M row reads and 100k row
writes/day) requests are rejected and queries fail — no invoice appears, and no card
is on file. Expected usage is a few dozen requests a day. The waiting time on the
Claude API call is I/O, not CPU, so the 10ms CPU budget is not a concern.

- [ ] **Validate the webhook path with a 24-hour reliability test** — messages must
                  still be received after idle time, Claude responses must complete, and Telegram
                  retries or duplicate updates must not create confusing replies or duplicate log
                  entries. The `processed_updates` dedup table is what this test exercises.

---

## 2. Storage that survives a deploy  ← START HERE, blocks everything else

`error-log.json` is a local file. Cloudflare Workers has an ephemeral filesystem:
after deploy the file is gone on every cold start, and with it the quiz's source
data. This has to move first.

- [ ] **Define the storage interface** in `src/storage/index.js` — three operations
      are enough for both the bot and the quiz:
      `saveMistakes(mistakes, {chatId, at})`,
      `getMistakesSince(timestamp, {chatId})`,
      `getRecentEntries(limit, {chatId})`.
      Everything else (the JSON file, KV, D1) becomes an implementation of this.
- [ ] **Move the current file logic behind it** — `src/storage/file.js`, wrapping
      what `src/log.js` already does. `index.js` stops importing `appendToLog`
      directly and takes a storage object instead.
- [ ] **Add an in-memory implementation** (`src/storage/memory.js`) so tests and the
      fake provider never touch the disk.
- [x] **Pick D1 over KV.** The quiz needs "every mistake since a timestamp,
      optionally by category" — that's a query, and KV only does key lookups.
      Doing it in KV means reading a whole blob and filtering in memory, which
      stops working once the log is a few months old.
- [x] **Write the initial D1 schema.** `migrations/0001_initial.sql` creates the
      `mistakes(id, chat_id, category, original, corrected, explanation, created_at)`.
      Index on `(chat_id, created_at)` — that's the only access pattern.
- [x] **`src/storage/d1.js`** implements mistake writes and update deduplication.
- [ ] **One-off migration script** to push the existing `error-log.json` into D1,
      so the history from local testing isn't lost.
- [ ] **Test both implementations against the same test suite** — same assertions,
      two backends. That's the point of the interface.

## 3. Deploy: Cloudflare Workers — so the laptop can be off

- [x] **Verify `node-telegram-bot-api` does NOT run on Workers.** The Worker bundle
      uses only platform `fetch` and does not import the polling library.
- [x] **Write `src/telegram.js`** — a tiny client over `fetch` with `sendMessage`
      and `sendChatAction`. Quiz callback methods can be added with the quiz feature.
- [x] **Switch polling → webhook.** Workers can't long-poll: no process stays alive.
      The Worker's `fetch` handler receives Telegram's POST directly.
- [x] **Set a webhook secret** (`secret_token` on `setWebhook`, checked against the
      `X-Telegram-Bot-Api-Secret-Token` header on every request). Without it the
      endpoint is public and anyone can forge updates.
- [x] **`wrangler.toml`** — D1 binding and `compatibility_date` are configured.
- [x] **Secrets via `wrangler secret put`**, never in the repo: `TELEGRAM_BOT_TOKEN`,
      `ANTHROPIC_API_KEY`, `TELEGRAM_WEBHOOK_SECRET`.
- [x] **Keep the local path working** — `pnpm start` with polling for development,
      the Worker for production. Both should import the same `src/` handler so
      behaviour can't drift.
- [x] **Check the Anthropic call fits the free tier.** Workers bills CPU time, not
      wall-clock, so waiting on the API is free — but confirm the request doesn't
      exceed the subrequest/duration limits.
- [ ] **Deploy and verify** end to end: send a message, get feedback, confirm the
      mistake landed in D1.

## 4. Weekly quiz via Telegram (Tue/Fri, cron-driven) — first slice DONE

A scheduled quiz over the mistakes from the last 7 days, answered by replying
A/B/C as a plain text message.

- [x] **Cron Trigger Tue/Fri 18:00 Europe/Berlin** in `wrangler.toml` (`0 16 * * 2,5`,
      UTC). Cron runs in UTC and does not shift for DST — the hour needs a manual
      bump (16 ↔ 17) twice a year; see the comment above `[triggers]`.
- [x] **`scheduled()` handler** in `worker.js`, separate from `fetch()`.
- [x] **Query the last 7 days**: `storage.getMistakesSince(now - 7d, {chatId})` in
      `src/storage/d1.js`.
- [x] **Generate the questions.** `src/quiz.js` — `generateQuiz(mistakes, {apiKey,
      model, questionCount})`, same raw-fetch/JSON-parse approach as
      `src/feedback.js`. Question count is configurable via `QUIZ_QUESTION_COUNT`
      (`wrangler.toml` `[vars]`, `.env`/`.dev.vars` locally), clamped to 5-10.
- [x] **Send as plain text, answered by typing A/B/C** — `formatQuestion()` in
      `src/quiz.js` renders one question at a time; `src/handle-quiz-answer.js`
      grades the reply against the active quiz in D1 and advances to the next
      question or a final score line.
- [x] **Store the quiz and each answer** — the `quizzes` table
      (`migrations/0002_quizzes.sql`): one active quiz per chat, `current_index`
      and `correct_count` track progress, `status` flips to `done` at the end.
- [x] **Empty-window case**: no mistakes in 7 days → `scheduled()` returns
      silently, no message sent.
- [x] **Fixed recipient**: `QUIZ_CHAT_ID` (Cloudflare secret) — single-user bot,
      no need to enumerate chat_ids yet.
- [ ] **Switch to an inline keyboard** (`reply_markup.inline_keyboard`, one button
      per option, `callback_data` with the question id) instead of typed A/B/C —
      real usability improvement, deferred for now (2026-09-15) in favor of
      shipping the plain-text flow first.
- [ ] **Local test without waiting for Tue/Fri** — a manual trigger command, plus
      `wrangler dev --test-scheduled` to fire the cron on demand.
- [ ] **Fixture + offline test** for the generator: a canned set of mistakes in,
      questions out, no API call.
- [ ] **Daily variant / noon schedule** — this slice covers only the twice-weekly
      cadence; a daily quiz over 24h would reuse the same pieces with a shorter
      window and its own cron entry.

## 5. Weekly review (after the daily quiz works)

- [ ] Broader review across the last 7 days.
- [ ] Prioritise categories where mistakes repeat — that's the actual signal about
      what isn't sticking.
- [ ] `/weekly` command plus a second cron trigger.
- [ ] Local test with a multi-day fixture log.

---

## 6. Considered: split English/German into two separate Node.js projects

Raised 2026-09-25 after adding the twice-daily German reminder split (§ CLAUDE.md
"The German reminder sends twice a day from one model call"). Not started — recorded
here so the tradeoff isn't re-derived from scratch later.

The mixing today: one `wrangler.toml`/`worker.js` dispatches both languages by
`event.cron`, `german/` imports `src/telegram.js` from the English side, and
both bots' crons and D1 bindings live in the same deploy. CLAUDE.md already fences
this off (`german/` owns its own migrations/scripts, `src/` may never import
from it) — the open question is whether that fence is enough or whether the two
should be fully separate deployables.

- [ ] **Decide the split boundary** — two Workers (two `wrangler.toml`, two deploys,
      two webhooks) vs. two npm packages in a monorepo still deployed as one Worker.
      A full split doubles deploy/secret-management overhead for a personal PoC;
      weigh that against how much the shared `worker.js` dispatch is actually
      costing in confusion.
- [ ] **If splitting for real**: `src/telegram.js` needs to be duplicated or
      published as a shared package, since `german/` currently reaches
      into `src/` and the constraint is nothing may import the other direction.
- [ ] **Migrate cron ownership** — each project would own its own
      `[triggers] crons` instead of `worker.js` dispatching on `event.cron`.
- [ ] **Re-verify the two-database rule still holds** post-split: `DB_DE` must
      stay written only by the `/deu` skill, never by the English project.

---

## Notes

- Categories are fixed: `Spelling`, `Grammar and Prepositions`, `Vocabulary`,
  `Collocations or Verb patterns`, `Register`. Changing them means updating
  `CATEGORIES` and `CATEGORY_ABBREVIATIONS` in `src/categories.js` **and** the
  system prompt in `src/feedback.js` together.
- Small, incremental commits — personal PoC, not a team repo.
- `error-log.json` grows unbounded and has no concurrency guard. Fine for one user
  typing by hand; § 2 retires it anyway.

---

## 7. README for the freelance AI-engineer pitch (draft: `README.draft.md`)

Context: the README is the portfolio piece for automation / AI-agent job posts
(APIs, webhooks, n8n/Make/Zapier, LLM agents, "examples you can show").
`README.draft.md` contains only what is already true. Each item below is a section
the draft is missing, or a claim it cannot make yet. Finish the work, then add the
section and move `README.draft.md` over `README.md`.

- [ ] **Move the current README to `docs/OPERATIONS.md`** (deploy, secrets, monitoring,
      D1 queries). The draft already links to it.
- [ ] **Demo.** GIF or screenshots of a real correction and a quiz, placed under the
      title. Decide whether to publish the bot's `@handle`.
- [ ] **Fix the empty-category bug with tool use.** Replace manual JSON parsing with a
      `tools` schema that requires `category`, plus one retry on validation failure.
      Re-run `pnpm eval`; target 100% valid categories. Then rewrite the paragraph in
      "How it is evaluated" that describes the bug.
- [ ] **Stronger eval numbers.** Run `pnpm eval -- --runs 3` and report the spread, not
      one run. Add a model comparison table (Sonnet vs Haiku: quality, latency, cost).
      Grow the cases past 30, with more Register and C&VP examples.
- [ ] **Cost and token tracking.** `getFeedback` does not return `usage`. Return it,
      store tokens and cost per call, and report cost per entry in the README.
- [ ] **Prompt caching** on the system prompt, with before/after cost in the README.
- [ ] **n8n workflow** (the job posts ask for it by name). Candidate: weekly mistakes
      summary from D1 to email or Google Sheets, or a Slack alert when the Worker
      fails. Export the workflow JSON to `integrations/n8n/` and add a README section.
- [ ] **Monitoring and alerting section.** Today there is only `wrangler tail` and the
      dashboard. Add failure alerts (n8n or a Telegram message to the owner), and
      document what is watched.
- [ ] **CI.** GitHub Action running `pnpm validate` on each push. Evals stay manual
      (they cost money) but document how to run them.
- [ ] **Tests.** `node:test` assertions for `src/` (see § 1.4–1.5). The README can only
      say "tested" once these exist.
- [ ] **Repo hygiene before sharing the link.** Check the git history for personal
      writing samples (`error-log.json`), personal emails and chat IDs; decide whether
      `TASKS.md` stays public.
- [ ] **Resume the German reminder** (paused in `wrangler.toml`, 2026-12-07), or state
      in the README that it is paused, so the "second domain" section is accurate.
