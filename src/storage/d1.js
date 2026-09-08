export function createD1Storage(db) {
  return {
    async claimUpdate(updateId) {
      const result = await db
        .prepare(
          "INSERT OR IGNORE INTO processed_updates (update_id, created_at) VALUES (?, ?)"
        )
        .bind(updateId, new Date().toISOString())
        .run();
      return result.meta?.changes === 1;
    },

    async releaseUpdate(updateId) {
      await db
        .prepare("DELETE FROM processed_updates WHERE update_id = ?")
        .bind(updateId)
        .run();
    },

    async saveMistakes(mistakes, { chatId, at = Date.now() }) {
      if (!mistakes?.length) return;
      const createdAt = new Date(at).toISOString();
      const statements = mistakes.map((mistake) =>
        db
          .prepare(
            `INSERT INTO mistakes
              (chat_id, category, original, corrected, explanation, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .bind(
            String(chatId),
            mistake.category || "",
            mistake.original || "",
            mistake.corrected || "",
            mistake.explanation || "",
            createdAt
          )
      );
      await db.batch(statements);
    },
  };
}