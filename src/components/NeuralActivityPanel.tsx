/**
 * Renders the local NeuroPulse model's input, activation, output, and feature-influence trace.
 * Receives an in-memory prediction and personalization flag; it performs no network or storage I/O.
 */
"use client";

import type { CognitivePrediction } from "@/types/neuropulse";

interface NeuralActivityPanelProps {
  prediction: CognitivePrediction | null;
  personalized: boolean;
}

const INPUTS = [
  { label: "Heart rate", unit: "BPM", format: (value: number) => value.toFixed(1) },
  { label: "HRV RMSSD", unit: "ms", format: (value: number) => value.toFixed(1) },
  { label: "Signal quality", unit: "%", format: (value: number) => `${Math.round(value * 100)}` },
  { label: "Blink rate", unit: "/min", format: (value: number) => value.toFixed(1) },
  { label: "PERCLOS", unit: "%", format: (value: number) => value.toFixed(1) },
  { label: "Gaze variance", unit: "", format: (value: number) => value.toFixed(2) },
] as const;

const OUTPUTS = [
  { key: "focused", label: "Flow", color: "bg-emerald-400" },
  { key: "stress", label: "Load", color: "bg-rose-400" },
  { key: "fatigue", label: "Fatigue", color: "bg-amber-400" },
] as const;

