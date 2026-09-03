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

## 1. Local testing WITHOUT the Claude API  ← priority

> **Two MarkdownV2 bugs found and fixed (2026-09-03).** `pnpm validate` is now 9/9.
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
- [x] **`pnpm validate` is green: 9/9.** Also spot-checked against realistic diary
      entries with three deliberate overlaps.

---

## 2. Feature: daily mini-test

- [ ] Read the day's entries from `error-log.json` (filter by `timestamp`).
- [ ] Generate 1–2 multiple-choice questions from those mistakes.
- [ ] `/test` command in Telegram to trigger it on demand.
- [ ] Handle the answer (inline keyboard) and reply right/wrong with the explanation.
- [ ] Fixture + local test for the question generator using a canned `error-log.json`
      (no API — a fixture log in, questions out).
- [ ] Empty-day case: no mistakes logged today → a friendly message, not a crash.

## 3. Feature: weekly mini-test

- [ ] Broader review across the last 7 days of the log.
- [ ] Prioritize categories where mistakes repeat.
- [ ] `/weekly` command.
- [ ] Local test with a multi-day fixture log.

## 4. Storage migration (blocks deploy)

- [ ] **Abstract storage behind an interface** (`saveMistakes`, `getMistakesSince`) so
      the JSON file is just one implementation. Do this *before* deploying — the flat
      file will not survive a serverless filesystem.
- [ ] Add an in-memory implementation for tests.
- [ ] Choose KV vs D1 (D1 if the mini-tests need queries by date/category).
- [ ] Write the migration for the existing local `error-log.json`.

## 5. Deploy: Cloudflare Workers

- [ ] Switch from long polling to a **webhook** (`setWebhook`) — polling does not
      survive a Workers deploy.
- [ ] `wrangler.toml` + secrets via `wrangler secret put` (never in the repo).
- [ ] Replace `node-telegram-bot-api` calls with plain `fetch` to the Telegram Bot API
      if the library does not run on the Workers runtime — **verify this early**, it can
      force a rewrite of the transport layer.
- [ ] Cron Triggers for the daily + weekly tests.
- [ ] Keep a local dev path working (`pnpm start` with polling, or `wrangler dev`).

---

## Notes

- Categories are fixed: `Vocabulary`, `Grammar and Prepositions`,
  `Collocations or Verb patterns`, `Register`. Changing them means updating the
  system prompt **and** the `CATEGORIES` array together.
- Small, incremental commits — personal PoC, not a team repo.
