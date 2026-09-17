import { execFileSync } from "node:child_process";

// Reads the production D1 database and prints the mistake history in a readable
// form. Wrangler's own table output is lost when it runs through pnpm, so this
// asks for --json and formats the rows here.

const QUERIES = {
  today: {
    description: "mistakes logged today",
    sql: `SELECT category, original, corrected, explanation, created_at
          FROM mistakes WHERE date(created_at) = date('now') ORDER BY id`,
  },
  recent: {
    description: "the last 30 mistakes, newest first",
    sql: `SELECT category, original, corrected, explanation, created_at
          FROM mistakes ORDER BY id DESC LIMIT 30`,
  },
  week: {
    description: "mistakes from the last 7 days",
    sql: `SELECT category, original, corrected, explanation, created_at
          FROM mistakes WHERE created_at > datetime('now', '-7 days') ORDER BY id`,
  },
};

function runQuery(sql) {
  const output = execFileSync(
    "npx",
    [
      "wrangler",
      "d1",
      "execute",
      "eng-feedback-bot",
      "--remote",
      "--json",
      "--command",
      sql.replace(/\s+/g, " ").trim(),
    ],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }
  );

  // Wrangler prints a banner before the JSON array; skip to the first bracket.
  const start = output.indexOf("[");
  if (start === -1) throw new Error("No JSON found in the wrangler output");
  return JSON.parse(output.slice(start))[0]?.results ?? [];
}

function printStats() {
  const rows = runQuery(
    `SELECT category, COUNT(*) AS n FROM mistakes
     GROUP BY category ORDER BY n DESC`
  );
  const total = rows.reduce((sum, row) => sum + row.n, 0);
  if (!total) {
    console.log("No mistakes logged yet.");
    return;
  }

  console.log(`\n${total} mistakes logged, by category:\n`);
  const width = Math.max(...rows.map((row) => row.category.length));
  for (const { category, n } of rows) {
    const share = Math.round((n / total) * 100);
    const bar = "█".repeat(Math.max(1, Math.round(n / total * 24)));
    console.log(`  ${category.padEnd(width)}  ${String(n).padStart(4)}  ${String(share).padStart(3)}%  ${bar}`);
  }
  console.log();
}

function printMistakes(name) {
  const { sql, description } = QUERIES[name];
  const rows = runQuery(sql);
  if (!rows.length) {
    console.log(`\nNothing found — no ${description}.\n`);
    return;
  }

  console.log(`\n${rows.length} ${rows.length === 1 ? "mistake" : "mistakes"} — ${description}:\n`);

  let currentDay = null;
  for (const row of rows) {
    const day = (row.created_at || "").slice(0, 10);
    if (day !== currentDay) {
      currentDay = day;
      console.log(`── ${day} ${"─".repeat(48)}`);
    }
    console.log(`  [${row.category}]`);
    console.log(`    ✗ ${row.original}`);
    console.log(`    ✓ ${row.corrected}`);
    if (row.explanation) console.log(`    → ${row.explanation}`);
    console.log();
  }
}

const target = process.argv[2] || "recent";

if (target === "stats") {
  printStats();
} else if (QUERIES[target]) {
  printMistakes(target);
} else {
  console.error(
    `Unknown view "${target}". Available: ${Object.keys(QUERIES).join(", ")}, stats`
  );
  process.exit(1);
}
