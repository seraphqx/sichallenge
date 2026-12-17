/**
 * Shared local-only contracts for camera samples, worker telemetry, inference,
 * and study summaries; no type introduces a network or persistence boundary.
 */
export type SignalQualityLevel = "POOR" | "CALIBRATING" | "LOCKED";

export type CognitiveStateId = "focused" | "stress" | "fatigue";

export type DemoPresetId = "calm" | "stress" | "fatigue";

export type InputMode = "webcam" | "demo";

export interface RoiRgbPatch {
  r: number;
  g: number;
  b: number;
  weight: number; // 0..1 geometric visibility & skin quality weight
}

export interface RgbSample {
  timestamp: number; // ms (monotonic performance.now or epoch ms)
  r: number;
  g: number;
  b: number;
  motionArtifact?: boolean;
  rois?: {
    forehead?: RoiRgbPatch;
    leftCheek?: RoiRgbPatch;
    rightCheek?: RoiRgbPatch;
  };
}

export interface SpectrumBin {
  freqHz: number;
  bpm: number;
  power: number;
}

export interface DspTelemetry {
  bpm: number;
  rmssd: number; // ms
  vagalToneScore: number; // 0-100
  sqi: number; // 0-1
  signalQuality: SignalQualityLevel;
  bvpWaveform: number[]; // latest filtered BVP samples (30 Hz)
  bvpTimestamps: number[];
  peakIndices: number[]; // indices in bvpWaveform corresponding to systolic peaks
  ibiList: number[]; // ms
  spectrum: SpectrumBin[];
  bufferFillRatio: number; // 0-1
  sampleRateHz: number;
  stabilizing?: boolean;
  selectedMethod?: "POS" | "CHROM" | "GREEN";
  methodAgreement?: number; // fraction of extraction methods within 6 BPM
  roiAgreement?: number; // fraction of facial ROIs within 6 BPM
  roiContributionWeights?: {
    forehead: number;
    leftCheek: number;
    rightCheek: number;
  };
}

export interface OcularMetrics {
  blinkRate: number; // blinks / min
  perclos: number; // 0-100 %
  gazeVariance: number; // normalized head/gaze instability 0-1
  avgBlinkDurationMs: number;
  earLeft: number;
  earRight: number;
  isBlinking: boolean;
  headPitchDeg: number;
  headYawDeg: number;
  chromaMaskCoverage: number; // diagnostic only; not used to select or weight pulse pixels
  ambientLuma: number; // 0-255 median frame-corner luminance used as a room-light proxy
  roiLuma?: number; // 0-255 facial ROI luminance; not a skin-tone or lighting gate
  isLowLight: boolean;
  postureScore: number; // 0-100 (100 = upright calibrated baseline)
  forwardSlumpPct: number; // % increase in inter-ocular scale (screen lean)
  verticalDropPct: number; // downward nose-bridge drop vs baseline
  isSlumping: boolean;
  postureCalibrated: boolean;
  faceDetected: boolean;
  faceWidthRatio?: number;
  headMotionVelocity?: number;
  motionArtifact?: boolean;
  cameraFrameAgeMs?: number;
  cameraFrameRateHz?: number;
}

export interface FeatureImportanceItem {
  feature: "BPM" | "RMSSD" | "SQI" | "BlinkRate" | "PERCLOS" | "GazeVariance";
  label: string;
  normalizedValue: number;
  contribution: number; // signed or magnitude impact on predicted state
  direction: "supports" | "opposes";
}

export interface PersonalBaseline {
  bpm: number;
  rmssd: number;
  blinkRate: number;
}

export interface CognitivePrediction {
  state: CognitiveStateId;
  label: string;
  probabilities: {
    focused: number;
    stress: number;
    fatigue: number;
  };
  confidence: number;
  cognitiveStrainIndex: number;
  featureImportances: FeatureImportanceItem[];
  modelSource: "baseline" | "custom";
  inferenceTrace?: NeuralInferenceTrace;
}

export interface NeuralInferenceTrace {
  inputValues: number[];
  normalizedInputs: number[];
  layerActivations: number[][];
  forwardPassMs: number;
}

export interface WorkerInboundMessage {
  type: "sample" | "reset" | "start-heartbeat" | "stop-heartbeat";
  sample?: RgbSample;
  intervalMs?: number;
}

export interface WorkerOutboundMessage {
  type: "telemetry" | "heartbeat";
  telemetry?: DspTelemetry;
  timestamp?: number;
}

export interface SessionSnapshot {
  timestamp: number; // epoch ms
  bpm: number;
  rmssd: number;
  vagalToneScore: number;
  cognitiveState: CognitiveStateId;
  postureScore: number;
  breathingResetActive?: boolean;
}

export interface BreathingResetRecord {
  timestamp: number;
  baselineRmssd: number;
  finalRmssd: number;
  deltaRmssd: number;
  recoveryScore?: number;
}

export interface BreathingSessionSummary {
  active: boolean;
  elapsedSec: number;
  totalSec: number;
  phase: "inhale" | "exhale";
  phaseProgress: number; // 0-1
  baselineRmssd: number | null;
  currentRmssd: number;
  rmssdDelta: number;
  completed: boolean;
}
