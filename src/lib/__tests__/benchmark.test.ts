/**
 * Tests benchmark aggregation and local CSV formatting using synthetic trial
 * records; no personal data or network requests are involved.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  serializeBenchmarkCsv,
  summarizeBenchmarkBySkinTone,
  summarizeBenchmark,
  type BenchmarkMeasurement,
} from "../benchmark.ts";

const sample: BenchmarkMeasurement = {
  timestamp: Date.UTC(2026, 0, 1),
  lightingCondition: "dim",
  referenceDevice: 'Watch, "A"',
  referenceBpm: 72,
  neuroPulseBpm: 75,
  absoluteErrorBpm: 3,
  signalQuality: "LOCKED",
  gatePassed: true,
  sqi: 0.8,
  snrDb: 12,
  ambientLuma: 55,
  skinToneCategory: "V",
};

describe("local validation benchmark", () => {
  it("calculates MAE only from gate-qualified measurements and groups by light", () => {
    const summaries = summarizeBenchmark([
      sample,
      { ...sample, timestamp: sample.timestamp + 1000, absoluteErrorBpm: null, gatePassed: false },
      { ...sample, lightingCondition: "bright", absoluteErrorBpm: 4, snrDb: 8 },
    ]);

    assert.deepEqual(summaries[0], {
      lightingCondition: "dim",
      attempts: 2,
      qualifiedSamples: 1,
      meanAbsoluteErrorBpm: 3,
      meanSnrDb: 12,
    });
    assert.equal(summaries[2].meanAbsoluteErrorBpm, 4);
  });

  it("exports escaped, spreadsheet-ready CSV with unqualified errors blank", () => {
    const csv = serializeBenchmarkCsv([
      sample,
      { ...sample, timestamp: sample.timestamp + 1000, absoluteErrorBpm: null, gatePassed: false },
    ]);

    assert.match(csv, /"Watch, ""A"""/);
    assert.match(csv, /absolute_error_bpm/);
    assert.match(csv, /LOCKED,true,0\.8,12,55/);
    assert.match(csv, /LOCKED,false,0\.8,12,55/);
    assert.match(csv, /skin_tone_fitzpatrick/);
    assert.match(csv, /55,V/);
  });

  it("reports gate-qualified MAE by optional Fitzpatrick category", () => {
    const summary = summarizeBenchmarkBySkinTone([
      sample,
      { ...sample, timestamp: sample.timestamp + 1000, absoluteErrorBpm: 5 },
      { ...sample, skinToneCategory: "II", absoluteErrorBpm: null },
    ]);

    assert.deepEqual(summary[4], {
      skinToneCategory: "V",
      attempts: 2,
      qualifiedSamples: 2,
      meanAbsoluteErrorBpm: 4,
    });
    assert.deepEqual(summary[1], {
      skinToneCategory: "II",
      attempts: 1,
      qualifiedSamples: 0,
      meanAbsoluteErrorBpm: null,
    });
  });
});
