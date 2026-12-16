import type {
  DemoPresetId,
  OcularMetrics,
  RgbSample,
} from "@/types/neuropulse";

export interface SyntheticPresetConfig {
  id: DemoPresetId;
  name: string;
  subtitle: string;
  targetBpm: number;
  targetRmssdMs: number;
  rsaFreqHz: number; // respiratory modulation frequency (Hz)
  blinkRatePerMin: number;
  perclosPct: number;
  gazeVariance: number;
  avgBlinkDurationMs: number;
  motionNoiseAmp: number;
}

export const DEMO_PRESETS: Record<DemoPresetId, SyntheticPresetConfig> = {
  calm: {
    id: "calm",
    name: "Calm Baseline",
    subtitle: "High vagal tone · Steady gaze · Optimal flow",
    targetBpm: 66,
    targetRmssdMs: 62,
    rsaFreqHz: 0.22,
    blinkRatePerMin: 15,
    perclosPct: 4.5,
    gazeVariance: 0.14,
    avgBlinkDurationMs: 145,
    motionNoiseAmp: 0.004,
  },
  stress: {
    id: "stress",
    name: "Exam Stress",
    subtitle: "Sympathetic arousal · Suppressed HRV · Reduced blinks",
    targetBpm: 102,
    targetRmssdMs: 18,
    rsaFreqHz: 0.30,
    blinkRatePerMin: 7.5,
    perclosPct: 2.2,
    gazeVariance: 0.34,
    avgBlinkDurationMs: 110,
    motionNoiseAmp: 0.008,
  },
  fatigue: {
    id: "fatigue",
    name: "Late-Night Fatigue",
    subtitle: "Elevated PERCLOS · Slow blinks · Vigilance decay",
    targetBpm: 61,
    targetRmssdMs: 32,
    rsaFreqHz: 0.19,
    blinkRatePerMin: 26,
    perclosPct: 28.5,
    gazeVariance: 0.72,
    avgBlinkDurationMs: 340,
    motionNoiseAmp: 0.011,
  },
};

/**
 * Stateful physiological rPPG + ocular simulator.
 * Models hemoglobin optical absorption across R/G/B skin reflectance,
 * respiratory sinus arrhythmia (HRV), common-mode specular illumination noise,
 * and realistic eyelid blink kinematics.
 */
export class SyntheticPhysioGenerator {
  private preset: DemoPresetId = "calm";
  private phaseRad = 0;
  private lastTimestampMs: number | null = null;
  private startTimestampMs: number | null = null;
  private resonanceBoost = 0; // 0..1 when breathing pacer is active

  setPreset(preset: DemoPresetId): void {
    this.preset = preset;
  }

  setResonanceBoost(boost01: number): void {
    this.resonanceBoost = Math.max(0, Math.min(1, boost01));
  }

  reset(): void {
    this.phaseRad = 0;
    this.lastTimestampMs = null;
    this.startTimestampMs = null;
    this.resonanceBoost = 0;
  }

