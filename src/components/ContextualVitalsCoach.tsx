/**
 * Provides context-tagged wellness coaching from locally supplied vital metrics.
 * The rule-based explanation runs in-browser and never sends biometrics to a server.
 */
"use client";

import { useState } from "react";
import { Activity, LockKeyhole, Sparkles } from "lucide-react";
import {
  createLocalVitalsFallback,
  VITALS_CONTEXTS,
  type VitalsContext,
  type VitalsCoachResponse,
} from "@/lib/vitalsCoach";
import type { InputMode, PersonalBaseline } from "@/types/neuropulse";

interface ContextualVitalsCoachProps {
  bpm: number;
  rmssd: number;
  signalQualityPercent: number;
  mode: InputMode;
  signalReady: boolean;
  personalBaseline: PersonalBaseline | null;
}

export function ContextualVitalsCoach({
  bpm,
  rmssd,
  signalQualityPercent,
  mode,
  signalReady,
  personalBaseline,
}: ContextualVitalsCoachProps) {
  const [context, setContext] = useState<VitalsContext>("Resting");
  const [result, setResult] = useState<VitalsCoachResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const analyzeVitals = () => {
    if (!signalReady || bpm <= 0 || rmssd <= 0) {
      setError("Wait for a live, quality-gated BPM and RMSSD reading.");
      return;
    }
    setError(null);
    setResult(null);

    setResult(
      createLocalVitalsFallback({
        bpm,
        rmssd,
        signalQualityPercent,
        context,
        personalBaseline: personalBaseline ?? undefined,
      })
    );
  };

  return (
    <section
      aria-labelledby="contextual-coach-heading"
      className="rounded-2xl border border-slate-800/90 bg-[#101722] p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300">
          <Sparkles className="h-4 w-4" />
        </div>
        <div>
          <h2
            id="contextual-coach-heading"
            className="text-sm font-semibold text-slate-100"
          >
            Local study coach
          </h2>
          <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
            Context-aware wellness notes and gentle reset ideas, generated on
            this device. This is not medical advice.
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="text-[10px] font-medium text-slate-400">
          What best describes this moment?
          <select
            value={context}
            onChange={(event) => {
              setContext(event.target.value as VitalsContext);
              setResult(null);
            }}
            className="mt-1 block w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          >
            {VITALS_CONTEXTS.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={analyzeVitals}
          disabled={!signalReady || mode !== "webcam"}
          className="self-end rounded-lg bg-violet-400 px-4 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-violet-300 disabled:cursor-not-allowed disabled:opacity-45"
        >
          Analyze My Vitals
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 font-mono text-[10px] text-slate-300">
        <span className="rounded-md border border-slate-800 bg-[#0B0F17] px-2 py-1">
          BPM {signalReady ? bpm.toFixed(1) : "--"}
        </span>
        <span className="rounded-md border border-slate-800 bg-[#0B0F17] px-2 py-1">
          RMSSD {signalReady ? `${rmssd.toFixed(1)} ms` : "--"}
        </span>
        <span className="rounded-md border border-slate-800 bg-[#0B0F17] px-2 py-1">
          Signal quality {mode === "webcam" ? `${signalQualityPercent}%` : "simulated"}
        </span>
      </div>

      <p className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-[10px] leading-relaxed text-emerald-100">
        <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        This explanation uses local rules in your browser. No vitals are sent
        to an AI service or server.
      </p>

      {mode === "demo" && (
        <p className="mt-2 text-[10px] text-amber-200">
          Demo mode readings are synthetic and are not your physiological data.
          Switch to Live Webcam to analyze a measured session.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 text-xs text-rose-300">
          {error}
        </p>
      )}

      {result && (
        <div
          aria-live="polite"
          className="mt-4 grid gap-3 rounded-xl border border-violet-500/20 bg-[#0B0F17] p-4 sm:grid-cols-2"
        >
          <div>
            <h3 className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-violet-200">
              <Activity className="h-3.5 w-3.5" />
              What this sample may mean
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {result.explanation}
            </p>
          </div>
          <div>
            <h3 className="text-[10px] font-semibold uppercase tracking-wide text-emerald-200">
              60-second reset
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {result.recoveryTip}
            </p>
          </div>
          <p className="sm:col-span-2 text-[9px] text-slate-500">
            Generated locally from broad, non-diagnostic rules; this is not a
            clinical interpretation.
          </p>
        </div>
      )}
    </section>
  );
}
