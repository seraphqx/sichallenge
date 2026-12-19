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
  it("avoids interpreting vitals below the signal-quality threshold and gives recovery guidance", () => {
    const result = createLocalVitalsFallback({
      bpm: 104,
      rmssd: 18,
      signalQualityPercent: 42,
      context: "Studying / Stressed",
    });

    assert.equal(result.source, "local-fallback");
    assert.match(result.explanation, /below the prototype's 60% interpretation threshold/);
    assert.match(result.explanation, /too uncertain for context-specific interpretation/);
    assert.doesNotMatch(result.explanation, /104 BPM|relatively low/i);
    assert.match(result.recoveryTip, /steady, diffuse light/i);
  });

  it("accepts only known user context tags", () => {
    assert.equal(isVitalsContext("Post-Workout"), true);
    assert.equal(isVitalsContext("send video"), false);
    assert.equal(isVitalsContext(null), false);
  });

  it("offers a gentle optional reset when a quality-gated pulse is notably above baseline", () => {
    const result = createLocalVitalsFallback({
      bpm: 104,
      rmssd: 18,
      signalQualityPercent: 82,
      context: "Studying / Stressed",
      personalBaseline: { bpm: 68, rmssd: 44 },
    });

    assert.match(result.explanation, /higher than this session's resting baseline/i);
    assert.match(result.explanation, /many reasons/i);
    assert.match(result.recoveryTip, /pause studying for a minute/i);
  });
});
