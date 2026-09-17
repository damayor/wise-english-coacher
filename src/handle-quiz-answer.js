import { formatQuestion, formatGradeResult, formatQuizSummary } from "./quiz.js";

const ANSWER_RE = /^[abc]$/i;

// Grades a plain-text A/B/C reply against the chat's active quiz, if any.
// Returns false when there is no active quiz or the text isn't a bare answer,
// so the caller can fall through to the normal diary-entry flow unchanged.
export async function handleQuizAnswer(
  msg,
  { sendMessage, getActiveQuiz, advanceQuiz, logger = console }
) {
  const chatId = msg.chat?.id;
  const text = msg.text?.trim();
  if (!chatId || !text || !ANSWER_RE.test(text)) return false;

  const quiz = await getActiveQuiz(chatId);
  if (!quiz) return false;

  const question = quiz.questions[quiz.current_index];
  const correct = text.toUpperCase() === question.answer;

  await sendMessage(chatId, formatGradeResult({ correct, question }));

  const updated = await advanceQuiz(quiz.id, {
    correct,
    questionCount: quiz.questions.length,
  });

  if (updated.status === "done") {
    await sendMessage(
      chatId,
      formatQuizSummary({ correctCount: updated.correct_count, total: quiz.questions.length })
    );
  } else {
    const next = quiz.questions[updated.current_index];
    await sendMessage(chatId, formatQuestion(next, updated.current_index, quiz.questions.length));
  }

  logger.info?.(`quiz answer from ${chatId}: ${correct ? "correct" : "wrong"}`);
  return true;
}
