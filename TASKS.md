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

The two remaining wants are **deploy** (so the PC can be off) and a **scheduled
noon quiz** over the last 24h. They are one project, not two: the quiz needs a
scheduler that only exists once deployed, and it needs a store that survives a
serverless restart. Hence the order below — § 2 unblocks § 3, which unblocks § 4.

Do **not** start § 3 before § 2 is done: writing the quiz against `error-log.json`
means writing it twice.

### Hosting decision note (2026-09-06)

Finding a service that is genuinely free, keeps a Telegram bot available, and can
reliably reach the Claude API is harder than it first appears. Free tiers often
sleep, impose monthly limits, require a card, or do not provide a process that is
always ready to receive messages. “Free” therefore needs to be verified against
actual uptime, limits, cold starts, and API/network support before choosing the
host.

Open alternatives to evaluate:

- **Cloudflare Workers + webhook:** still the most natural serverless option for
      a bot that must run with the laptop off. Telegram sends updates to the Worker,
      so there is no permanent process to keep alive. This requires replacing
      `node-telegram-bot-api` with Telegram's HTTP API and using D1/KV for persistent
      data. Webhook delivery must be tested carefully: the handler needs to acknowledge
      quickly, process work asynchronously where supported, and handle Telegram retries
      and duplicate updates. This matters especially given the existing concern that
      asynchronous webhook handling with Telegram has not been reliable in practice.
- **A small always-on host:** compare Fly.io, a low-cost VPS, and other providers
      that can run the current Node polling process. Confirm whether the free allowance
      is real and sustainable; Fly.io may still require billing details or incur cost
      outside its allowance.
- **Python migration:** investigate whether a Python Telegram library plus a
      supported always-on host gives better reliability or a more practical free tier.
      Python alone does not solve availability: the chosen host still needs to keep the
      polling process alive, or the implementation must use a webhook. Only migrate if
      the hosting option and Telegram library provide a concrete advantage.

- [ ] **Choose hosting based on a 24-hour reliability test** — messages must still
                  be received after idle time, Claude responses must complete, and restarts or
                  duplicate Telegram updates must not create confusing replies or duplicate log
                  entries.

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
- [ ] **Pick D1 over KV.** The quiz needs "every mistake since a timestamp,
      optionally by category" — that's a query, and KV only does key lookups.
      Doing it in KV means reading a whole blob and filtering in memory, which
      stops working once the log is a few months old.
- [ ] **Write the D1 schema.** One table is enough:
      `mistakes(id, chat_id, category, original, corrected, explanation, created_at)`.
      Index on `(chat_id, created_at)` — that's the only access pattern.
- [ ] **`src/storage/d1.js`** implementing the same interface against D1.
- [ ] **One-off migration script** to push the existing `error-log.json` into D1,
      so the history from local testing isn't lost.
- [ ] **Test both implementations against the same test suite** — same assertions,
      two backends. That's the point of the interface.

## 3. Deploy: Cloudflare Workers — so the laptop can be off

- [ ] **Verify `node-telegram-bot-api` does NOT run on Workers — do this first.**
      It depends on Node built-ins and long polling; both are wrong for Workers.
      Expect to replace it with plain `fetch` calls to `api.telegram.org`. This is
      a transport rewrite, so confirm it before planning the rest of the work.
- [ ] **Write `src/telegram.js`** — a tiny client over `fetch`: `sendMessage`,
      `sendChatAction`, `answerCallbackQuery`, `setWebhook`. This is also what
      lets the same handler code run locally and on Workers.
- [ ] **Switch polling → webhook.** Workers can't long-poll: no process stays alive.
      The Worker's `fetch` handler receives Telegram's POST directly.
- [ ] **Set a webhook secret** (`secret_token` on `setWebhook`, checked against the
      `X-Telegram-Bot-Api-Secret-Token` header on every request). Without it the
      endpoint is public and anyone can forge updates.
- [ ] **`wrangler.toml`** — D1 binding, cron triggers, and `compatibility_date`.
- [ ] **Secrets via `wrangler secret put`**, never in the repo: `TELEGRAM_BOT_TOKEN`,
      `ANTHROPIC_API_KEY`, `TELEGRAM_WEBHOOK_SECRET`.
- [ ] **Keep the local path working** — `pnpm start` with polling for development,
      the Worker for production. Both should import the same `src/` handler so
      behaviour can't drift.
- [ ] **Check the Anthropic call fits the free tier.** Workers bills CPU time, not
      wall-clock, so waiting on the API is free — but confirm the request doesn't
      exceed the subrequest/duration limits.
- [ ] **Deploy and verify** end to end: send a message, get feedback, confirm the
      mistake landed in D1.

## 4. Daily quiz at noon (needs § 2 and § 3)

A scheduled multiple-choice quiz over the mistakes from the last 24 hours.

- [ ] **Cron Trigger at noon** in `wrangler.toml`. **Cron runs in UTC** — pick the
      UTC hour matching noon in your timezone, and remember it shifts with DST.
      Decide whether to accept the shift or store an explicit timezone.
- [ ] **`scheduled()` handler** in the Worker, separate from `fetch()`.
- [ ] **Query the last 24h**: `getMistakesSince(now - 24h)`. Deduplicate — the same
      mistake repeated three times is one question, not three.
- [ ] **Generate the questions.** One Claude call, given the mistakes, returning
      strict JSON: `{questions:[{prompt, options[4], correctIndex, explanation}]}`.
      Reuse the parsing approach from `src/feedback.js`.
      2–3 questions is the right size for a daily prompt; more feels like homework.
- [ ] **Ask the user's own mistake back**, not a generic grammar question — the
      original sentence with a blank, and the distractors drawn from plausible
      wrong forms (ideally their own past errors in that category).
- [ ] **Send with an inline keyboard** (`reply_markup.inline_keyboard`), one button
      per option, `callback_data` carrying the question id and chosen index.
- [ ] **Handle the callback** in the `fetch()` handler: Telegram POSTs a
      `callback_query`. Answer with `answerCallbackQuery` (otherwise the button
      spins), then edit the message to show right/wrong plus the explanation.
- [ ] **Store the quiz and the answer** — a `quizzes` table. Without recording what
      was asked and whether it was right, there's no spaced repetition, just a
      daily quiz that forgets.
- [ ] **Empty-day case**: nothing logged in 24h → either stay silent or send a short
      nudge. Decide which; a bot that messages you daily with "no data" gets muted.
- [ ] **Local test without waiting for noon** — a `/quiz` command that runs the same
      code path on demand, plus `wrangler dev --test-scheduled` to fire the cron.
- [ ] **Fixture + offline test** for the generator: a canned set of mistakes in,
      questions out, no API call.

## 5. Weekly review (after the daily quiz works)

- [ ] Broader review across the last 7 days.
- [ ] Prioritise categories where mistakes repeat — that's the actual signal about
      what isn't sticking.
- [ ] `/weekly` command plus a second cron trigger.
- [ ] Local test with a multi-day fixture log.

---

## Notes

- Categories are fixed: `Spelling`, `Grammar and Prepositions`, `Vocabulary`,
  `Collocations or Verb patterns`, `Register`. Changing them means updating
  `CATEGORIES` and `CATEGORY_ABBREVIATIONS` in `src/categories.js` **and** the
  system prompt in `src/feedback.js` together.
- Small, incremental commits — personal PoC, not a team repo.
- `error-log.json` grows unbounded and has no concurrency guard. Fine for one user
  typing by hand; § 2 retires it anyway.
