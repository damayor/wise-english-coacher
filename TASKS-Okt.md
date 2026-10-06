# TASKS — October 2026

Carried over from `TASKS.md` (pending items only; done work stays there) plus new
priority 2 items. Legend: `[ ]` todo · `[~]` in progress · `[x]` done

---

## Priority 2 — new

### A. Show the source sentence in the German reminder

The reminder shows only `❌ original → ✅ corrected [explanation]`. For categories where the
meaning depends on context (Vokabeln, Kollokationen & Satzbau, Präpositionen und Verbvalenz),
a bare fragment like `Wanderung → Führung` is hard to learn from. Grammar-type errors
(Grammatik & Zeichensetzung, Orthographie) are readable without it.

Recommendation: **add a nullable `context` column** rather than re-deriving it at send time.
`context` holds **only the single sentence** the mistake appears in (split on sentence-ending
punctuation `.`, `!`, `?`), never the whole paragraph or diary entry.

- [x] **Migration `deu-berichter/migrations/0004_mistakes_context.sql`** —
      `ALTER TABLE mistakes_de ADD COLUMN context TEXT;` (nullable: existing rows have none).
      Apply to the remote `de-berichtigung-db`. This repo does not own that schema's
      runtime path, but the migrations live in `deu-berichter/`.
- [x] **Update the `/deu` skill and `project-instructions.md`** so every INSERT stores the
      sentence containing the mistake in `context`: just that one sentence, as the user
      wrote it (not corrected, not the surrounding paragraph).
- [x] **Reminder query + selection** (`deu-berichter/src/reminder-de.js`) — select `context`
      and pass it to the model/formatter; validate as before (ids only from rows offered).
- [x] **Render rule** — show the context line only for context-dependent categories
      (Vokabeln, Kollokationen & Satzbau, Präpositionen und Verbvalenz) and only when
      `context` is non-null; keep the compact format for the rest. Shown as a `📝` line under the rule.
      The reminder is plain text (no MarkdownV2), so the fragment is not bolded there; the
      ❌ line right above it identifies it. `context`/`category` come from the DB row, not
      from the model's reply. Applied to remote `de-berichtigung-db` on 2026-10-19.
- [ ] **Deploy the Worker** (`wrangler deploy`) and send a `--send` preview once new rows with
      `context` exist. Verified locally with `formatReminder` (with/without context, per category).
- [ ] **Same for English?** Decide whether `mistakes` (English DB) gets the same column;
      the English reply already bolds fragments in the corrected text, so likely not needed
      for the bot — only for the `/eng` skill and the sheet export.
- [ ] **Optional backfill** — old rows have no context; leave null (reminder falls back to
      the compact format) unless a one-off re-derivation is worth the effort.

### B. Export daily errors to an existing Google Sheet

Goal: study the day's mistakes, one block of column pairs per category.

- [ ] **Get the target spreadsheet** (URL/ID) and decide the layout: per category a pair
      `original | corrected` (optionally a third column for `explanation`/`context`),
      one row per mistake, categories side by side (5 pairs for German, 5 for English).
- [ ] **Choose the date handling** — new tab per day (`2026-10-19`) vs. one tab that is
      rewritten daily. Recommendation: a tab per day, so past days stay reviewable.
- [ ] **Choose the trigger** — on demand through Claude (Sheets connector, reading D1 for
      "today's mistakes"), or a cron step in the Worker via the Sheets API (needs a
      service account secret). Start with on-demand; automate only if it sticks.
- [ ] **Export script/skill step** — query `mistakes_de` / `mistakes` since start of day,
      group by category, write the column pairs.
- [ ] **Depends on A** if `context` is to appear in the sheet.

---

## Carried over — pending

### § 1.4 Assertion tests (no API)

- [ ] Adopt `node:test` + `node:assert`; wire `pnpm test` to `node --test`.
- [ ] `test/format.test.js` — `escapeMdV2`, range bolding, hostile characters.
- [ ] `test/reply.test.js` — snapshot per fixture in `fixtures/`.
- [ ] `test/log.test.js` — `appendToLog` on a temp file (create, append, corrupted JSON).
- [ ] `test/parse.test.js` — JSON fence stripping: clean, fenced, preamble, truncated.

### § 1.5 Offline end-to-end

- [ ] `FakeBot` stub for `sendMessage` / `sendChatAction`.
- [ ] `test/e2e.test.js` — one message sent, `parse_mode: "MarkdownV2"`, right log count.
- [ ] Error-path test — provider throws → "⚠️ Something went wrong", nothing logged.
- [ ] Secret-leak test — API error containing the key never reaches user or console.

### Hosting / production verification

- [ ] 24-hour webhook reliability test (idle time, Claude completion, retries, dedup via
      `processed_updates`).
- [ ] Deploy and verify end to end: message → feedback → mistake in D1.

### § 2 Storage interface

- [ ] `src/storage/index.js` interface: `saveMistakes`, `getMistakesSince`, `getRecentEntries`.
- [ ] `src/storage/file.js` wrapping `src/log.js`; `index.js` takes a storage object.
- [ ] `src/storage/memory.js` for tests and the fake provider.
- [ ] One-off migration of `error-log.json` into D1.
- [ ] Run the same test suite against both backends.

### § 4 Weekly quiz

- [ ] Inline keyboard (one button per option, `callback_data` with question id) instead of
      typed A/B/C.
- [ ] Manual trigger + `wrangler dev --test-scheduled` to test without waiting for Tue/Fri.
- [ ] Fixture + offline test for the quiz generator.
- [ ] Daily variant / noon schedule over a 24h window with its own cron entry.

### § 5 Weekly review

- [ ] Broader review across the last 7 days.
- [ ] Prioritise categories where mistakes repeat.
- [ ] `/weekly` command plus a second cron trigger.
- [ ] Local test with a multi-day fixture log.

### § 6 English/German split (considered, not started)

- [ ] Decide the split boundary (two Workers vs. monorepo packages, one Worker).
- [ ] If splitting: duplicate or publish `src/telegram.js` as a shared package.
- [ ] Migrate cron ownership to each project's own `[triggers]`.
- [ ] Re-verify `DB_DE` is written only by the `/deu` skill after any split.

---

## Notes

- Cloudflare crons are UTC; when CET resumes (end of October), bump all three German/English
  cron hours (`0 16 * * 2,5`, `45 10 * * *`, `0 16 * * *`) by one hour.
- Categories are fixed; changing them means updating `src/categories.js` and the system
  prompt in `src/feedback.js` together.
