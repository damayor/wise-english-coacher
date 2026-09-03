// A Telegram-free chat simulator: type a sentence, see the reply the bot would
// send. Uses the fake provider, so it costs nothing and needs no API key.
//
//   node scripts/repl.js           # rendered like Telegram shows it
//   node scripts/repl.js --raw     # raw MarkdownV2, escapes and all
//
// Commands inside the REPL: /raw toggles the view, /fixtures lists them,
// /<fixture-name> renders one, /quit exits.

import readline from "readline/promises";
import { stdin, stdout } from "process";

import { buildReply } from "../src/reply.js";
import { getFeedback, loadFixture, listFixtures } from "../src/feedback.fake.js";
import { toTerminal } from "./render.js";
import { checkFeedback } from "./validate-md.js";

let raw = process.argv.includes("--raw");

const rl = readline.createInterface({ input: stdin, output: stdout });
const fixtures = (await listFixtures()).map((f) => f.replace(/\.json$/, ""));

function show(feedback) {
  const markdown = buildReply(feedback);
  console.log("");
  console.log(raw ? markdown : toTerminal(markdown));

  // Surface malformed output right here — this is the failure Telegram would
  // reject with an opaque 400.
  const errors = checkFeedback(feedback);
  if (errors.length > 0) {
    console.log(
      `\n\x1b[31m⚠️  ${errors.length} MarkdownV2 problem(s): ${errors[0].reason}\x1b[0m`
    );
  }
  console.log("");
}

console.log("Fake English feedback bot — no API calls, no Telegram.");
console.log("Type a sentence, or /help for commands. Ctrl+C to quit.\n");

while (true) {
  let line;
  try {
    line = (await rl.question("> ")).trim();
  } catch {
    break; // Ctrl+C / Ctrl+D
  }

  if (!line) continue;

  if (line === "/quit" || line === "/exit") break;

  if (line === "/help") {
    console.log("  /raw        toggle raw MarkdownV2 vs rendered");
    console.log("  /fixtures   list available fixtures");
    console.log("  /<name>     render that fixture");
    console.log("  /quit       exit\n");
    continue;
  }

  if (line === "/raw") {
    raw = !raw;
    console.log(`  raw mode ${raw ? "on" : "off"}\n`);
    continue;
  }

  if (line === "/fixtures") {
    fixtures.forEach((f) => console.log(`  ${f}`));
    console.log("");
    continue;
  }

  if (line.startsWith("/")) {
    const name = line.slice(1);
    if (!fixtures.includes(name)) {
      console.log(`  unknown command or fixture: ${name}\n`);
      continue;
    }
    show(await loadFixture(name));
    continue;
  }

  show(await getFeedback(line));
}

rl.close();
console.log("bye 👋");
