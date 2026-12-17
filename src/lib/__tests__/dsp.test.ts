/**
 * Verifies local rPPG, motion-quality gates, multi-ROI fusion, and beat cleanup
 * against deterministic synthetic samples; fixtures are generated in memory.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AdaptiveBpmTracker,
  analyzeSpectrum,
  assessSignalGate,
  bandpassButterworthZeroPhase,
  computeCHROM,
  computePOS,
  estimateSnrDb,
  getLightingCondition,
  processMultiRoiRppgWindow,
  processRppgWindow,
  rejectIbiOutliers,
} from "../dsp.ts";
import { generateSyntheticWindow } from "../synthetic.ts";
import type { RgbSample } from "../../types/neuropulse.ts";

describe("NeuroPulse DSP Pipeline", () => {
  it("rejects isolated IBI artifacts using a local rolling neighborhood", () => {
    const accepted = rejectIbiOutliers([800, 810, 805, 1030, 795, 802, 808]);
    assert.deepEqual(accepted, [800, 810, 805, 795, 802, 808]);
    assert.deepEqual(rejectIbiOutliers([800, Number.NaN, 1400, 820]), [800, 820]);
  });

  it("recovers exact 72 BPM from synthetic pulse with uneven frame timestamps and specular drift", () => {
    const samples: RgbSample[] = [];
    const bpmTarget = 72;
    const freqHz = bpmTarget / 60; // 1.2 Hz
    let t = 1000;

    // 10 seconds with slight frame jitter (+/- 6ms) and strong 0.45 Hz common-mode illumination drift
    for (let i = 0; i < 305; i++) {
      const jitter = ((i % 5) - 2) * 2.5;
      t += 33.33 + jitter;
      const tSec = t / 1000;
      const pulse = Math.sin(2 * Math.PI * freqHz * tSec);
      const commonNoise = 0.035 * Math.sin(2 * Math.PI * 0.45 * tSec);

      samples.push({
        timestamp: t,
        r: 175 * (1 + commonNoise + 0.002 * pulse),
        g: 138 * (1 + commonNoise + 0.009 * pulse),
        b: 112 * (1 + commonNoise + 0.004 * pulse),
      });
    }

    const telemetry = processRppgWindow(samples);
    assert.ok(
      Math.abs(telemetry.bpm - 72) <= 1.2,
      `Expected ~72 BPM, got ${telemetry.bpm}`
    );
    assert.ok(
      telemetry.sqi >= 0.65,
      `Expected high SQI >= 0.65, got ${telemetry.sqi}`
    );
    assert.equal(telemetry.signalQuality, "LOCKED");
    assert.ok(telemetry.ibiList.length >= 9, "Expected >= 9 IBIs in 10s window");
    assert.ok(["POS", "CHROM", "GREEN"].includes(telemetry.selectedMethod ?? ""));
    assert.ok((telemetry.methodAgreement ?? 0) >= 2 / 3);
  });

  it("extracts accurate RMSSD from a modulated 72 BPM signal with known IBI variation", () => {
    // Construct a pulse wave with alternating IBIs of 800 ms and 860 ms (successive diff = 60 ms -> RMSSD = 60 ms)
    const beatTimesMs: number[] = [0];
    let current = 0;
    for (let i = 0; i < 14; i++) {
      const ibi = i % 2 === 0 ? 800 : 860;
      current += ibi;
      beatTimesMs.push(current);
    }

    const samples: RgbSample[] = [];
    const totalMs = 10_000;
    for (let t = 0; t <= totalMs; t += 1000 / 30) {
      // Find phase within current beat interval
      let beatIdx = 0;
      while (beatIdx < beatTimesMs.length - 1 && beatTimesMs[beatIdx + 1] <= t) {
        beatIdx++;
      }
      const t0 = beatTimesMs[beatIdx];
      const t1 = beatTimesMs[Math.min(beatIdx + 1, beatTimesMs.length - 1)];
      const phase = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
      // Peak at beat boundary (phase = 0) so successive peak-to-peak IBIs alternate 800ms / 860ms
      const pulse = Math.cos(2 * Math.PI * phase);
      samples.push({
        timestamp: 5000 + t,
        r: 170 * (1 + 0.002 * pulse),
        g: 135 * (1 + 0.009 * pulse),
        b: 110 * (1 + 0.004 * pulse),
      });
    }

    const telemetry = processRppgWindow(samples);
    assert.ok(
      Math.abs(telemetry.bpm - 72.3) <= 2.0,
      `Expected ~72.3 BPM, got ${telemetry.bpm}`
    );
    assert.ok(
      telemetry.rmssd >= 40 && telemetry.rmssd <= 72,
      `Expected RMSSD in physiological range [40, 72] ms for 60ms alternating beat shifts, got ${telemetry.rmssd} ms`
    );
  });

  it("isolates 1.5 Hz (90 BPM) cardiac signal via POS + Butterworth + FFT", () => {
    const fs = 30;
    const n = 300;
    const r: number[] = [];
    const g: number[] = [];
    const b: number[] = [];

    for (let i = 0; i < n; i++) {
      const t = i / fs;
      const cardiac = Math.sin(2 * Math.PI * 1.5 * t);
      const flicker = 0.05 * Math.sin(2 * Math.PI * 2.4 * t); // common-mode artifact inside band!
      r.push(180 * (1 + flicker + 0.002 * cardiac));
      g.push(140 * (1 + flicker + 0.01 * cardiac));
      b.push(115 * (1 + flicker + 0.004 * cardiac));
    }

    const pos = computePOS(r, g, b, fs);
    const filtered = bandpassButterworthZeroPhase(pos, fs);
    const spec = analyzeSpectrum(filtered, fs);

    assert.ok(
      Math.abs(spec.bpm - 90) <= 1.2,
      `Expected 90 BPM after POS common-mode cancellation, got ${spec.bpm}`
    );
    assert.ok(spec.sqi > 0.7, `Expected SQI > 0.7, got ${spec.sqi}`);
  });

  it("extracts a consistent pulse candidate with CHROM", () => {
    const fs = 30;
    const r: number[] = [];
    const g: number[] = [];
    const b: number[] = [];

    for (let i = 0; i < fs * 10; i++) {
      const t = i / fs;
      const cardiac = Math.sin(2 * Math.PI * 1.25 * t);
      const illumination = 0.04 * Math.sin(2 * Math.PI * 0.4 * t);
      r.push(170 * (1 + illumination + 0.002 * cardiac));
      g.push(132 * (1 + illumination + 0.009 * cardiac));
      b.push(105 * (1 + illumination + 0.004 * cardiac));
    }

    const chrom = bandpassButterworthZeroPhase(
      computeCHROM(r, g, b, fs),
      fs
    );
    const spectrum = analyzeSpectrum(chrom, fs);
    assert.ok(
      Math.abs(spectrum.bpm - 75) <= 2,
      `Expected CHROM near 75 BPM, got ${spectrum.bpm}`
    );
    assert.ok(spectrum.sqi > 0.6);
  });

  it("differentiates synthetic Calm vs Exam Stress presets physiologically", () => {
    const calmWindow = generateSyntheticWindow("calm", 10_000, 30);
    const stressWindow = generateSyntheticWindow("stress", 10_000, 30);

    const calmTelemetry = processRppgWindow(calmWindow);
    const stressTelemetry = processRppgWindow(stressWindow);

    assert.ok(
      Math.abs(calmTelemetry.bpm - 66) <= 2.5,
      `Calm BPM expected ~66, got ${calmTelemetry.bpm}`
    );
    assert.ok(
      Math.abs(stressTelemetry.bpm - 102) <= 2.5,
      `Stress BPM expected ~102, got ${stressTelemetry.bpm}`
    );
    assert.ok(
      calmTelemetry.rmssd > stressTelemetry.rmssd + 20,
      `Expected Calm RMSSD (${calmTelemetry.rmssd}) >> Stress RMSSD (${stressTelemetry.rmssd})`
    );
    assert.ok(
      calmTelemetry.vagalToneScore > stressTelemetry.vagalToneScore + 25,
      `Expected Calm Vagal Score (${calmTelemetry.vagalToneScore}) >> Stress (${stressTelemetry.vagalToneScore})`
    );
  });

  it("recovers true 78 BPM in dim lighting (low luma + 1/f sensor drift)", () => {
    const samples: RgbSample[] = [];
    const bpmTarget = 78;
    const freqHz = bpmTarget / 60; // 1.30 Hz
    const fs = 30;

    for (let i = 0; i < 300; i++) {
      const tSec = i / fs;
      // Realistic cardiac BVP with dicrotic 2nd harmonic
      const pulse =
        0.78 * Math.sin(2 * Math.PI * freqHz * tSec) +
        0.28 * Math.sin(2 * Math.PI * (2 * freqHz) * tSec - 0.5);
      // Low-frequency 1/f camera gain drift near 0.78 Hz (47 BPM)
      const lowFreqDrift = 0.014 * Math.sin(2 * Math.PI * 0.78 * tSec);
      // Small deterministic sensor shot noise
      const shotNoiseG = ((i * 7) % 5 - 2) * 0.015;

      samples.push({
        timestamp: 2000 + (i * 1000) / fs,
        r: 24 * (1 + lowFreqDrift + 0.002 * pulse),
        g: 22 * (1 + lowFreqDrift + 0.009 * pulse) + shotNoiseG,
        b: 20 * (1 + lowFreqDrift + 0.004 * pulse),
      });
    }

    const telemetry = processRppgWindow(samples);
    assert.ok(
      Math.abs(telemetry.bpm - 78) <= 3.0,
      `Expected ~78 BPM in dim light despite 0.78 Hz drift, got ${telemetry.bpm}`
    );
  });

  it("maintains accurate BPM via multi-ROI fusion when turned off-angle with an occluded cheek", () => {
    const samples: RgbSample[] = [];
    const freqHz = 75 / 60; // 1.25 Hz (75 BPM)
    const fs = 30;

    for (let i = 0; i < 300; i++) {
      const tSec = i / fs;
      const pulse =
        0.8 * Math.sin(2 * Math.PI * freqHz * tSec) +
        0.25 * Math.sin(2 * Math.PI * (2 * freqHz) * tSec - 0.4);

      // Forehead has clean signal at medium luminance
      const fh = {
        r: 150 * (1 + 0.002 * pulse),
        g: 120 * (1 + 0.009 * pulse),
        b: 98 * (1 + 0.004 * pulse),
        weight: 0.9,
      };
      // Camera-facing right cheek has different Lambertian shading angle & brightness
      const rc = {
        r: 92 * (1 + 0.002 * pulse),
        g: 74 * (1 + 0.009 * pulse),
        b: 61 * (1 + 0.004 * pulse),
        weight: 0.75,
      };
      // Far left cheek is foreshortened / contaminated with motion noise & low weight
      const noise = 0.04 * Math.sin(2 * Math.PI * 0.85 * tSec);
      const lc = {
        r: 45 * (1 + noise),
        g: 42 * (1 - noise),
        b: 40 * (1 + 0.5 * noise),
        weight: 0.1,
      };

      samples.push({
        timestamp: 4000 + (i * 1000) / fs,
        r: (fh.r * fh.weight + rc.r * rc.weight) / (fh.weight + rc.weight),
        g: (fh.g * fh.weight + rc.g * rc.weight) / (fh.weight + rc.weight),
        b: (fh.b * fh.weight + rc.b * rc.weight) / (fh.weight + rc.weight),
        rois: {
          forehead: fh,
          rightCheek: rc,
          leftCheek: lc,
        },
      });
    }

    const telemetry = processMultiRoiRppgWindow(samples);
    assert.ok(
      Math.abs(telemetry.bpm - 75) <= 2.0,
      `Expected ~75 BPM from angled multi-ROI fusion, got ${telemetry.bpm}`
    );
    assert.equal(telemetry.signalQuality, "LOCKED");
    const roiMix = telemetry.roiContributionWeights;
    assert.ok(roiMix);
    assert.ok(roiMix.forehead + roiMix.rightCheek > 0.5);
    assert.equal(roiMix.leftCheek, 0);
  });

  it("prefers a pulse rate corroborated by ROIs over an isolated ROI artifact", () => {
    const samples: RgbSample[] = [];
    const fs = 30;

    for (let i = 0; i < fs * 10; i++) {
      const timestamp = 2000 + (i * 1000) / fs;
      const t = i / fs;
      const pulse = Math.sin(2 * Math.PI * 1.2 * t);
      const falsePulse = Math.sin(2 * Math.PI * 0.85 * t);
      const forehead = {
        r: 150 * (1 + 0.002 * pulse),
        g: 120 * (1 + 0.009 * pulse),
        b: 96 * (1 + 0.004 * pulse),
        weight: 0.9,
      };
      const rightCheek = {
        r: 110 * (1 + 0.002 * pulse),
        g: 88 * (1 + 0.009 * pulse),
        b: 70 * (1 + 0.004 * pulse),
        weight: 0.85,
      };
      const leftCheek = {
        r: 130 * (1 + 0.002 * falsePulse),
        g: 104 * (1 + 0.009 * falsePulse),
        b: 83 * (1 + 0.004 * falsePulse),
        weight: 0.9,
      };
      samples.push({
        timestamp,
        r: (forehead.r + rightCheek.r) / 2,
        g: (forehead.g + rightCheek.g) / 2,
        b: (forehead.b + rightCheek.b) / 2,
        rois: { forehead, rightCheek, leftCheek },
      });
    }

    const telemetry = processMultiRoiRppgWindow(samples);
    assert.ok(
      Math.abs(telemetry.bpm - 72) <= 3,
      `Expected corroborated 72 BPM, got ${telemetry.bpm}`
    );
    assert.ok(
      (telemetry.roiAgreement ?? 0) >= 2 / 3,
      `Expected at least two ROIs to agree, got ${telemetry.roiAgreement}`
    );
  });

  it("holds an isolated spectral spike and adapts to a sustained, corroborated rate change", () => {
    const baseline = processRppgWindow(
      generateSyntheticWindow("calm", 10_000, 30)
    );
    const tracker = new AdaptiveBpmTracker();
    tracker.update(baseline);
    tracker.update(baseline);
    const initial = tracker.update(baseline);
    assert.ok(Math.abs(initial.bpm - 66) <= 2.5);

    const spike = tracker.update({
      ...baseline,
      bpm: 160,
      ibiList: Array(8).fill(909),
    });
    assert.ok(
      Math.abs(spike.bpm - initial.bpm) < 1,
      `An unsupported spectral spike should be held, got ${spike.bpm}`
    );

    let adapted = spike;
    const sustainedChange = {
      ...baseline,
      bpm: 120,
      ibiList: Array(8).fill(500),
    };
    for (let i = 0; i < 4; i++) {
      adapted = tracker.update(sustainedChange);
    }
    assert.ok(
      adapted.bpm > 85 && adapted.bpm < 120,
      `Expected a smoothed adaptation toward 120 BPM, got ${adapted.bpm}`
    );
  });

  it("does not display out-of-range or poor-quality readings as new heart rates", () => {
    const baseline = processRppgWindow(
      generateSyntheticWindow("calm", 10_000, 30)
    );
    const tracker = new AdaptiveBpmTracker();
    tracker.update(baseline);
    tracker.update(baseline);
    const initial = tracker.update(baseline);
    const invalid = tracker.update({
      ...baseline,
      bpm: 240,
      signalQuality: "POOR",
    });

    assert.equal(invalid.bpm, initial.bpm);
    assert.equal(invalid.signalQuality, "POOR");
  });

  it("reports spectral SNR and explains failed lighting/signal gates", () => {
    const telemetry = processRppgWindow(
      generateSyntheticWindow("calm", 10_000, 30)
    );
    const ocular = {
      faceDetected: true,
      ambientLuma: 128,
    };

    assert.ok((estimateSnrDb(telemetry.spectrum) ?? -Infinity) >= 3);
    assert.equal(getLightingCondition(40), "dim");
    assert.equal(getLightingCondition(128), "typical");
    assert.equal(getLightingCondition(220), "bright");
    assert.equal(assessSignalGate(telemetry, ocular).passed, true);
    assert.match(
      assessSignalGate(telemetry, { ...ocular, ambientLuma: 30 }).reason,
      /light/i
    );
    assert.equal(
      assessSignalGate(telemetry, { ...ocular, ambientLuma: 30 }).passed,
      true
    );
    assert.ok(assessSignalGate(telemetry, ocular).signalQualityPercent >= 60);
    const userReportedQuality = assessSignalGate(
      {
        ...telemetry,
        sqi: 0.56,
        spectrum: [0.8, 1.1, 1.4, 1.7, 2.0, 2.3, 2.6].map(
          (freqHz, index) => ({
            freqHz,
            bpm: freqHz * 60,
            power: index === 3 ? 10 ** 1.06 : 1,
          })
        ),
      },
      ocular
    );
    assert.equal(userReportedQuality.signalQualityPercent, 35);
    assert.equal(userReportedQuality.signalUsable, true);
    assert.equal(userReportedQuality.passed, false);
    const tentativeSignal = {
      ...telemetry,
      sqi: 0.5,
      spectrum: [0.8, 1.1, 1.4, 1.7, 2.0, 2.3, 2.6].map((freqHz, index) => ({
        freqHz,
        bpm: freqHz * 60,
        power: index === 3 ? 10.72 : 1,
      })),
    };
    const weakConfidence = assessSignalGate(tentativeSignal, ocular);
    assert.equal(weakConfidence.snrDb, 10.3);
    assert.ok(weakConfidence.signalQualityPercent < 60);
    assert.equal(weakConfidence.passed, false);
    assert.equal(weakConfidence.signalUsable, true);
    assert.match(weakConfidence.reason, /interpretation paused/i);
    assert.match(
      assessSignalGate(
        { ...telemetry, signalQuality: "POOR" },
        ocular
      ).reason,
      /DSP quality/
    );
    assert.match(
      assessSignalGate(
        { ...telemetry, stabilizing: true },
        ocular
      ).reason,
      /stabilizing/i
    );
    assert.match(
      assessSignalGate(telemetry, {
        ...ocular,
        cameraFrameAgeMs: 1800,
      }).reason,
      /no new camera frame/i
    );
    assert.equal(
      assessSignalGate(telemetry, {
        ...ocular,
        cameraFrameAgeMs: 1800,
      }).passed,
      false
    );
    assert.match(
      assessSignalGate(telemetry, {
        ...ocular,
        cameraFrameRateHz: 8,
      }).reason,
      /frame rate is too low/i
    );
  });
});
