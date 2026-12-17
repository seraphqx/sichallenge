/**
 * Checks that calibration failures produce concrete physical or lighting
 * actions using only local signal and camera diagnostics.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getCalibrationGuidance } from "../calibrationGuidance.ts";
import type { SignalGateResult } from "../dsp.ts";

const passedGate: SignalGateResult = {
  signalUsable: true,
  passed: true,
  reason: "Signal and lighting gates passed",
  snrDb: 20,
  signalQualityPercent: 80,
  lightingCondition: "typical",
};

const baseOcular = {
  faceDetected: true,
  faceWidthRatio: 0.35,
  headYawDeg: 0,
  motionArtifact: false,
  ambientLuma: 100,
};

describe("personal calibration guidance", () => {
  it("recommends correcting face framing and orientation", () => {
    const tooFar = getCalibrationGuidance(
      passedGate,
      { ...baseOcular, faceWidthRatio: 0.1 },
      24,
      false
    );
    assert.match(tooFar.message, /closer/i);
    assert.equal(tooFar.canCollectSample, false);

    const turned = getCalibrationGuidance(
      passedGate,
      { ...baseOcular, headYawDeg: 35 },
      24,
      false
    );
    assert.match(turned.message, /turn your head/i);
  });

  it("recommends stable front lighting without changing the camera scene automatically", () => {
    const dimGate = {
      ...passedGate,
      signalUsable: false,
      passed: false,
      reason: "Low light — move closer to a light source",
    };
    const guidance = getCalibrationGuidance(
      dimGate,
      { ...baseOcular, ambientLuma: 40 },
      24,
      false
    );
    assert.equal(guidance.enableScreenFillLight, false);
    assert.match(guidance.message, /steady lamp/i);
    assert.equal(guidance.canCollectSample, false);
    const usableInDimScene = getCalibrationGuidance(
      passedGate,
      { ...baseOcular, ambientLuma: 40 },
      24,
      false
    );
    assert.equal(usableInDimScene.enableScreenFillLight, false);
    assert.equal(usableInDimScene.canCollectSample, true);

    const noFace = getCalibrationGuidance(
      { ...dimGate, reason: "No face detected" },
      { ...baseOcular, faceDetected: false, ambientLuma: 40 },
      24,
      false
    );
    assert.equal(noFace.enableScreenFillLight, false);
    assert.match(noFace.message, /no face.*dim/i);

    const dimFaceGate = {
      ...passedGate,
      signalUsable: false,
      passed: false,
      reason: "Signal quality score below 60%",
    };
    const dimFace = getCalibrationGuidance(
      dimFaceGate,
      { ...baseOcular, roiLuma: 35 },
      24,
      false
    );
    assert.equal(dimFace.enableScreenFillLight, false);
    assert.match(dimFace.message, /signal-quality warning, not a skin-tone rejection/i);
  });

  it("identifies camera cadence, movement, and weak pulse signal", () => {
    const slow = getCalibrationGuidance(
      passedGate,
      baseOcular,
      8,
      false
    );
    assert.match(slow.message, /8 frames\/sec/i);

    const moving = getCalibrationGuidance(
      {
        ...passedGate,
        signalUsable: false,
        passed: false,
        reason: "Hold still — stabilizing",
      },
      { ...baseOcular, motionArtifact: true },
      24,
      false
    );
    assert.match(moving.message, /stable surface/i);

    const weakPulse = getCalibrationGuidance(
      {
        ...passedGate,
        signalUsable: false,
        passed: false,
        reason: "Spectral SNR below 3 dB",
      },
      baseOcular,
      24,
      false
    );
    assert.match(weakPulse.message, /pulse pattern is too noisy/i);

    const tentative = getCalibrationGuidance(
      {
        ...passedGate,
        passed: false,
        signalQualityPercent: 33,
        snrDb: 10.3,
        reason: "Signal checks pass; low signal-quality score — interpretation paused",
      },
      baseOcular,
      24,
      false
    );
    assert.equal(tentative.canCollectSample, true);
    assert.match(tentative.message, /SNR 10\.3 dB/);
    assert.match(tentative.message, /signal-quality score is 33%/);

    const stalled = getCalibrationGuidance(
      passedGate,
      baseOcular,
      24,
      false,
      2400
    );
    assert.match(stalled.message, /no new camera frame for 2\.4 seconds/i);
    assert.equal(stalled.canCollectSample, false);

    const noFrames = getCalibrationGuidance(
      passedGate,
      baseOcular,
      0,
      false,
      Number.POSITIVE_INFINITY
    );
    assert.match(noFrames.message, /no camera frame has arrived/i);
  });
});
