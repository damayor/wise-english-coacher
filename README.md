# English Feedback Bot

A Telegram bot for daily English practice. You send a short diary entry in English,
the bot corrects it with the Claude API and replies with the mistakes bolded and
grouped by category. Every mistake is logged locally so it can feed spaced-repetition
mini-tests later.

## Requirements

- Node.js 18+ (uses the built-in global `fetch`)
- [pnpm](https://pnpm.io/) — the package manager for this repo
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

`.env` and `error-log.json` are gitignored — the log may contain personal writing.

## Error categories

Feedback is grouped into four fixed categories, shown abbreviated in the reply:

| Abbrev. | Category |
| --- | --- |
| `G&P` | Grammar and Prepositions |
| `V` | Vocabulary |
| `C&VP` | Collocations or Verb patterns |
| `R` | Register |

At most **2 mistakes per category** are shown; any extra are summarised as a
"+N more in this category" line. Every mistake still reaches `error-log.json` —
the cap trims the message, not the record, since the planned mini-tests need the
full set. An entry with no mistakes gets a high five instead of a list.

Changing the categories means updating `CATEGORIES` and `CATEGORY_ABBREVIATIONS` in
`src/categories.js` **and** the system prompt in `src/feedback.js`, or the grouping
in the reply breaks.

## Project layout

```
index.js              bot wiring and the message handler only
src/
  feedback.js         the Anthropic call + system prompt + JSON parsing
  feedback.fake.js    canned replacement for it — no network
  reply.js            buildReply(feedback) → the MarkdownV2 string
  format.js           MarkdownV2 escaping and bold markers
  log.js              appendToLog(mistakes)
  categories.js       the four fixed categories
scripts/preview.js    render replies in the terminal
fixtures/             one JSON file per interesting feedback shape
```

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
leaks. It exits non-zero, so it works as a pre-commit hook. **It currently fails on
two fixtures — those are real known bugs, see `TASKS.md` § 1.6.**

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
