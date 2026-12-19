/**
 * Presents live signal, lighting, motion, and per-ROI quality indicators from
 * local camera telemetry; it displays estimates without persisting biometric data.
 */
"use client";

import { assessSignalGate } from "@/lib/dsp";
import type { DspTelemetry, InputMode, OcularMetrics } from "@/types/neuropulse";

interface SignalQualityHudProps {
  telemetry: DspTelemetry;
  ocular: OcularMetrics;
  mode: InputMode;
}

export function SignalQualityHud({
  telemetry,
  ocular,
  mode,
}: SignalQualityHudProps) {
  const measuredGate = assessSignalGate(telemetry, ocular);
  const stabilizing = Boolean(telemetry.stabilizing || ocular.motionArtifact);
  const gate = stabilizing
    ? {
        ...measuredGate,
        signalUsable: false,
        passed: false,
        reason: "Stabilizing after head movement",
      }
    : measuredGate;
  const lowConfidence =
    mode === "webcam" && gate.signalUsable && !gate.passed;
  const lightingStatus =
    gate.lightingCondition === "dim"
      ? "Dim corners — add front light"
      : gate.lightingCondition === "bright"
        ? "Bright corners — check face exposure"
        : "Optimal Lighting";
  const displayGate =
    mode === "demo"
      ? "Synthetic demo — not a camera reading"
      : stabilizing || !ocular.faceDetected || !gate.passed
        ? lowConfidence
          ? `Signal is usable · ${gate.signalQualityPercent}% quality score; model interpretation paused`
          : gate.reason
        : lightingStatus;

  return (
    <section
      aria-label="Signal quality and equity"
      className="rounded-xl border border-slate-800/90 bg-[#0b1120]/90 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Signal quality &amp; equity HUD
          </h2>
          <p className="mt-1 text-[10px] text-slate-500">
            SNR and this quality score are uncalibrated indicators, not
            probabilities. Method/ROI agreement are separate cross-checks, not
            accuracy estimates. Raw estimates and calibration can continue when
            core checks pass (≥3 dB SNR, LOCKED DSP, visible face, fresh frames,
            and no motion); scores below 60% are flagged and pause model
            interpretation. Frame-corner light is guidance, not a skin-tone
            gate. Face reflectance and chroma-mask coverage do not gate pulse pixels.
          </p>
        </div>
        <span
          role="status"
          className={`rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold ${
            mode === "webcam" && gate.passed
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
              : "border-amber-500/35 bg-amber-500/10 text-amber-200"
          }`}
        >
          {displayGate}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric
          label="Signal quality score"
          value={mode === "demo" ? "simulated" : `${gate.signalQualityPercent}%`}
        />
        <Metric label="Spectral SNR" value={gate.snrDb === null ? "--" : `${gate.snrDb.toFixed(1)} dB`} />
        <Metric label="DSP quality / SQI" value={`${telemetry.signalQuality} · ${(telemetry.sqi * 100).toFixed(0)}%`} />
        <Metric
          label="Selected pulse method"
          value={mode === "demo" ? "simulated" : telemetry.selectedMethod ?? "warming"}
        />
        <Metric
          label="Method agreement"
          value={
            mode === "demo"
              ? "simulated"
              : telemetry.methodAgreement === undefined
                ? "--"
                : `${Math.round(telemetry.methodAgreement * 100)}%`
          }
        />
        <Metric
          label="ROI rate agreement"
          value={
            mode === "demo"
              ? "simulated"
              : telemetry.roiAgreement === undefined
                ? "warming"
                : `${Math.round(telemetry.roiAgreement * 100)}%`
          }
        />
        <Metric label="Room-light proxy (corners)" value={mode === "demo" ? "simulated" : `${ocular.ambientLuma}/255 · ${gate.lightingCondition}`} />
        <Metric label="Face ROI luma" value={mode === "demo" ? "simulated" : `${ocular.roiLuma ?? "--"}/255`} />
        <Metric label="Chroma-mask coverage (diagnostic)" value={mode === "demo" ? "simulated" : `${(ocular.chromaMaskCoverage * 100).toFixed(0)}% · not used to filter`} />
      </div>

      {mode === "webcam" && (
        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800"
          role="meter"
          aria-label="Signal quality score"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={gate.signalQualityPercent}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-300 ${
              gate.signalQualityPercent >= 60
                ? "bg-emerald-400"
                : "bg-amber-400"
            }`}
            style={{ width: `${gate.signalQualityPercent}%` }}
          />
        </div>
      )}

      {mode === "webcam" && gate.signalUsable && !gate.passed && (
        <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[10px] leading-relaxed text-slate-300">
          <strong className="text-amber-200">
            Try improving the next sample
          </strong>
          <p className="mt-1">
            {gate.lightingCondition === "dim"
              ? "Use steady, diffuse light in front of you and avoid a bright window behind you. The optional Screen Fill Light can help."
              : gate.lightingCondition === "bright"
                ? "Reduce direct glare or strong backlight and use even light on your face."
                : "Use even light from in front of you; avoid strong backlight or glare."}{" "}
            Center your face comfortably in the frame, sit still, and allow time
            for another stable window. This score reflects the captured signal,
            not your skin tone or the probability that a BPM value is correct.
          </p>
        </div>
      )}

      {mode === "webcam" && (
        <div className="mt-3 rounded-lg border border-slate-800 bg-[#070b15] p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[9px] font-mono uppercase text-slate-500">
              SNR-weighted facial ROI mix
            </span>
            <span className="font-mono text-[9px] tabular-nums text-slate-500">
              Head velocity {ocular.headMotionVelocity?.toFixed(2) ?? "--"} norm/s
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {([
              ["Forehead", telemetry.roiContributionWeights?.forehead ?? 0],
              ["Left cheek", telemetry.roiContributionWeights?.leftCheek ?? 0],
              ["Right cheek", telemetry.roiContributionWeights?.rightCheek ?? 0],
            ] as const).map(([label, weight]) => (
              <div key={label}>
                <div className="mb-1 flex justify-between text-[9px] text-slate-400">
                  <span>{label}</span>
                  <span className="font-mono tabular-nums">{Math.round(weight * 100)}%</span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-sky-400 transition-[width] duration-300"
                    style={{ width: `${Math.min(100, Math.round(weight * 100))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <details className="mt-3 rounded-lg border border-slate-800 bg-[#070b15] px-3 py-2">
        <summary className="cursor-pointer text-[10px] font-semibold text-sky-300">
          How the multi-ROI POS quality/equity approach works
        </summary>
        <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
          Forehead and cheek regions are processed separately; low-visibility or
          noisier regions can be down-weighted, and POS normalizes relative RGB
          changes to reduce common-mode lighting variation. Geometric face masks,
          not a fixed skin-color threshold, select pulse pixels; face reflectance
          is shown separately from whole-scene lighting. These steps do not prove
          equal accuracy across skin tones. The benchmark panel reports measured
          errors by lighting and optional self-reported skin category; fairness
          requires a sufficiently powered, consented study.
        </p>
      </details>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-[#070b15] px-3 py-2">
      <div className="text-[9px] font-mono uppercase text-slate-500">{label}</div>
      <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-slate-200">
        {value}
      </div>
    </div>
  );
}
