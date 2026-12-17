/**
 * Validates and summarizes local resting HR, RMSSD, and blink samples into a
 * personal baseline; it uses only in-memory measurements and performs no I/O.
 */
import type { PersonalBaseline } from "@/types/neuropulse";

export const PERSONAL_CALIBRATION_DURATION_MS = 30_000;
export const PERSONAL_CALIBRATION_MAX_DURATION_MS = 90_000;
export const PERSONAL_CALIBRATION_MIN_SAMPLES = 20;

export interface PersonalBaselineSample {
  bpm: number;
  rmssd: number;
  blinkRate: number;
}

export function isValidPersonalBaselineSample(
  sample: PersonalBaselineSample
): boolean {
  return (
    Number.isFinite(sample.bpm) &&
    sample.bpm >= 45 &&
    sample.bpm <= 180 &&
    Number.isFinite(sample.rmssd) &&
    sample.rmssd > 0 &&
    sample.rmssd <= 300 &&
    Number.isFinite(sample.blinkRate) &&
    sample.blinkRate >= 0 &&
    sample.blinkRate <= 90
  );
}

export function getPersonalCalibrationPhase(
  sampleCount: number,
  elapsedMs: number
): "collecting" | "ready" | "timed-out" {
  if (
    sampleCount >= PERSONAL_CALIBRATION_MIN_SAMPLES &&
    elapsedMs >= PERSONAL_CALIBRATION_DURATION_MS
  ) {
    return "ready";
  }
  if (elapsedMs >= PERSONAL_CALIBRATION_MAX_DURATION_MS) return "timed-out";
  return "collecting";
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

export function derivePersonalBaseline(
  samples: readonly PersonalBaselineSample[]
): PersonalBaseline | null {
  const valid = samples.filter(isValidPersonalBaselineSample);

  if (valid.length < PERSONAL_CALIBRATION_MIN_SAMPLES) return null;

  return {
    bpm: Number(median(valid.map((sample) => sample.bpm)).toFixed(1)),
    rmssd: Number(median(valid.map((sample) => sample.rmssd)).toFixed(1)),
    blinkRate: Number(
      median(valid.map((sample) => sample.blinkRate)).toFixed(1)
    ),
  };
}
