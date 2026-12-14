import type { PersonalBaseline } from "@/types/neuropulse";

export const PERSONAL_CALIBRATION_DURATION_MS = 30_000;
export const PERSONAL_CALIBRATION_MIN_SAMPLES = 20;

export interface PersonalBaselineSample {
  bpm: number;
  rmssd: number;
  blinkRate: number;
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
  const valid = samples.filter(
    (sample) =>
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

  if (valid.length < PERSONAL_CALIBRATION_MIN_SAMPLES) return null;

  return {
    bpm: Number(median(valid.map((sample) => sample.bpm)).toFixed(1)),
    rmssd: Number(median(valid.map((sample) => sample.rmssd)).toFixed(1)),
    blinkRate: Number(
      median(valid.map((sample) => sample.blinkRate)).toFixed(1)
    ),
  };
}
