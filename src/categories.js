// Fixed error categories, used across the system prompt, the log and the reply UI.
// Changing these means updating SYSTEM_PROMPT in src/feedback.js too — they must
// stay in sync or the grouping in the reply breaks.
export const CATEGORIES = [
  "Spelling",
  "Grammar and Prepositions",
  "Vocabulary",
  "Collocations or Verb patterns",
  "Register",
];

// Short labels for the reply, to keep each group header compact in a chat message.
export const CATEGORY_ABBREVIATIONS = {
  Spelling: "S",
  "Grammar and Prepositions": "G&P",
  Vocabulary: "V",
  "Collocations or Verb patterns": "C&VP",
  Register: "R",
};

// At most this many mistakes are shown per category. The rest are counted in a
// "+N more" line rather than dropped silently — the full set still reaches the log.
export const MAX_PER_CATEGORY = 3;

// Falls back to the full name for a category the model invented, so an unexpected
// value is still readable instead of showing as "undefined".
export function abbreviate(category) {
  return CATEGORY_ABBREVIATIONS[category] || category;
}
