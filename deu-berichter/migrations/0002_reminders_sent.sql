-- Carousel state for the daily 20:00 reminder: one row per mistake actually
-- delivered to Telegram. The reminder excludes anything already in the current
-- cycle, so every mistake is shown once before any is repeated.
--
-- `cycle` starts at 1 and increments when every eligible mistake has been sent.
-- Rows are kept across cycles, so "what did you send me last week?" stays
-- answerable and a future spaced-repetition feature can read the history.
CREATE TABLE IF NOT EXISTS reminders_sent (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mistake_id INTEGER NOT NULL,
  chat_id TEXT NOT NULL,
  cycle INTEGER NOT NULL DEFAULT 1,
  sent_at TEXT NOT NULL,
  FOREIGN KEY (mistake_id) REFERENCES mistakes_de (id)
);

-- The hot query: "which mistakes has this chat already seen in this cycle?"
CREATE INDEX IF NOT EXISTS reminders_sent_chat_cycle_idx
  ON reminders_sent (chat_id, cycle, mistake_id);
