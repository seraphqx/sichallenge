import assert from "node:assert/strict";
import test from "node:test";
import {
  createRuleBasedRecallCard,
  createRuleBasedStudyPlan,
  getNextReviewAt,
  parseStudyPlanResponse,
  rankStudyTasks,
} from "../studyTools.ts";

test("recall ratings schedule a short retry or progressively spaced reviews", () => {
  const now = 1_000_000;
  assert.equal(getNextReviewAt(4, "again", now), now + 10 * 60 * 1_000);
  assert.equal(getNextReviewAt(0, "got-it", now), now + 24 * 60 * 60 * 1_000);
  assert.equal(getNextReviewAt(2, "got-it", now), now + 7 * 24 * 60 * 60 * 1_000);
  assert.equal(getNextReviewAt(99, "got-it", now), now + 30 * 24 * 60 * 60 * 1_000);
});

test("study plans parse at most four concise, non-empty steps", () => {
  assert.deepEqual(
    parseStudyPlanResponse("1. Recall the key terms\n- Work one example\n3) Self-test\n4. Review later\n5. Ignore this"),
    ["Recall the key terms", "Work one example", "Self-test", "Review later"]
  );
  assert.deepEqual(parseStudyPlanResponse(""), []);
});

test("rule-based study plans include a short-step option and reject blank goals", () => {
  assert.equal(createRuleBasedStudyPlan("  ").length, 0);
  assert.match(createRuleBasedStudyPlan("Cell biology", true)[1], /10-minute/);
  assert.match(createRuleBasedStudyPlan("Cell biology")[0], /Cell biology/);
});

test("rule-based recall prompts work without the optional model", () => {
  assert.deepEqual(createRuleBasedRecallCard("  Cell\n biology "), {
    question: "Without looking at your notes, explain the key idea behind Cell biology.",
    answer:
      "Compare your explanation with your notes or textbook, then correct any missing or inaccurate details.",
  });
  assert.deepEqual(createRuleBasedRecallCard(" "), { question: "", answer: "" });
});

test("task triage orders earliest deadlines first, then shorter tasks", () => {
  const tasks = [
    { id: "later", title: "Later", dueDate: "2026-05-04", estimatedMinutes: 10 },
    { id: "long", title: "Long", dueDate: "2026-05-03", estimatedMinutes: 45 },
    { id: "short", title: "Short", dueDate: "2026-05-03", estimatedMinutes: 20 },
  ];

  assert.deepEqual(
    rankStudyTasks(tasks).map((task) => task.id),
    ["short", "long", "later"]
  );
  assert.deepEqual(tasks.map((task) => task.id), ["later", "long", "short"]);
});
