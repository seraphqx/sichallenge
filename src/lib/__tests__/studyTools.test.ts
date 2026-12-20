import assert from "node:assert/strict";
import test from "node:test";
import {
  createRuleBasedStudyPlan,
  getNextReviewAt,
  parseStudyPlanResponse,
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