  nextFrame(timestampMs: number): {
    rgb: RgbSample;
    ocular: OcularMetrics;
  } {
    if (this.startTimestampMs === null) {
      this.startTimestampMs = timestampMs;
    }
    const dtSec =
      this.lastTimestampMs !== null
        ? Math.max(0.001, (timestampMs - this.lastTimestampMs) / 1000)
        : 1 / 30;
    this.lastTimestampMs = timestampMs;

    const cfg = DEMO_PRESETS[this.preset];
    const tSec = (timestampMs - this.startTimestampMs) / 1000;

    // During 0.1 Hz resonance breathing exercise, BPM eases slightly and HRV amplitude rises
    const effectiveBpm = cfg.targetBpm - this.resonanceBoost * 8;
    const effectiveRmssd = cfg.targetRmssdMs + this.resonanceBoost * 24;
    const effectiveRsaHz =
      cfg.rsaFreqHz * (1 - this.resonanceBoost) + 0.1 * this.resonanceBoost;

    // Convert target RMSSD (ms) into instantaneous HR modulation depth around mean BPM.
    // For sinusoidal IBI(t) = IBI0 + A * sin(2*pi*f_resp*t),
    // successive difference dIBI ~= A * 2*pi*f_resp*IBI0 * cos(...), so RMS ~= (A * 2*pi*f_resp*IBI0)/sqrt(2).
    const meanIbiSec = 60 / effectiveBpm;
    const rsaFactor = 2 * Math.PI * effectiveRsaHz * meanIbiSec;
    const targetIbiModSec =
      ((effectiveRmssd / 1000) * Math.SQRT2) / Math.max(0.25, rsaFactor);
    const freqModBpm =
      (targetIbiModSec / meanIbiSec) * effectiveBpm * Math.sin(2 * Math.PI * effectiveRsaHz * tSec);

    const instFreqHz = Math.max(0.65, (effectiveBpm + freqModBpm) / 60);
    this.phaseRad += 2 * Math.PI * instFreqHz * dtSec;

    // Asymmetric cardiac BVP waveform: sharp systolic peak + subtle dicrotic notch
    const bvp =
      0.78 * Math.sin(this.phaseRad) +
      0.24 * Math.sin(2 * this.phaseRad - 0.55) +
      0.08 * Math.sin(3 * this.phaseRad - 1.1);

    // Common-mode specular / lighting drift (which POS cancels)
    const specularNoise =
      cfg.motionNoiseAmp *
      (0.6 * Math.sin(2 * Math.PI * 0.37 * tSec) +
        0.4 * Math.cos(2 * Math.PI * 1.13 * tSec));

    // Hemoglobin absorption weighting: Green strongest, Blue moderate, Red weakest
    const pulseScale = 0.0085;
    const rMean = 176;
    const gMean = 138;
    const bMean = 114;

    const r = rMean * (1 + specularNoise + 0.22 * pulseScale * bvp);
    const g = gMean * (1 + specularNoise + 1.0 * pulseScale * bvp);
    const b = bMean * (1 + specularNoise + 0.44 * pulseScale * bvp);

    // Synthetic ocular kinematics synchronized with preset
    const blinkPeriodSec = 60 / Math.max(1, cfg.blinkRatePerMin);
    const blinkPhase = (tSec % blinkPeriodSec) / blinkPeriodSec;
    const blinkDurSec = cfg.avgBlinkDurationMs / 1000;
    const blinkDuty = Math.min(0.45, blinkDurSec / blinkPeriodSec);
    const isBlinking = blinkPhase < blinkDuty;

    const earDrop = isBlinking
      ? Math.sin((blinkPhase / blinkDuty) * Math.PI) * 0.85
      : 0;
    const baseOpen = cfg.id === "fatigue" ? 0.72 : 0.94;
    const ear = Math.max(0.05, baseOpen - earDrop);

    const headPitchDeg =
      (cfg.id === "fatigue" ? 7.5 : 1.5) * Math.sin(2 * Math.PI * 0.18 * tSec) +
      (cfg.id === "fatigue" ? -4.0 : 0);
    const headYawDeg =
      (cfg.id === "stress" ? 4.2 : 1.8) * Math.cos(2 * Math.PI * 0.25 * tSec);

    return {
      rgb: { timestamp: timestampMs, r, g, b },
      ocular: {
        blinkRate: Number(
          (cfg.blinkRatePerMin + Math.sin(tSec * 0.4) * 0.8).toFixed(1)
        ),
        perclos: Number(
          Math.max(0, cfg.perclosPct + Math.sin(tSec * 0.3) * 1.1).toFixed(1)
        ),
        gazeVariance: Number(
          Math.max(
            0.03,
            Math.min(1, cfg.gazeVariance + Math.sin(tSec * 0.7) * 0.04)
          ).toFixed(2)
        ),
        avgBlinkDurationMs: cfg.avgBlinkDurationMs,
        earLeft: Number(ear.toFixed(2)),
        earRight: Number(ear.toFixed(2)),
        isBlinking,
        headPitchDeg: Number(headPitchDeg.toFixed(1)),
        headYawDeg: Number(headYawDeg.toFixed(1)),
        chromaMaskCoverage: 0.94,
        ambientLuma: 128,
        roiLuma: 128,
        isLowLight: false,
        postureScore:
          cfg.id === "fatigue"
            ? Math.round(52 + Math.sin(tSec * 0.4) * 5)
            : cfg.id === "stress"
              ? Math.round(82 + Math.sin(tSec * 0.5) * 4)
              : 94,
        forwardSlumpPct: cfg.id === "fatigue" ? 14.5 : cfg.id === "stress" ? 5.2 : 1.2,
        verticalDropPct: cfg.id === "fatigue" ? 8.4 : cfg.id === "stress" ? 2.1 : 0.4,
        isSlumping: cfg.id === "fatigue",
        postureCalibrated: true,
        faceDetected: true,
      },
    };
  }
}

/**
 * Generates an entire deterministic synthetic RGB window for unit testing.
 */
export function generateSyntheticWindow(
  preset: DemoPresetId,
  durationMs = 10_000,
  fps = 30
): RgbSample[] {
  const gen = new SyntheticPhysioGenerator();
  gen.setPreset(preset);
  const samples: RgbSample[] = [];
  const stepMs = 1000 / fps;
  const totalFrames = Math.round(durationMs / stepMs);
  for (let i = 0; i <= totalFrames; i++) {
    const { rgb } = gen.nextFrame(10_000 + i * stepMs);
    samples.push(rgb);
  }
  return samples;
}
