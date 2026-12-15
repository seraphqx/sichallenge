/**
 * Checks local wellness-coach fallback wording and context validation with
 * synthetic values; these tests never contact an LLM provider.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createLocalVitalsFallback,
  isVitalsContext,
} from "../vitalsCoach.ts";

describe("local contextual vitals coach", () => {
  it("uses context and warns when confidence is below the reading threshold", () => {
    const result = createLocalVitalsFallback({
      bpm: 104,
      rmssd: 18,
      confidencePercent: 42,
      context: "Studying / Stressed",
    });

    assert.equal(result.source, "local-fallback");
    assert.match(result.explanation, /below the 60% reading threshold/);
    assert.match(result.explanation, /during study or perceived stress/);
    assert.match(result.recoveryTip, /one minute/i);
  });

  it("accepts only known user context tags", () => {
    assert.equal(isVitalsContext("Post-Workout"), true);
    assert.equal(isVitalsContext("send video"), false);
    assert.equal(isVitalsContext(null), false);
  });
});
