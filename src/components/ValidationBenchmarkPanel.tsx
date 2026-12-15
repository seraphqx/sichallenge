/**
 * Collects reference-versus-rPPG observations and exports a user-requested CSV;
 * measurements are held only in component memory and never sent to a service.
 */
"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Download, Trash2 } from "lucide-react";
import { assessSignalGate } from "@/lib/dsp";
import {
  serializeBenchmarkCsv,
  summarizeBenchmark,
  summarizeBenchmarkBySkinTone,
  type BenchmarkMeasurement,
  type LightingCondition,
  type SkinToneCategory,
} from "@/lib/benchmark";
import type { DspTelemetry, InputMode, OcularMetrics } from "@/types/neuropulse";

interface ValidationBenchmarkPanelProps {
  telemetry: DspTelemetry;
  ocular: OcularMetrics;
  mode: InputMode;
}

export function ValidationBenchmarkPanel({
  telemetry,
  ocular,
  mode,
}: ValidationBenchmarkPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const [referenceBpm, setReferenceBpm] = useState("");
  const [referenceDevice, setReferenceDevice] = useState("Pulse oximeter");
  const [lightingSelection, setLightingSelection] = useState<
    LightingCondition | "auto"
  >("auto");
  const [skinToneCategory, setSkinToneCategory] = useState<
    "not-recorded" | "I" | "II" | "III" | "IV" | "V" | "VI"
  >("not-recorded");
  const [measurements, setMeasurements] = useState<BenchmarkMeasurement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const gate = assessSignalGate(telemetry, ocular);
  const summaries = useMemo(
    () => summarizeBenchmark(measurements),
    [measurements]
  );
  const skinToneSummaries = useMemo(
    () => summarizeBenchmarkBySkinTone(measurements),
    [measurements]
  );
  const qualifiedMeasurements = measurements.filter(
    (measurement) => measurement.absoluteErrorBpm !== null
  );
  const overallMae =
    qualifiedMeasurements.length === 0
      ? null
      : qualifiedMeasurements.reduce(
          (sum, measurement) =>
            sum + (measurement.absoluteErrorBpm ?? 0),
          0
        ) / qualifiedMeasurements.length;

  const addMeasurement = () => {
    const reference = Number(referenceBpm);
    if (!Number.isFinite(reference) || reference < 35 || reference > 220) {
      setError("Enter a reference heart rate from 35 to 220 BPM.");
      return;
    }
    if (mode !== "webcam" || telemetry.bpm <= 0) {
      setError("Start the live webcam and wait for a BPM reading first.");
      return;
    }

    const passed = gate.passed;
    const lightingCondition =
      lightingSelection === "auto" ? gate.lightingCondition : lightingSelection;
    setMeasurements((current) => [
      ...current,
      {
        timestamp: Date.now(),
        lightingCondition,
        referenceDevice: referenceDevice.trim() || "Unspecified",
        referenceBpm: reference,
        neuroPulseBpm: telemetry.bpm,
        absoluteErrorBpm: passed
          ? Number(Math.abs(telemetry.bpm - reference).toFixed(1))
          : null,
        signalQuality: telemetry.signalQuality,
        gatePassed: passed,
        sqi: telemetry.sqi,
        snrDb: gate.snrDb,
        ambientLuma: ocular.ambientLuma,
        skinToneCategory:
          skinToneCategory === "not-recorded"
            ? null
            : (skinToneCategory as SkinToneCategory),
      },
    ]);
    setReferenceBpm("");
    setError(null);
  };

  const downloadCsv = () => {
    const blob = new Blob([serializeBenchmarkCsv(measurements)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `neuropulse-validation-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return (
    <section className="rounded-xl border border-slate-800/90 bg-[#0b1120]/90 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="flex items-center gap-2.5 text-left"
        >
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Validation benchmark · reference HR &amp; lighting
            </h2>
            <p className="mt-1 text-[10px] text-slate-400">
              {measurements.length} local-only attempts · qualified MAE excludes
              failed signal gates
            </p>
          </div>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>
        {expanded && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={measurements.length === 0}
              onClick={downloadCsv}
              className="flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-300 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              disabled={measurements.length === 0}
              onClick={() => setMeasurements([])}
              aria-label="Clear benchmark measurements"
              className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-rose-300 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {expanded && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-[10px] text-slate-400">
              Reference device
              <select
                value={referenceDevice}
                onChange={(event) => setReferenceDevice(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-700 bg-[#070b15] px-3 py-2 text-xs text-slate-200"
              >
                <option>Pulse oximeter</option>
                <option>Smartwatch</option>
                <option>Other reference</option>
              </select>
            </label>
            <label className="text-[10px] text-slate-400">
              Reference heart rate (BPM)
              <input
                type="number"
                min={35}
                max={220}
                step={1}
                inputMode="decimal"
                value={referenceBpm}
                onChange={(event) => setReferenceBpm(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-700 bg-[#070b15] px-3 py-2 font-mono text-xs text-slate-200"
              />
            </label>
            <label className="text-[10px] text-slate-400">
              Lighting condition
              <select
                value={lightingSelection}
                onChange={(event) =>
                  setLightingSelection(
                    event.target.value as LightingCondition | "auto"
                  )
                }
                className="mt-1 block w-full rounded-lg border border-slate-700 bg-[#070b15] px-3 py-2 text-xs text-slate-200"
              >
                <option value="auto">Use camera luma ({gate.lightingCondition})</option>
                <option value="dim">Dim</option>
                <option value="typical">Typical</option>
                <option value="bright">Bright</option>
              </select>
            </label>
            <label className="text-[10px] text-slate-400">
              Fitzpatrick skin-tone category (optional)
              <select
                value={skinToneCategory}
                onChange={(event) =>
                  setSkinToneCategory(
                    event.target.value as
                      | "not-recorded"
                      | "I"
                      | "II"
                      | "III"
                      | "IV"
                      | "V"
                      | "VI"
                  )
                }
                className="mt-1 block w-full rounded-lg border border-slate-700 bg-[#070b15] px-3 py-2 text-xs text-slate-200"
              >
                <option value="not-recorded">Prefer not to record</option>
                {(["I", "II", "III", "IV", "V", "VI"] as const).map(
                  (category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  )
                )}
              </select>
            </label>
            <button
              type="button"
              onClick={addMeasurement}
              disabled={mode !== "webcam" || telemetry.bpm <= 0}
              className="self-end rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Log comparison
            </button>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg border border-slate-800 bg-[#070b15] p-3 font-mono text-[10px] text-slate-300">
            <span>Live: {mode === "webcam" && telemetry.bpm > 0 ? `${telemetry.bpm.toFixed(1)} BPM` : "webcam required"}</span>
            <span>Lighting: {gate.lightingCondition} · luma {ocular.ambientLuma}/255</span>
            <span>SNR: {gate.snrDb === null ? "--" : `${gate.snrDb.toFixed(1)} dB`}</span>
            <span className={gate.passed ? "text-emerald-300" : "text-amber-300"}>
              Gate: {mode === "webcam" ? gate.reason : "Live webcam only"}
            </span>
          </div>

          <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 px-3 py-2 text-xs">
            Overall gate-qualified MAE:{" "}
            <strong className="font-mono tabular-nums text-sky-200">
              {overallMae === null ? "--" : `${overallMae.toFixed(2)} BPM`}
            </strong>
            <span className="ml-2 text-[10px] text-slate-500">
              ({qualifiedMeasurements.length} qualified trials)
            </span>
          </div>

          <p className="text-[10px] leading-relaxed text-slate-500">
            Log reference and NeuroPulse readings as close together as practical.
            MAE is calculated only when the prototype gate passes; SNR is a
            spectral estimate, not calibrated equipment. Measurements stay in
            memory until this page is closed or you export them. CSV export is
            an explicit local download; nothing is uploaded. Repeated readings
            are research observations, not proof of clinical accuracy. Lighting
            bands use camera luma (dim &lt;58, typical 58–180, bright &gt;180),
            not lux.
          </p>
          {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-[10px]">
              <thead className="text-slate-500">
                <tr>
                  <th className="px-2 py-2">Lighting (luma band)</th>
                  <th className="px-2 py-2">Attempts</th>
                  <th className="px-2 py-2">Gate passed</th>
                  <th className="px-2 py-2">Qualified MAE</th>
                  <th className="px-2 py-2">Mean SNR</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((summary) => (
                  <tr key={summary.lightingCondition} className="border-t border-slate-800/80 text-slate-300">
                    <td className="px-2 py-2 capitalize">{summary.lightingCondition}</td>
                    <td className="px-2 py-2">{summary.attempts}</td>
                    <td className="px-2 py-2">{summary.qualifiedSamples}</td>
                    <td className="px-2 py-2 font-mono">
                      {summary.meanAbsoluteErrorBpm === null ? "--" : `${summary.meanAbsoluteErrorBpm.toFixed(2)} BPM`}
                    </td>
                    <td className="px-2 py-2 font-mono">
                      {summary.meanSnrDb === null ? "--" : `${summary.meanSnrDb.toFixed(1)} dB`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <details className="rounded-lg border border-slate-800 bg-[#070b15] p-3">
            <summary className="cursor-pointer text-[10px] font-semibold text-sky-200">
              Equity summary by optional Fitzpatrick tag
            </summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[400px] text-left text-[10px]">
                <thead className="text-slate-500">
                  <tr>
                    <th className="px-2 py-2">Category</th>
                    <th className="px-2 py-2">Attempts</th>
                    <th className="px-2 py-2">Qualified</th>
                    <th className="px-2 py-2">Qualified MAE</th>
                  </tr>
                </thead>
                <tbody>
                  {skinToneSummaries.map((summary) => (
                    <tr
                      key={summary.skinToneCategory}
                      className="border-t border-slate-800/80 text-slate-300"
                    >
                      <td className="px-2 py-2">{summary.skinToneCategory}</td>
                      <td className="px-2 py-2">{summary.attempts}</td>
                      <td className="px-2 py-2">{summary.qualifiedSamples}</td>
                      <td className="px-2 py-2 font-mono">
                        {summary.meanAbsoluteErrorBpm === null
                          ? "--"
                          : `${summary.meanAbsoluteErrorBpm.toFixed(2)} BPM`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[9px] text-slate-500">
              Self-reported categories are research descriptors, not a
              complete measure of skin tone or a validated fairness study.
              Avoid conclusions from small sample counts.
            </p>
          </details>

          {measurements.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-[10px]">
                <thead className="text-slate-500">
                  <tr>
                    <th className="px-2 py-2">Time</th>
                    <th className="px-2 py-2">Reference</th>
                    <th className="px-2 py-2">NeuroPulse</th>
                    <th className="px-2 py-2">Abs. error</th>
                    <th className="px-2 py-2">Light</th>
                    <th className="px-2 py-2">SNR / quality</th>
                    <th className="px-2 py-2">Fitzpatrick</th>
                  </tr>
                </thead>
                <tbody>
                  {measurements.map((measurement) => (
                    <tr key={measurement.timestamp} className="border-t border-slate-800/80 text-slate-300">
                      <td className="px-2 py-2">{new Date(measurement.timestamp).toLocaleTimeString()}</td>
                      <td className="px-2 py-2">{measurement.referenceBpm} BPM · {measurement.referenceDevice}</td>
                      <td className="px-2 py-2">{measurement.neuroPulseBpm.toFixed(1)} BPM</td>
                      <td className="px-2 py-2">{measurement.absoluteErrorBpm === null ? "Not qualified" : `${measurement.absoluteErrorBpm.toFixed(1)} BPM`}</td>
                      <td className="px-2 py-2 capitalize">{measurement.lightingCondition} · {measurement.ambientLuma}</td>
                      <td className="px-2 py-2">{measurement.snrDb === null ? "--" : `${measurement.snrDb.toFixed(1)} dB`} · {measurement.signalQuality}</td>
                      <td className="px-2 py-2">{measurement.skinToneCategory ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
