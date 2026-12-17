/**
 * Runs the small TensorFlow.js classifier and local feature attribution for
 * browser-resident biometric features; weights and predictions are not uploaded.
 */
import * as tf from "@tensorflow/tfjs";
import type {
  CognitivePrediction,
  CognitiveStateId,
  FeatureImportanceItem,
  PersonalBaseline,
} from "@/types/neuropulse";

export interface NeuroFeatureVector {
  bpm: number;
  rmssd: number;
  sqi: number;
  blinkRate: number;
  perclos: number;
  gazeVariance: number;
}

export interface StrainContributionSummary {
  label: string;
  percent: number;
}

export function summarizeStrainContributions(
  importances: readonly FeatureImportanceItem[]
): StrainContributionSummary[] {
  const groups = [
    { label: "RMSSD drop", features: ["RMSSD"] },
    { label: "PERCLOS / blink fatigue", features: ["PERCLOS", "BlinkRate"] },
    { label: "Head / gaze drift", features: ["GazeVariance"] },
  ] as const;
  const magnitudes = groups.map(({ features }) =>
    importances
      .filter((item) => (features as readonly string[]).includes(item.feature))
      .reduce((sum, item) => sum + Math.abs(item.contribution), 0)
  );
  const total = magnitudes.reduce((sum, magnitude) => sum + magnitude, 0);
  return groups.map(({ label }, index) => ({
    label,
    percent: total > 0 ? Math.round((magnitudes[index] / total) * 100) : 0,
  }));
}

export const STATE_METADATA: Record<
  CognitiveStateId,
  { label: string; description: string }
> = {
  focused: {
    label: "Focused-like feature pattern",
    description:
      "This short sample resembles the model's focused-like feature pattern; it does not establish a mental state.",
  },
  stress: {
    label: "Load-like feature pattern",
    description:
      "This short sample resembles the model's load-like feature pattern; it is not a stress or health assessment.",
  },
  fatigue: {
    label: "Fatigue-like feature pattern",
    description:
      "This short sample resembles the model's fatigue-like feature pattern; it does not determine alertness or fatigue.",
  },
};

const FEATURE_KEYS: {
  key: keyof NeuroFeatureVector;
  featureName: FeatureImportanceItem["feature"];
  label: string;
  mean: number;
  std: number;
}[] = [
  { key: "bpm", featureName: "BPM", label: "Heart Rate (BPM)", mean: 72, std: 20 },
  {
    key: "rmssd",
    featureName: "RMSSD",
    label: "HRV RMSSD (ms)",
    mean: 40,
    std: 20,
  },
  {
    key: "sqi",
    featureName: "SQI",
    label: "Signal Quality (SQI)",
    mean: 0.65,
    std: 0.25,
  },
  {
    key: "blinkRate",
    featureName: "BlinkRate",
    label: "Blink Rate (/min)",
    mean: 15,
    std: 7.5,
  },
  {
    key: "perclos",
    featureName: "PERCLOS",
    label: "PERCLOS Eyelid Closure (%)",
    mean: 10,
    std: 9,
  },
  {
    key: "gazeVariance",
    featureName: "GazeVariance",
    label: "Gaze & Head Instability",
    mean: 0.3,
    std: 0.24,
  },
];

export function normalizeFeatures(
  input: NeuroFeatureVector,
  personalBaseline?: PersonalBaseline
): number[] {
  return FEATURE_KEYS.map(({ key, mean, std }) => {
    const personalizedMean =
      key === "bpm"
        ? personalBaseline?.bpm
        : key === "rmssd"
          ? personalBaseline?.rmssd
          : key === "blinkRate"
            ? personalBaseline?.blinkRate
            : undefined;
    const z = (input[key] - (personalizedMean ?? mean)) / std;
    return Math.max(-3.5, Math.min(3.5, z));
  });
}

