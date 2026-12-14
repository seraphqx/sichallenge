/**
 * Exercises browser-side classifier behavior and explainable feature summaries
 * with synthetic feature vectors; no personal biometric data is used.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as tf from "@tensorflow/tfjs";
import {
  NeuroCognitiveClassifier,
  summarizeStrainContributions,
} from "../neuroModel.ts";

describe("TensorFlow.js NeuroCognitiveClassifier", () => {
  it("groups attribution into cardiac, ocular, and gaze signal drivers", () => {
    const summary = summarizeStrainContributions([
      {
        feature: "RMSSD",
        label: "RMSSD",
        normalizedValue: -1,
        contribution: 0.3,
        direction: "supports",
      },
      {
        feature: "PERCLOS",
        label: "PERCLOS",
        normalizedValue: 1,
        contribution: -0.2,
        direction: "opposes",
      },
      {
        feature: "GazeVariance",
        label: "Gaze",
        normalizedValue: 0.5,
        contribution: 0.5,
        direction: "supports",
      },
    ]);

    assert.deepEqual(
      summary.map(({ label }) => label),
      ["RMSSD drop", "PERCLOS / blink fatigue", "Head / gaze drift"]
    );
    assert.deepEqual(
      summary.map(({ percent }) => percent),
      [30, 20, 50]
    );
  });

  const classifier = new NeuroCognitiveClassifier();

  before(async () => {
    await tf.setBackend("cpu");
    await classifier.init();
  });

  after(() => {
    classifier.dispose();
  });

  it("classifies high HRV + steady eyes as Focused / Optimal Flow", () => {
    const pred = classifier.predict({
      bpm: 65,
      rmssd: 64,
      sqi: 0.85,
      blinkRate: 15,
      perclos: 4,
      gazeVariance: 0.14,
    });

    assert.equal(pred.state, "focused");
    assert.ok(
      pred.probabilities.focused > 0.65,
      `Expected focused prob > 0.65, got ${pred.probabilities.focused}`
    );
    assert.equal(pred.featureImportances.length, 6);
    assert.deepEqual(
      pred.inferenceTrace?.layerActivations.map((layer) => layer.length),
      [12, 3]
    );
    assert.equal(pred.inferenceTrace?.inputValues.length, 6);
    assert.equal(pred.inferenceTrace?.normalizedInputs.length, 6);
    assert.ok((pred.inferenceTrace?.forwardPassMs ?? -1) >= 0);
    assert.ok(
      pred.featureImportances.some((item) => Math.abs(item.contribution) > 0),
      "Expected neutral-input comparisons to expose feature influence"
    );
  });

  it("classifies elevated BPM + suppressed RMSSD + low blink rate as Sympathetic Stress", () => {
    const pred = classifier.predict({
      bpm: 104,
      rmssd: 16,
      sqi: 0.82,
      blinkRate: 7,
      perclos: 2,
      gazeVariance: 0.34,
    });

    assert.equal(pred.state, "stress");
    assert.ok(
      pred.probabilities.stress > 0.65,
      `Expected stress prob > 0.65, got ${pred.probabilities.stress}`
    );
    assert.equal(
      pred.cognitiveStrainIndex,
      Math.round(
        (pred.probabilities.stress + pred.probabilities.fatigue) * 100
      )
    );
  });

  it("centers HR, RMSSD, and blink features on a personal baseline", () => {
    const baseline = { bpm: 104, rmssd: 16, blinkRate: 7 };
    const pred = classifier.predict(
      {
        bpm: 104,
        rmssd: 16,
        sqi: 0.82,
        blinkRate: 7,
        perclos: 2,
        gazeVariance: 0.34,
      },
      baseline
    );

    assert.deepEqual(
      pred.inferenceTrace?.normalizedInputs.slice(0, 4),
      [0, 0, (0.82 - 0.65) / 0.25, 0]
    );
  });

  it("classifies elevated PERCLOS + high gaze instability as Neural Fatigue", () => {
    const pred = classifier.predict({
      bpm: 60,
      rmssd: 32,
      sqi: 0.78,
      blinkRate: 26,
      perclos: 29,
      gazeVariance: 0.74,
    });

    assert.equal(pred.state, "fatigue");
    assert.ok(
      pred.probabilities.fatigue > 0.65,
      `Expected fatigue prob > 0.65, got ${pred.probabilities.fatigue}`
    );
  });
});
