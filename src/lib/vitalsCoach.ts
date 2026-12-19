/**
 * Defines local contextual-coach inputs and a rule-based wellness explanation.
 * It processes numbers supplied by the browser and never calls a remote service.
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
  signalQualityPercent: number;
  context: VitalsContext;
  personalBaseline?: {
    bpm: number;
    rmssd: number;
  };
}

export interface VitalsCoachResponse {
  explanation: string;
  recoveryTip: string;
  source: "local-fallback";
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
  if (input.signalQualityPercent < 60) {
    return {
      explanation:
        `This sample's signal-quality score is ${input.signalQualityPercent}%, below the prototype's 60% interpretation threshold. A pulse pattern may be detectable, but BPM and RMSSD are too uncertain for context-specific interpretation. This score measures signal quality, not skin tone and not the probability that a reading is correct.`,
      recoveryTip:
        "If you want another reading, try steady, diffuse light facing you, avoid a bright window behind you, center your face comfortably in the frame, and sit still. You can also use the study tools without a camera reading. Do not rely on this estimate if the score remains low.",
      source: "local-fallback",
    };
  }

  const confidenceNote =
    `The uncalibrated signal-quality score is ${input.signalQualityPercent}%; webcam pulse estimates can still vary with motion, lighting, and camera conditions. `;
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
  const bpmAboveBaseline =
    input.personalBaseline && input.bpm >= input.personalBaseline.bpm + 15;
  const explanation =
    `${confidenceNote}Heart rate is ${Math.round(input.bpm)} BPM. ${
      bpmAboveBaseline
        ? `That is higher than this session's resting baseline (${input.personalBaseline?.bpm} BPM); heart rate can rise for many reasons, and this tool cannot identify the cause. `
        : ""
    }${rmssdMeaning} ${contextNote[input.context]}. These are short-window wellness estimates, not a diagnosis.`;
  const recoveryTip = bpmAboveBaseline
    ? "If it feels useful, pause studying for a minute, sit comfortably, and let your breathing settle naturally. Recheck only when you feel ready; seek help from a trusted adult or clinician if you feel unwell."
    : input.context === "Post-Workout"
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
