-- Holds the second half of the day's selection: the 10:30 run picks 12
-- mistakes in one model call, sends the first 6, and stashes the rest here
-- for the 18:00 run to send without a second call. One row per pending batch
-- (chat_id, cycle) so the afternoon run only has to read and delete it.
CREATE TABLE IF NOT EXISTS reminder_pending (
  chat_id TEXT PRIMARY KEY,
  cycle INTEGER NOT NULL,
  reminders TEXT NOT NULL,
  created_at TEXT NOT NULL
);
