// Eval harness for the correction prompt. Runs every case in evals/cases.json
// through getFeedback() and scores the result against hand-labelled expectations.
//
//   pnpm eval                          # default model
//   pnpm eval -- --model claude-haiku-5-5 --runs 3
//
// Hits the real API (needs ANTHROPIC_API_KEY); never run from CI without a budget.
import "dotenv/config";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { getFeedback } from "../src/feedback.js";
import { CATEGORIES } from "../src/categories.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const model = flag("model", process.env.MODEL || "claude-sonnet-4-6");
const runs = Number(flag("runs", 1));
const only = flag("only", null);

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
// A reported mistake matches an expected one if their fragments overlap either way.
const overlaps = (a, b) => {
  const [x, y] = [norm(a), norm(b)];
  return x && y && (x.includes(y) || y.includes(x));
};

async function runCase(testCase) {
  const started = Date.now();
  const result = { id: testCase.id, ok: true, error: null };
  try {
    const feedback = await getFeedback(testCase.text, { model });
    const mistakes = feedback.mistakes || [];
    const expected = testCase.expected;

    result.latencyMs = Date.now() - started;
    result.validCategories = mistakes.every((m) => CATEGORIES.includes(m.category));
    result.originalsInText = mistakes.every((m) =>
      norm(testCase.text).includes(norm(m.original)));
    result.withinCap = mistakes.length <= 5;

    result.detected = expected.filter((e) =>
      mistakes.some((m) => overlaps(m.original, e.fragment)));
    result.categoryHits = expected.filter((e) =>
      mistakes.some((m) => overlaps(m.original, e.fragment) && m.category === e.category));
    // Anything reported that matches no expectation. On a clean text this is a
    // hallucinated mistake; on a mistake text it may be a legitimate extra, so
    // only clean cases count against precision.
    result.extras = mistakes.filter((m) =>
      !expected.some((e) => overlaps(m.original, e.fragment)));
    result.expectedCount = expected.length;
    result.clean = expected.length === 0;
  } catch (err) {
    result.ok = false;
    result.error = err.message;
  }
  return result;
}

const cases = JSON.parse(await fs.readFile(path.join(here, "..", "evals", "cases.json"), "utf-8"))
  .filter((c) => !only || c.id.startsWith(only));

console.log(`model=${model} cases=${cases.length} runs=${runs}`);
const all = [];
for (let r = 0; r < runs; r++) {
  // Sequential on purpose: keeps us well under rate limits and the output readable.
  for (const c of cases) {
    const res = await runCase(c);
    all.push(res);
    const tag = !res.ok ? "ERR " : res.detected.length === res.expectedCount && !(res.clean && res.extras.length) ? "ok  " : "MISS";
    console.log(`${tag} ${c.id}${res.ok ? "" : ` — ${res.error}`}${res.ok && res.clean && res.extras.length ? ` — false positive: ${res.extras.map((m) => m.original).join(", ")}` : ""}${res.ok && res.detected.length < res.expectedCount ? ` — missed: ${c.expected.filter((e) => !res.detected.includes(e)).map((e) => e.fragment).join(", ")}` : ""}`);
  }
}

const done = all.filter((r) => r.ok);
const sum = (f) => done.reduce((n, r) => n + f(r), 0);
const expectedTotal = sum((r) => r.expectedCount);
const cleanRuns = done.filter((r) => r.clean);
const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : "n/a");
const latencies = done.map((r) => r.latencyMs).sort((a, b) => a - b);

const summary = {
  model,
  date: new Date().toISOString().slice(0, 10),
  cases: cases.length,
  runs,
  apiOrParseFailures: pct(all.length - done.length, all.length),
  recall: pct(sum((r) => r.detected.length), expectedTotal),
  categoryAccuracy: pct(sum((r) => r.categoryHits.length), sum((r) => r.detected.length)),
  cleanTextFalsePositiveRate: pct(cleanRuns.filter((r) => r.extras.length).length, cleanRuns.length),
  validCategoryRate: pct(done.filter((r) => r.validCategories).length, done.length),
  originalIsSubstringRate: pct(done.filter((r) => r.originalsInText).length, done.length),
  p50LatencyMs: latencies[Math.floor(latencies.length / 2)],
};
console.log("\n" + JSON.stringify(summary, null, 2));

await fs.mkdir(path.join(here, "..", "evals", "results"), { recursive: true });
await fs.writeFile(
  path.join(here, "..", "evals", "results", `${summary.date}-${model}.json`),
  JSON.stringify({ summary, results: all }, null, 2),
);
