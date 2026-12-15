/**
 * Aggregates local reference-vitals trials and serializes explicit CSV exports;
 * it contains numeric research observations only and performs no network calls.
 */
import type { SignalQualityLevel } from "@/types/neuropulse";

export type LightingCondition = "dim" | "typical" | "bright";
export type SkinToneCategory = "I" | "II" | "III" | "IV" | "V" | "VI";

export interface BenchmarkMeasurement {
  timestamp: number;
  lightingCondition: LightingCondition;
  referenceDevice: string;
  referenceBpm: number;
  neuroPulseBpm: number;
  absoluteErrorBpm: number | null;
  signalQuality: SignalQualityLevel;
  gatePassed: boolean;
  sqi: number;
  snrDb: number | null;
  ambientLuma: number;
  skinToneCategory?: SkinToneCategory | null;
}

export interface BenchmarkSummary {
  lightingCondition: LightingCondition;
  attempts: number;
  qualifiedSamples: number;
  meanAbsoluteErrorBpm: number | null;
  meanSnrDb: number | null;
}

export interface SkinToneBenchmarkSummary {
  skinToneCategory: SkinToneCategory;
  attempts: number;
  qualifiedSamples: number;
  meanAbsoluteErrorBpm: number | null;
}

const CONDITIONS: LightingCondition[] = ["dim", "typical", "bright"];
const SKIN_TONE_CATEGORIES: SkinToneCategory[] = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
];

export function summarizeBenchmark(
  measurements: readonly BenchmarkMeasurement[]
): BenchmarkSummary[] {
  return CONDITIONS.map((lightingCondition) => {
    const group = measurements.filter(
      (measurement) => measurement.lightingCondition === lightingCondition
    );
    const qualified = group.filter(
      (measurement) => measurement.absoluteErrorBpm !== null
    );
    const snrValues = group
      .map((measurement) => measurement.snrDb)
      .filter((snr): snr is number => snr !== null && Number.isFinite(snr));

    return {
      lightingCondition,
      attempts: group.length,
      qualifiedSamples: qualified.length,
      meanAbsoluteErrorBpm:
        qualified.length > 0
          ? Number(
              (
                qualified.reduce(
                  (sum, measurement) =>
                    sum + (measurement.absoluteErrorBpm ?? 0),
                  0
                ) / qualified.length
              ).toFixed(2)
            )
          : null,
      meanSnrDb:
        snrValues.length > 0
          ? Number(
              (
                snrValues.reduce((sum, snr) => sum + snr, 0) /
                snrValues.length
              ).toFixed(1)
            )
          : null,
    };
  });
}

export function summarizeBenchmarkBySkinTone(
  measurements: readonly BenchmarkMeasurement[]
): SkinToneBenchmarkSummary[] {
  return SKIN_TONE_CATEGORIES.map((skinToneCategory) => {
    const group = measurements.filter(
      (measurement) => measurement.skinToneCategory === skinToneCategory
    );
    const qualified = group.filter(
      (measurement) => measurement.absoluteErrorBpm !== null
    );
    return {
      skinToneCategory,
      attempts: group.length,
      qualifiedSamples: qualified.length,
      meanAbsoluteErrorBpm:
        qualified.length === 0
          ? null
          : Number(
              (
                qualified.reduce(
                  (sum, measurement) =>
                    sum + (measurement.absoluteErrorBpm ?? 0),
                  0
                ) / qualified.length
              ).toFixed(2)
            ),
    };
  });
}

function escapeCsv(value: string | number | boolean | null): string {
  const text = value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function serializeBenchmarkCsv(
  measurements: readonly BenchmarkMeasurement[]
): string {
  const header = [
    "timestamp_iso",
    "lighting_condition",
    "reference_device",
    "reference_bpm",
    "neuropulse_bpm",
    "absolute_error_bpm",
    "signal_quality",
    "gate_passed",
    "sqi",
    "snr_db",
    "ambient_luma",
    "skin_tone_fitzpatrick",
  ];
  const rows = measurements.map((measurement) =>
    [
      new Date(measurement.timestamp).toISOString(),
      measurement.lightingCondition,
      measurement.referenceDevice,
      measurement.referenceBpm,
      measurement.neuroPulseBpm,
      measurement.absoluteErrorBpm,
      measurement.signalQuality,
      measurement.gatePassed,
      measurement.sqi,
      measurement.snrDb,
      measurement.ambientLuma,
      measurement.skinToneCategory ?? "",
    ]
      .map(escapeCsv)
      .join(",")
  );

  return [header.join(","), ...rows].join("\r\n");
}
