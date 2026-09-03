// Render a reply roughly the way Telegram would: bold becomes terminal bold and
// the backslash escapes are removed, so the message can be eyeballed for wording
// instead of for escaping. Use scripts/validate-md.js to check the escaping itself.
//
//   node scripts/render.js one-per-category
//   node scripts/render.js --all
//   node scripts/render.js --text "I have 25 years"

import { buildReply } from "../src/reply.js";
import { getFeedback, loadFixture, listFixtures } from "../src/feedback.fake.js";

const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

// MarkdownV2 → terminal. Unescapes \x, then turns *...* into ANSI bold and
// _..._ into dim. Deliberately simple: this is a preview, not a parser.
export function toTerminal(markdown) {
  return markdown
    .replace(/\*([^*]+)\*/g, `${BOLD}$1${RESET}`)
    .replace(/_([^_]+)_/g, `${DIM}$1${RESET}`)
    .replace(/\\(.)/g, "$1");
}

function frame(title, body) {
  const line = "─".repeat(60);
  return `\n${DIM}${line}${RESET}\n${title}\n${DIM}${line}${RESET}\n${body}`;
}

async function main() {
  const [flag, value] = process.argv.slice(2);

  if (!flag) {
    const fixtures = await listFixtures();
    console.log('Usage: node scripts/render.js <fixture|--all|--text "...">\n');
    console.log("Available fixtures:");
    fixtures.forEach((f) => console.log(`  ${f.replace(/\.json$/, "")}`));
  } else if (flag === "--all") {
    for (const file of await listFixtures()) {
      const name = file.replace(/\.json$/, "");
      console.log(frame(name, toTerminal(buildReply(await loadFixture(name)))));
    }
  } else if (flag === "--text") {
    if (!value) {
      console.error('--text needs a string: --text "your sentence"');
      process.exit(1);
    }
    console.log(
      frame("your text", toTerminal(buildReply(await getFeedback(value))))
    );
  } else {
    const name = flag.replace(/\.json$/, "");
    console.log(frame(name, toTerminal(buildReply(await loadFixture(name)))));
  }
}

// Only run the CLI when executed directly — scripts/repl.js imports toTerminal.
if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
