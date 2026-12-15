/**
 * Provides context-tagged wellness coaching using a local fallback by default;
 * only consented numeric vitals go to a configured provider, never video or face data.
 */
"use client";

import { useEffect, useState } from "react";
import { Activity, LockKeyhole, Sparkles } from "lucide-react";
import {
  createLocalVitalsFallback,
  VITALS_CONTEXTS,
  type VitalsContext,
  type VitalsCoachResponse,
} from "@/lib/vitalsCoach";
import type { InputMode } from "@/types/neuropulse";

interface ContextualVitalsCoachProps {
  bpm: number;
  rmssd: number;
  confidencePercent: number;
  mode: InputMode;
  signalReady: boolean;
}

export function ContextualVitalsCoach({
  bpm,
  rmssd,
  confidencePercent,
  mode,
  signalReady,
}: ContextualVitalsCoachProps) {
  const [context, setContext] = useState<VitalsContext>("Resting");
  const [providerConfigured, setProviderConfigured] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<VitalsCoachResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/vitals-coach", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Configuration status unavailable.");
        const status: unknown = await response.json();
        if (
          status &&
          typeof status === "object" &&
          "configured" in status &&
          typeof status.configured === "boolean" &&
          active
        ) {
          setProviderConfigured(status.configured);
        }
      })
      .catch(() => {
        if (active) setProviderConfigured(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const analyzeVitals = async () => {
    if (!signalReady || bpm <= 0 || rmssd <= 0) {
      setError("Wait for a live, quality-gated BPM and RMSSD reading.");
      return;
    }
    setError(null);
    setResult(null);

    if (!providerConfigured) {
      setResult(
        createLocalVitalsFallback({
          bpm,
          rmssd,
          confidencePercent,
          context,
        })
      );
      return;
    }

    if (!privacyAcknowledged) {
      setError("Confirm the numeric-only data sharing notice before using remote AI.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/vitals-coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          bpm,
          rmssd,
          confidencePercent,
          context,
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message =
          payload &&
          typeof payload === "object" &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Contextual AI analysis failed.";
        throw new Error(message);
      }
      if (
        !payload ||
        typeof payload !== "object" ||
        !("explanation" in payload) ||
        typeof payload.explanation !== "string" ||
        !("recoveryTip" in payload) ||
        typeof payload.recoveryTip !== "string"
      ) {
        throw new Error("The contextual AI response was incomplete.");
      }
      setResult({
        explanation: payload.explanation,
        recoveryTip: payload.recoveryTip,
        source: "configured-ai",
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Contextual AI analysis failed."
      );
    } finally {
      setLoading(false);
    }
  };

  const remoteConfigured = providerConfigured;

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
            Contextual wellness coach
          </h2>
          <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
            Get a plain-language explanation and a gentle 60-second reset idea.
            This is not medical advice.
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
          disabled={loading || !signalReady || mode !== "webcam"}
          className="self-end rounded-lg bg-violet-400 px-4 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-violet-300 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {loading ? "Analyzing…" : "Analyze My Vitals"}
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
          Confidence {mode === "webcam" ? `${confidencePercent}%` : "simulated"}
        </span>
      </div>

      {remoteConfigured ? (
        <label className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-[10px] leading-relaxed text-amber-100">
          <input
            type="checkbox"
            checked={privacyAcknowledged}
            onChange={(event) => setPrivacyAcknowledged(event.target.checked)}
            className="mt-0.5 accent-amber-400"
          />
          <span>
            I understand that clicking Analyze sends only BPM, RMSSD,
            confidence, and my context tag to the configured AI provider through
            this app&apos;s server. No video, landmarks, name, or skin-tone
            category is sent. I can use local processing without this analysis.
          </span>
        </label>
      ) : (
        <p className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-[10px] leading-relaxed text-emerald-100">
          <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          No AI provider key is configured. Analysis uses an on-device
          rule-based explanation; no vitals are sent to the coach endpoint.
        </p>
      )}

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
            {result.source === "local-fallback"
              ? "Generated locally from broad, non-diagnostic rules."
              : "Generated by the configured AI provider from numeric inputs only; model output can be inaccurate."}
          </p>
        </div>
      )}
    </section>
  );
}
