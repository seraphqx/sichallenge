export type RecallRating = "again" | "got-it";

export interface StudyTask {
  id: string;
  title: string;
  dueDate: string;
  estimatedMinutes: number;
}

const DAY_MS = 24 * 60 * 60 * 1_000;

export function getNextReviewAt(
  reviewCount: number,
  rating: RecallRating,
  now = Date.now()
): number {
  if (rating === "again") return now + 10 * 60 * 1_000;

  const intervalsInDays = [1, 3, 7, 14, 30];
  const intervalIndex = Math.min(
    Math.max(0, Math.floor(reviewCount)),
    intervalsInDays.length - 1
  );
  return now + intervalsInDays[intervalIndex] * DAY_MS;
}

export function parseStudyPlanResponse(response: string): string[] {
  return response
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:(?:[-*])|(?:\d+[.)]))\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 4)
    .map((step) => step.slice(0, 180));
}

export function createRuleBasedStudyPlan(
  goal: string,
  shorterSteps = false
): string[] {
  const topic = goal.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!topic) return [];

  const workChunk = shorterSteps ? "one small 10-minute chunk" : "one focused chunk";
  return [
    `Set a specific target for ${topic}; identify one idea you want to explain from memory.`,
    `Study ${workChunk}, then explain the key idea in your own words before checking your notes.`,
    "Close your notes and retrieve the main points; mark one question or flashcard to revisit later.",
  ];
}

export function createRuleBasedRecallCard(topic: string): {
  question: string;
  answer: string;
} {
  const cleanTopic = topic.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!cleanTopic) return { question: "", answer: "" };

  return {
    question: `Without looking at your notes, explain the key idea behind ${cleanTopic}.`,
    answer:
      "Compare your explanation with your notes or textbook, then correct any missing or inaccurate details.",
  };
}

export function rankStudyTasks(tasks: readonly StudyTask[]): StudyTask[] {
  return [...tasks].sort(
    (first, second) =>
      first.dueDate.localeCompare(second.dueDate) ||
      first.estimatedMinutes - second.estimatedMinutes
  );
}