/**
 * Hand-set illustrative 6 -> 12 (ReLU) -> 3 (Softmax) baseline weights.
 * They are not trained or clinically validated model parameters.
 *
 * Feature order: [BPM_z, RMSSD_z, SQI_z, BlinkRate_z, PERCLOS_z, GazeVar_z]
 * Class order:   [focused, stress, fatigue]
 */
function buildCalibratedBaselineModel(): tf.LayersModel {
  const model = tf.sequential({
    layers: [
      tf.layers.dense({
        inputShape: [6],
        units: 12,
        activation: "relu",
        name: "neuro_hidden_1",
      }),
      tf.layers.dense({
        units: 3,
        activation: "softmax",
        name: "cognitive_state_probs",
      }),
    ],
  });

  // 12 neuro-physiological feature detector units:
  // Units 0-3: Optimal Flow / Vagal Balance detectors
  // Units 4-7: Sympathetic Stress / High Cognitive Load detectors
  // Units 8-11: Neural Fatigue / Vigilance Decay detectors
  // Shape [6, 12]
  const w1Data = [
    // u0   u1    u2    u3    u4    u5    u6    u7    u8    u9   u10   u11
    [-0.4, -0.2,  0.0, -0.3,  1.4,  1.0,  0.4,  0.8, -0.3,  0.0, -0.2,  0.0], // BPM_z
    [ 1.4,  0.8,  0.5,  0.6, -1.5, -1.2, -0.6, -1.0, -0.2, -0.3,  0.0, -0.2], // RMSSD_z
    [ 0.3,  0.4,  0.2,  0.2,  0.1,  0.0,  0.2,  0.1,  0.0,  0.1,  0.0,  0.1], // SQI_z
    [ 0.1,  0.2, -0.1,  0.0, -0.4, -1.2, -0.8, -0.5,  0.5,  0.9,  0.2,  0.4], // BlinkRate_z
    [-0.8, -1.0, -0.9, -0.6, -0.4, -0.5, -0.3, -0.2,  1.8,  1.4,  1.6,  1.0], // PERCLOS_z
    [-0.9, -0.7, -1.1, -0.5,  0.2,  0.3,  0.4,  0.1,  1.0,  1.1,  1.5,  1.3], // GazeVar_z
  ];

  // Bias [12]
  const b1Data = [0.6, 0.5, 0.4, 0.3, 0.1, 0.0, 0.0, -0.1, -0.2, -0.3, -0.3, -0.2];

  // Shape [12, 3]: columns correspond to [focused, stress, fatigue]
  const w2Data = [
    [ 1.35, -0.85, -0.65], // u0: high RMSSD + low PERCLOS/gaze
    [ 1.15, -0.65, -0.55], // u1: steady eyes + good SQI
    [ 1.05, -0.45, -0.75], // u2: low gaze variance + low PERCLOS
    [ 0.90, -0.55, -0.45], // u3: parasympathetic tone
    [-0.95,  1.45, -0.50], // u4: high BPM + suppressed RMSSD
    [-0.80,  1.35, -0.45], // u5: suppressed RMSSD + reduced blinks
    [-0.50,  1.05, -0.30], // u6: blink suppression + arousal
    [-0.75,  1.15, -0.40], // u7: sympathetic cardiac shift
    [-0.85, -0.55,  1.55], // u8: elevated PERCLOS + gaze drift
    [-0.65, -0.50,  1.30], // u9: frequent/slow blinks + PERCLOS
    [-0.90, -0.40,  1.50], // u10: PERCLOS + high gaze instability
    [-0.60, -0.30,  1.15], // u11: vigilance decay drift
  ];

  const b2Data = [0.1, 0.0, -0.15];

  const w1 = tf.tensor2d(w1Data, [6, 12]);
  const b1 = tf.tensor1d(b1Data);
  const w2 = tf.tensor2d(w2Data, [12, 3]);
  const b2 = tf.tensor1d(b2Data);

  model.layers[0].setWeights([w1, b1]);
  model.layers[1].setWeights([w2, b2]);

  w1.dispose();
  b1.dispose();
  w2.dispose();
  b2.dispose();

  return model;
}

