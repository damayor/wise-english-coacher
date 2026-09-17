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

    async getMistakesSince(timestamp, { chatId }) {
      const result = await db
        .prepare(
          `SELECT category, original, corrected, explanation, created_at
           FROM mistakes WHERE chat_id = ? AND created_at > ? ORDER BY id`
        )
        .bind(String(chatId), new Date(timestamp).toISOString())
        .all();
      return result.results ?? [];
    },

    async createQuiz(questions, { chatId, at = Date.now() }) {
      const result = await db
        .prepare(
          `INSERT INTO quizzes (chat_id, questions, created_at) VALUES (?, ?, ?)`
        )
        .bind(String(chatId), JSON.stringify(questions), new Date(at).toISOString())
        .run();
      return result.meta?.last_row_id;
    },

    async getActiveQuiz(chatId) {
      const row = await db
        .prepare(
          `SELECT id, chat_id, questions, current_index, correct_count
           FROM quizzes WHERE chat_id = ? AND status = 'active'
           ORDER BY id DESC LIMIT 1`
        )
        .bind(String(chatId))
        .first();
      if (!row) return null;
      return { ...row, questions: JSON.parse(row.questions) };
    },

    // Marks the current question answered and moves to the next one, or to
    // 'done' once the last question has been graded.
    async advanceQuiz(quizId, { correct, questionCount }) {
      const result = await db
        .prepare(
          `UPDATE quizzes
           SET current_index = current_index + 1,
               correct_count = correct_count + ?,
               status = CASE WHEN current_index + 1 >= ? THEN 'done' ELSE 'active' END
           WHERE id = ?
           RETURNING current_index, correct_count, status`
        )
        .bind(correct ? 1 : 0, questionCount, quizId)
        .first();
      return result;
    },
  };
}