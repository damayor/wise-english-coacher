import fs from "fs/promises";

const DEFAULT_LOG_FILE = "./error-log.json";

// Append mistakes to the local JSON log, stamped with the current time.
// A missing or corrupted log file is treated as an empty log rather than an error —
// losing a day of history is better than the bot failing to reply.
//
// Placeholder storage: this will NOT survive a serverless deploy (ephemeral
// filesystem). See TASKS.md § 4 for the storage abstraction that replaces it.
export async function appendToLog(mistakes, logFile = DEFAULT_LOG_FILE) {
  let log = [];
  try {
    const raw = await fs.readFile(logFile, "utf-8");
    log = JSON.parse(raw);
  } catch {
    log = [];
  }
  const now = Date.now();
  mistakes.forEach((m) => {
    log.push({ ...m, timestamp: now });
  });
  await fs.writeFile(logFile, JSON.stringify(log, null, 2));
}