export class NeuroCognitiveClassifier {
  private model: tf.LayersModel | null = null;
  private modelSource: "baseline" | "custom" = "baseline";
  private initPromise: Promise<void> | null = null;

  async init(): Promise<void> {
    if (this.model) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      await tf.ready();
      this.model = buildCalibratedBaselineModel();
      this.modelSource = "baseline";
    })();

    return this.initPromise;
  }

  /**
   * Clean hook for swapping in custom Python-trained tensorflowjs_converter weights
   * (e.g., `/models/model.json`). Validates inputShape [null, 6].
   */
  async loadCustomModel(modelUrl = "/models/model.json"): Promise<void> {
    await tf.ready();
    const loaded = await tf.loadLayersModel(modelUrl);
    const inputShape = loaded.inputs[0]?.shape;
    if (!inputShape || inputShape[inputShape.length - 1] !== 6) {
      loaded.dispose();
      throw new Error(
        `Custom model input shape must end in 6, got ${JSON.stringify(inputShape)}`
      );
    }

    if (this.model) {
      this.model.dispose();
    }
    this.model = loaded;
    this.modelSource = "custom";
  }

  resetToBaseline(): void {
    if (this.model) {
      this.model.dispose();
    }
    this.model = buildCalibratedBaselineModel();
    this.modelSource = "baseline";
  }

  predict(
    features: NeuroFeatureVector,
    personalBaseline?: PersonalBaseline
  ): CognitivePrediction {
    if (!this.model) {
      throw new Error("NeuroCognitiveClassifier not initialized. Call init() first.");
    }

    const norm = normalizeFeatures(features, personalBaseline);
    const classes: CognitiveStateId[] = ["focused", "stress", "fatigue"];
    const forwardPassStart = performance.now();

    const {
      probs,
      classScores: outputScores,
      layerActivations,
    } = tf.tidy(() => {
      const input = tf.tensor2d([norm], [1, 6]);
      let output: tf.Tensor = input;
      const activations: number[][] = [];
      let outputClassScores: number[] = [];

      for (const [index, layer] of this.model!.layers.entries()) {
        if (index === this.model!.layers.length - 1) {
          outputClassScores = Array.from(
            this.getClassScores(input).dataSync()
          );
        }
        const layerOutput = layer.apply(output, { training: false });
        if (Array.isArray(layerOutput)) {
          throw new Error("Neural activity tracing requires single-output layers.");
        }
        output = layerOutput as tf.Tensor;
        activations.push(Array.from(output.dataSync()));
      }

      return {
        probs: activations[activations.length - 1] ?? [],
        classScores: outputClassScores,
        layerActivations: activations,
      };
    });
    const forwardPassMs = performance.now() - forwardPassStart;

    const pFocused = probs[0] ?? 0.34;
    const pStress = probs[1] ?? 0.33;
    const pFatigue = probs[2] ?? 0.33;

    let bestIdx = 0;
    if (pStress > probs[bestIdx]) bestIdx = 1;
    if (pFatigue > probs[bestIdx]) bestIdx = 2;

    const predictedState = classes[bestIdx];
    const baseProb = probs[bestIdx];

    // Local sensitivity attribution (perturbing each normalized feature toward neutral 0
    // or finite-difference sensitivity) to explain WHY the model chose this state.
    const featureImportances = this.computeAttributions(
      norm,
      bestIdx,
      outputScores[bestIdx] ?? baseProb
    );

    return {
      state: predictedState,
      label: STATE_METADATA[predictedState].label,
      probabilities: {
        focused: Number(pFocused.toFixed(3)),
        stress: Number(pStress.toFixed(3)),
        fatigue: Number(pFatigue.toFixed(3)),
      },
      confidence: Number(baseProb.toFixed(3)),
      cognitiveStrainIndex: Math.round(
        (pStress + pFatigue) * 100
      ),
      featureImportances,
      modelSource: this.modelSource,
      inferenceTrace: {
        inputValues: FEATURE_KEYS.map(({ key }) => features[key]),
        normalizedInputs: norm,
        layerActivations,
        forwardPassMs,
      },
    };
  }

  private computeAttributions(
    norm: number[],
    targetClassIdx: number,
    baseScore: number
  ): FeatureImportanceItem[] {
    const items = tf.tidy(() => {
      const batchInputs: number[][] = [];
      for (let j = 0; j < 6; j++) {
        const ablated = [...norm];
        ablated[j] = 0;
        batchInputs.push(ablated);
      }
      const batchTensor = tf.tensor2d(batchInputs, [6, 6]);
      const scores = this.getClassScores(batchTensor).arraySync() as number[][];

      return FEATURE_KEYS.map((meta, idx) => {
        const neutralScore = scores[idx][targetClassIdx] ?? baseScore;
        const contribution = baseScore - neutralScore;
        return {
          feature: meta.featureName,
          label: meta.label,
          normalizedValue: Number(norm[idx].toFixed(2)),
          contribution: Number(contribution.toFixed(3)),
          direction: (contribution >= 0 ? "supports" : "opposes") as
            | "supports"
            | "opposes",
        };
      });
    });

    return items.sort(
      (a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)
    );
  }

  private getClassScores(input: tf.Tensor): tf.Tensor {
    const layers = this.model!.layers;
    let output: tf.Tensor = input;

    for (let index = 0; index < layers.length - 1; index++) {
      const layerOutput = layers[index].apply(output, { training: false });
      if (Array.isArray(layerOutput)) {
        throw new Error("Feature attribution requires single-output layers.");
      }
      output = layerOutput as tf.Tensor;
    }

    const outputLayer = layers[layers.length - 1];
    const config = outputLayer.getConfig() as { activation?: string };
    if (
      outputLayer.getClassName() === "Dense" &&
      config.activation === "softmax"
    ) {
      const weights = outputLayer.getWeights();
      if (weights.length >= 2) {
        return tf.matMul(output, weights[0]).add(weights[1]);
      }
    }

    const scores = outputLayer.apply(output, { training: false });
    if (Array.isArray(scores)) {
      throw new Error("Feature attribution requires single-output layers.");
    }
    return scores as tf.Tensor;
  }

  dispose(): void {
    if (this.model) {
      this.model.dispose();
      this.model = null;
      this.initPromise = null;
    }
  }
}

