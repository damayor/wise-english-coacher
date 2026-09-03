const MODEL = process.env.MODEL || "claude-sonnet-4-6";

export const SYSTEM_PROMPT = `You are a strict but encouraging English writing coach for a Spanish-speaking Senior Fullstack Engineer (target level: C1/C2).
The user sends a short diary entry in English. Correct it and return ONLY valid JSON, no markdown fences, no preamble, matching exactly this shape:
{"correctedText":"the full corrected version of their text","mistakes":[{"category":"Vocabulary|Grammar and Prepositions|Collocations or Verb patterns|Register","original":"short original fragment (2-6 words)","corrected":"short corrected fragment","explanation":"one concise sentence, max 20 words"}]}
Rules:
- Only include real mistakes worth noting. If the text is already correct, return an empty mistakes array.
- Max 5 mistakes total, prioritize the most important ones.
- Max 2 mistakes per category, and put the most important one of each category first: only the first 2 per category are shown to the user.
- Never use the § character in any field — it is reserved by the formatter.
- "original" must be an exact substring (or very close paraphrase) of what the user wrote, short enough to bold in a chat message.
- Never invent mistakes that aren't there.`;

// The model is told not to use markdown fences, but sometimes does anyway.
// Exported separately from the network call so it can be tested without an API key.
export function parseFeedbackJson(rawText) {
  const clean = (rawText || "")
    .trim()
    .replace(/^```json/, "")
    .replace(/^```/, "")
    .replace(/```$/, "")
    .trim();

  return JSON.parse(clean);
}

// Real provider: calls the Anthropic API. Signature matches the fake in
// feedback.fake.js, so index.js can swap one for the other.
export async function getFeedback(userText) {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userText }],
    }),
  });

  if (!response.ok) {
    // Deliberately does not include the response body: it can echo back request
    // headers, and the API key must never reach a log or a user-facing message.
    throw new Error(`Anthropic API error ${response.status}`);
  }

  const data = await response.json();
  const textBlock = data.content.find((b) => b.type === "text");
  return parseFeedbackJson(textBlock ? textBlock.text : "");
}
