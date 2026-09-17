import "dotenv/config";
import { execFileSync } from "node:child_process";
import { generateQuiz, clampQuestionCount } from "../src/quiz.js";

// Builds a mini-test from real mistakes logged in D1 over a given window, using
// the same Anthropic API the bot already calls for feedback (src/feedback.js).
// This is the brainstorm step for the Roadmap's daily/weekly mini-test — not
// wired into Telegram yet, just prints the quiz to the terminal.

const WINDOWS = {
  today: "date(created_at) = date('now')",
  week: "created_at > datetime('now', '-7 days')",
};

function fetchMistakes(days) {
  const sql = `SELECT category, original, corrected, explanation, created_at
               FROM mistakes WHERE ${days} ORDER BY id`.replace(/\s+/g, " ").trim();

  const output = execFileSync(
    "npx",
    ["wrangler", "d1", "execute", "eng-feedback-bot", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }
  );

  const start = output.indexOf("[");
  if (start === -1) throw new Error("No JSON found in the wrangler output");
  return JSON.parse(output.slice(start))[0]?.results ?? [];
}

function printQuiz(questions) {
  if (!questions.length) {
    console.log("\nNo questions generated.\n");
    return;
  }

  console.log(`\n${questions.length} questions:\n`);
  questions.forEach((q, i) => {
    const label = q.type === "fix_the_sentence" ? "Fix the sentence" : "Multiple choice";
    console.log(`${i + 1}. [${q.category}] (${label})`);
    console.log(`   ${q.prompt}`);
    for (const key of ["A", "B", "C"]) {
      console.log(`   ${key}) ${q.options[key]}`);
    }
    console.log(`   ✓ Answer: ${q.answer} — ${q.explanation}`);
    console.log();
  });
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const windowName = args.find((a) => !a.startsWith("--")) || "week";
const countFlagIndex = args.indexOf("--count");
const questionCount = clampQuestionCount(
  countFlagIndex !== -1 ? args[countFlagIndex + 1] : process.env.QUIZ_QUESTION_COUNT
);

if (!WINDOWS[windowName]) {
  console.error(`Unknown window "${windowName}". Available: ${Object.keys(WINDOWS).join(", ")}`);
  process.exit(1);
}

const mistakes = fetchMistakes(WINDOWS[windowName]);
if (!mistakes.length) {
  console.log(`\nNo mistakes found for "${windowName}" — nothing to quiz on.\n`);
  process.exit(0);
}

// --dry-run makes no Anthropic API call: it prints the mistake data so a chat
// model (e.g. Claude Code itself) can generate the quiz by reading this
// output, at zero API cost.
if (dryRun) {
  console.log(`=== MISTAKES (${questionCount} questions requested) ===\n`);
  console.log(JSON.stringify(mistakes, null, 2));
  process.exit(0);
}

console.log(`\nBuilding a ${questionCount}-question quiz from ${mistakes.length} mistakes (${windowName})...`);
const questions = await generateQuiz(mistakes, { questionCount });
printQuiz(questions);
