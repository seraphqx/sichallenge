import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AlertTracker } from "../alerts.ts";
import { computeSessionSummary } from "../sessionAnalytics.ts";
import { applyPostureFatigueAdjustment } from "../neuroModel.ts";
import type { CognitivePrediction } from "../../types/neuropulse.ts";

describe("Study Companion Alerts & Session Analytics", () => {
  it("suppresses alerts in Flow state and fires after sustained overload threshold", () => {
    const tracker = new AlertTracker();

    const stressPred: CognitivePrediction = {
      state: "stress",
      label: "High Cognitive Load / Sympathetic Stress",
      probabilities: { focused: 0.05, stress: 0.9, fatigue: 0.05 },
      confidence: 0.9,
      cognitiveStrainIndex: 95,
      featureImportances: [],
      modelSource: "baseline",
    };
    const flowPred: CognitivePrediction = {
      state: "focused",
      label: "Focused / Optimal Flow",
      probabilities: { focused: 0.92, stress: 0.04, fatigue: 0.04 },
      confidence: 0.92,
      cognitiveStrainIndex: 8,
      featureImportances: [],
      modelSource: "baseline",
    };

    // Start stress at t=1000 -> no trigger yet before 15s threshold
    const r1 = tracker.evaluate(stressPred, 1000, 15_000);
    assert.equal(r1.triggered, null);
    assert.equal(r1.suppressedByFlow, false);

    // Flow interrupts stress -> resets accumulator and suppresses alerts
    const r2 = tracker.evaluate(flowPred, 10_000, 15_000);
    assert.equal(r2.triggered, null);
    assert.equal(r2.suppressedByFlow, true);
    assert.equal(r2.sustainedSec, 0);

    // New stress window starting at t=12_000 -> triggers once >= 15s later (t=28_000)
    assert.equal(tracker.evaluate(stressPred, 12_000, 15_000).triggered, null);
    const r4 = tracker.evaluate(stressPred, 28_000, 15_000);
    assert.ok(r4.triggered !== null);
    assert.equal(r4.triggered?.reason, "stress");
  });

  it("nudges cognitive state toward fatigue when severe screen-slump posture is detected", () => {
    const borderlineFocused: CognitivePrediction = {
      state: "focused",
      label: "Focused / Optimal Flow",
      probabilities: { focused: 0.45, stress: 0.15, fatigue: 0.4 },
      confidence: 0.45,
      cognitiveStrainIndex: 55,
      featureImportances: [],
      modelSource: "baseline",
    };

    const adjusted = applyPostureFatigueAdjustment(borderlineFocused, 38, true);
    assert.equal(adjusted.state, "fatigue");
    assert.ok(adjusted.probabilities.fatigue > adjusted.probabilities.focused);
  });

  it("computes total flow minutes, peak load windows, and HRV reset recovery", () => {
    const baseTs = 1_700_000_000_000;
    const summary = computeSessionSummary(
      [
        {
          timestamp: baseTs,
          bpm: 66,
          rmssd: 60,
          vagalToneScore: 70,
          cognitiveState: "focused",
          postureScore: 95,
        },
        {
          timestamp: baseTs + 60_000,
          bpm: 68,
          rmssd: 58,
          vagalToneScore: 68,
          cognitiveState: "focused",
          postureScore: 92,
        },
        {
          timestamp: baseTs + 120_000,
          bpm: 102,
          rmssd: 19,
          vagalToneScore: 20,
          cognitiveState: "stress",
          postureScore: 80,
        },
        {
          timestamp: baseTs + 180_000,
          bpm: 99,
          rmssd: 22,
          vagalToneScore: 24,
          cognitiveState: "stress",
          postureScore: 78,
        },
      ],
      [
        {
          timestamp: baseTs + 240_000,
          baselineRmssd: 20,
          finalRmssd: 44,
          deltaRmssd: 24,
        },
      ]
    );

    assert.equal(summary.totalSnapshots, 4);
    assert.equal(summary.totalFlowMinutes, 2);
    assert.equal(summary.flowPct, 50);
    assert.equal(summary.stressMinutes, 2);
    assert.equal(summary.peakLoadWindows.length, 1);
    assert.equal(summary.peakLoadWindows[0].minutes, 2);
    assert.equal(summary.avgResetDeltaRmssd, 24);
  });
});