/**
 * Integrates screen-slump posture drift into the 3-state cognitive prediction
 * without altering the 6-feature TensorFlow.js model signature.
 */
export function applyPostureFatigueAdjustment(
  prediction: CognitivePrediction,
  postureScore: number,
  isSlumping: boolean
): CognitivePrediction {
  if (!isSlumping || postureScore >= 70) {
    return prediction;
  }

  // Up to +0.22 fatigue boost for severe sustained screen-slump
  const slumpSeverity = Math.max(0, Math.min(1, (70 - postureScore) / 50));
  const boost = slumpSeverity * 0.22;

  const rawFocused = Math.max(0.01, prediction.probabilities.focused * (1 - slumpSeverity * 0.45));
  const rawStress = Math.max(0.01, prediction.probabilities.stress * (1 - slumpSeverity * 0.25));
  const rawFatigue = prediction.probabilities.fatigue + boost;
  const sum = rawFocused + rawStress + rawFatigue;

  const probabilities = {
    focused: Number((rawFocused / sum).toFixed(3)),
    stress: Number((rawStress / sum).toFixed(3)),
    fatigue: Number((rawFatigue / sum).toFixed(3)),
  };

  let state: CognitiveStateId = "focused";
  if (probabilities.stress > probabilities[state]) state = "stress";
  if (probabilities.fatigue > probabilities[state]) state = "fatigue";

  return {
    ...prediction,
    state,
    label: STATE_METADATA[state].label,
    probabilities,
    confidence: probabilities[state],
    cognitiveStrainIndex: Math.round(
      (probabilities.stress + probabilities.fatigue) * 100
    ),
  };
}