export function NeuralActivityPanel({
  prediction,
  personalized,
}: NeuralActivityPanelProps) {
  const trace = prediction?.inferenceTrace;
  const contributionGroups = prediction
    ? [
        {
          label: "RMSSD / heart-rate shift",
          features: ["RMSSD", "BPM"],
        },
        {
          label: "Blink / PERCLOS fatigue",
          features: ["BlinkRate", "PERCLOS"],
        },
        {
          label: "Gaze / head drift",
          features: ["GazeVariance"],
        },
      ].map((group) => ({
        ...group,
        contribution: prediction.featureImportances
          .filter((item) => group.features.includes(item.feature))
          .reduce((sum, item) => sum + item.contribution, 0),
      }))
    : [];

  return (
    <div className="mt-4 rounded-xl border border-purple-500/25 bg-[#070b15] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-purple-200">
            Live neural-network pass
          </h3>
          <p className="mt-1 text-[11px] text-slate-400">
            Normalized biometrics → ReLU hidden units → Softmax state scores · runs on this device
          </p>
          <p className="mt-1 max-w-3xl text-[10px] leading-relaxed text-amber-200/80">
            The included weights are illustrative, not trained. Softmax values
            are relative class scores—not accuracy or calibrated confidence.
            Personal calibration recenters inputs; it does not train the model.
          </p>
        </div>
        <div className="font-mono text-[10px] text-slate-400">
          {trace
            ? `Forward pass ${trace.forwardPassMs.toFixed(2)} ms`
            : "Waiting for inference"}
        </div>
      </div>

      {trace && prediction ? (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.05fr_1.35fr_0.9fr]">
          <section aria-label="Neural network inputs">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                Inputs · {personalized ? "personal-baseline" : "reference"} z-score
              </h4>
              <span className="font-mono text-[9px] text-slate-500">6 features</span>
            </div>
            <div className="space-y-2.5">
              {INPUTS.map((item, index) => {
                const rawValue = trace.inputValues[index] ?? 0;
                const zScore = trace.normalizedInputs[index] ?? 0;
                const widthPct = (Math.min(3.5, Math.abs(zScore)) / 3.5) * 50;
                const leftPct = zScore < 0 ? 50 - widthPct : 50;

                return (
                  <div
                    key={item.label}
                    className="grid grid-cols-[minmax(88px,1fr)_auto_76px] items-center gap-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[10px] text-slate-300">
                        {item.label}
                      </div>
                      <div className="font-mono text-[9px] text-slate-500">
                        {item.format(rawValue)} {item.unit}
                      </div>
                    </div>
                    <span className="w-11 text-right font-mono text-[9px] tabular-nums text-slate-400">
                      {zScore >= 0 ? "+" : ""}
                      {zScore.toFixed(2)}
                    </span>
                    <div className="relative h-1.5 overflow-hidden rounded bg-slate-800">
                      <div className="absolute left-1/2 top-0 h-full w-px bg-slate-500/70" />
                      <div
                        className={`absolute top-0 h-full rounded ${
                          zScore >= 0 ? "bg-sky-400" : "bg-violet-400"
                        }`}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section aria-label="Hidden layer activations">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                Hidden-layer activations · ReLU
              </h4>
              <span className="font-mono text-[9px] text-slate-500">
                {trace.layerActivations.length > 1
                  ? `${trace.layerActivations[0].length} units`
                  : "No hidden layer"}
              </span>
            </div>
            {trace.layerActivations.length > 1 ? (
              <div className="space-y-3">
                {trace.layerActivations.slice(0, -1).map((layer, layerIndex) => {
                  const maxActivation = Math.max(0.001, ...layer);
                  return (
                    <div key={layerIndex}>
                      {trace.layerActivations.length > 2 && (
                        <div className="mb-1.5 text-[9px] text-slate-500">
                          Hidden layer {layerIndex + 1}
                        </div>
                      )}
                      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                        {layer.map((activation, unitIndex) => (
                          <div
                            key={unitIndex}
                            aria-label={`Hidden unit ${unitIndex + 1}: activation ${activation.toFixed(3)}`}
                            className="rounded-md border border-purple-500/15 bg-slate-900/80 px-1.5 py-1"
                          >
                            <div className="flex items-center justify-between gap-1 font-mono text-[8px] text-slate-500">
                              <span>H{String(unitIndex + 1).padStart(2, "0")}</span>
                              <span className="tabular-nums text-purple-200">
                                {activation.toFixed(2)}
                              </span>
                            </div>
                            <div className="mt-1 h-1 overflow-hidden rounded bg-slate-800">
                              <div
                                className="h-full rounded bg-purple-400 transition-[width] duration-300"
                                style={{
                                  width: `${Math.min(100, (activation / maxActivation) * 100)}%`,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-md border border-slate-800 p-3 text-[10px] text-slate-500">
                This model has no hidden layer to display.
              </p>
            )}
          </section>

          <section aria-label="Neural network outputs">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                Outputs · Softmax
              </h4>
              <span className="font-mono text-[9px] text-slate-500">3 states</span>
            </div>
            <div className="space-y-3">
              {OUTPUTS.map((output) => {
                const probability = prediction.probabilities[output.key];
                return (
                  <div key={output.key}>
                    <div className="mb-1 flex justify-between text-[10px]">
                      <span className="text-slate-300">{output.label}</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {(probability * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded bg-slate-800">
                      <div
                        className={`h-full rounded transition-[width] duration-300 ${output.color}`}
                        style={{ width: `${Math.max(0, Math.min(100, probability * 100))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <div className="mt-4 rounded-lg border border-dashed border-slate-800 px-3 py-5 text-center text-xs text-slate-500">
          Waiting for a usable biometric input and the first model inference.
        </div>
      )}

      {prediction && (
        <section
          aria-label="Grouped feature contributions"
          className="mt-4 border-t border-slate-800/80 pt-3"
        >
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
              Signed feature influence on selected class
            </h4>
            <span className="text-[9px] text-slate-500">
              Δ logit vs. neutralized features · sensitivity, not causation
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {contributionGroups.map((group) => (
              <div
                key={group.label}
                className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2"
              >
                <div className="text-[9px] text-slate-400">{group.label}</div>
                <div
                  className={`mt-1 font-mono text-xs font-semibold tabular-nums ${
                    group.contribution >= 0
                      ? "text-emerald-300"
                      : "text-amber-300"
                  }`}
                >
                  {group.contribution >= 0 ? "+" : ""}
                  {group.contribution.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
