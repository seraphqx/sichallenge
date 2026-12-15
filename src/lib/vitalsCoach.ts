/**
 * Defines the contextual vitals request/response contract and on-device fallback;
 * fallback calculations use only supplied numbers and never call a remote service.
 */
export const VITALS_CONTEXTS = [
  "Resting",
  "Studying / Stressed",
  "Post-Workout",
  "Caffeinated",
  "Tired",
] as const;

export type VitalsContext = (typeof VITALS_CONTEXTS)[number];

export interface VitalsCoachInput {
  bpm: number;
  rmssd: number;
  confidencePercent: number;
  context: VitalsContext;
}

export interface VitalsCoachResponse {
  explanation: string;
  recoveryTip: string;
  source: "local-fallback" | "configured-ai";
}

export function isVitalsContext(value: unknown): value is VitalsContext {
  return (
    typeof value === "string" &&
    VITALS_CONTEXTS.includes(value as VitalsContext)
  );
}

export function createLocalVitalsFallback(
  input: VitalsCoachInput
): VitalsCoachResponse {
  const confidenceNote =
    input.confidencePercent < 60
      ? "Signal confidence is below the 60% reading threshold, so treat these values as especially uncertain. "
      : `Signal confidence is ${input.confidencePercent}%; webcam pulse estimates can still vary with motion, lighting, and camera conditions. `;
  const rmssdMeaning =
    input.rmssd < 25
      ? "The measured RMSSD is relatively low in this sample"
      : input.rmssd < 50
        ? "The measured RMSSD is in a middle range for this sample"
        : "The measured RMSSD is relatively higher in this sample";
  const contextNote: Record<VitalsContext, string> = {
    Resting: "while resting",
    "Studying / Stressed": "during study or perceived stress",
    "Post-Workout": "after exercise, when heart rate may remain elevated",
    Caffeinated: "after caffeine, which can affect heart rate differently across people",
    Tired: "while tired, when fatigue and recovery are not captured by one reading",
  };
  const explanation =
    `${confidenceNote}Heart rate is ${Math.round(input.bpm)} BPM. ${rmssdMeaning} ${contextNote[input.context]}. These are short-window wellness estimates, not a diagnosis or a comparison to a personal medical baseline.`;
  const recoveryTip =
    input.context === "Post-Workout"
      ? "For one minute, sit comfortably and let your breathing return naturally toward an easy, unforced pace; stop if you feel unwell."
      : input.context === "Tired"
        ? "For one minute, look away from the screen, relax your shoulders, and take comfortable breaths without trying to force a particular rate."
        : "For one minute, sit comfortably and try a gentle inhale followed by a slightly longer, relaxed exhale; stop if you feel dizzy or uncomfortable.";

  return {
    explanation,
    recoveryTip,
    source: "local-fallback",
  };
}
