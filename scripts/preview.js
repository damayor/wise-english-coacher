// Print the bot's reply for a fixture or an arbitrary sentence, without calling
// the Claude API and without opening Telegram.
//
//   node scripts/preview.js                            # list the fixtures
//   node scripts/preview.js one-per-category           # render one fixture
//   node scripts/preview.js --all                      # render every fixture
//   node scripts/preview.js --text "I have 25 years"   # render your own text
//   node scripts/preview.js --file entry.txt           # render a text file
//
// Output is the raw MarkdownV2 string that would be sent to Telegram, so the
// backslash escapes are expected — that is exactly what gets checked here.

import fs from "fs/promises";
import { buildReply } from "../src/reply.js";
import { getFeedback, loadFixture, listFixtures } from "../src/feedback.fake.js";

const args = process.argv.slice(2);

function separator(title) {
  return `\n${"─".repeat(60)}\n${title}\n${"─".repeat(60)}`;
}

async function renderFixture(name) {
  const feedback = await loadFixture(name);
  console.log(separator(name));
  console.log(buildReply(feedback));
}

const [flag, value] = args;

if (args.length === 0) {
  const fixtures = await listFixtures();
  console.log("Usage: node scripts/preview.js <fixture|--all|--text|--file>\n");
  console.log("Available fixtures:");
  fixtures.forEach((f) => console.log(`  ${f.replace(/\.json$/, "")}`));
} else if (flag === "--all") {
  for (const file of await listFixtures()) {
    await renderFixture(file.replace(/\.json$/, ""));
  }
} else if (flag === "--text") {
  if (!value) {
    console.error("--text needs a string: --text \"your sentence\"");
    process.exit(1);
  }
  console.log(separator("your text (fake provider)"));
  console.log(buildReply(await getFeedback(value)));
} else if (flag === "--file") {
  if (!value) {
    console.error("--file needs a path: --file entry.txt");
    process.exit(1);
  }
  const text = await fs.readFile(value, "utf-8");
  console.log(separator(value));
  console.log(buildReply(await getFeedback(text.trim())));
} else {
  await renderFixture(flag.replace(/\.json$/, ""));
}
