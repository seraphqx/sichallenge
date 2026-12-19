/**
 * Exercises local OCR text comparison and safe fallback behavior without
 * accessing a camera, model, network, or browser storage.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  createRuleBasedFlashcard,
  createRuleBasedHint,
  isNewProblemText,
  parseTutorFlashcardResponse,
  screenTextSimilarity,
} from "../screenText.ts";

test("screen text comparison ignores case and punctuation", () => {
  assert.equal(
    screenTextSimilarity("Find x: 2x + 4 = 10", "find X, 2x + 4 = 10!"),
    1
  );
  assert.equal(isNewProblemText("Find x: 2x + 4 = 10", "find X, 2x + 4 = 10!"), false);
});

test("new screen content resets the stuck-text identity", () => {
  assert.equal(
    isNewProblemText("Solve 2x + 4 = 10", "Explain the water cycle"),
    true
  );
  assert.equal(screenTextSimilarity("", "Some visible text"), 0);
});

test("rule fallbacks remain useful when OCR text is missing", () => {
  assert.match(createRuleBasedHint(""), /couldn't read enough text/i);
  assert.match(createRuleBasedHint("Solve 2x + 4 = 10"), /First,/);
  assert.match(createRuleBasedFlashcard().answer, /information already given/);
});

test("flashcard parsing accepts only non-empty question and answer strings", () => {
  assert.deepEqual(
    parseTutorFlashcardResponse('{"question":"What is x?","answer":"x is 3."}'),
    { question: "What is x?", answer: "x is 3." }
  );
  assert.equal(parseTutorFlashcardResponse("not json"), null);
  assert.equal(parseTutorFlashcardResponse('{"question":"","answer":"x"}'), null);
});
