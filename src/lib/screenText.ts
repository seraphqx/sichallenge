/**
 * Normalizes locally OCR'd study text, detects meaningful screen changes, and
 * provides transparent tutor fallbacks; it performs no network or storage work.
 */
export interface TutorFlashcardContent {
  question: string;
  answer: string;
}

export const SCREEN_TEXT_SIMILARITY_THRESHOLD = 0.9;

export function normalizeScreenText(text: string): string {
  return text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function screenTextSimilarity(left: string, right: string): number {
  const leftTokens = new Set(normalizeScreenText(left).split(/\s+/).filter(Boolean));
  const rightTokens = new Set(normalizeScreenText(right).split(/\s+/).filter(Boolean));
  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;

  let sharedTokens = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) sharedTokens += 1;
  }
  return sharedTokens / (leftTokens.size + rightTokens.size - sharedTokens);
}

export function isNewProblemText(previous: string, next: string): boolean {
  return (
    normalizeScreenText(previous).length === 0 ||
    screenTextSimilarity(previous, next) < SCREEN_TEXT_SIMILARITY_THRESHOLD
  );
}

export function createRuleBasedHint(screenText: string): string {
  const excerpt = screenText.replace(/\s+/g, " ").trim().slice(0, 220);
  if (!excerpt) {
    return "I couldn't read enough text to tailor a hint. Check that the shared tab is visible, then try again.";
  }
  return `First, restate what the task is asking in your own words. From the visible text (“${excerpt}”), mark the given information and the exact thing to find. Then choose one relevant rule or concept and apply only that first step.`;
}

export function createRuleBasedFlashcard(): TutorFlashcardContent {
  return {
    question: "What is a useful first step when approaching a difficult problem?",
    answer:
      "Separate the information already given from the exact result the problem asks you to find.",
  };
}

export function parseTutorFlashcardResponse(
  response: string
): TutorFlashcardContent | null {
  const jsonMatch = response.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;

  try {
    const parsed: unknown = JSON.parse(jsonMatch[0]);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("question" in parsed) ||
      !("answer" in parsed) ||
      typeof parsed.question !== "string" ||
      typeof parsed.answer !== "string"
    ) {
      return null;
    }

    const question = parsed.question.trim().slice(0, 300);
    const answer = parsed.answer.trim().slice(0, 600);
    return question && answer ? { question, answer } : null;
  } catch {
    return null;
  }
}
