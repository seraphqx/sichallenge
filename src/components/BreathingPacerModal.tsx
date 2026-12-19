/**
 * Runs local visual breathing or eye-rest timers and quality-gated RMSSD
 * comparisons; samples are held in memory and never transmitted or diagnosed.
 */
"use client";

import React, { useEffect, useRef, useState } from "react";
import { Wind, X, CheckCircle2, ArrowUpRight, RotateCcw } from "lucide-react";
import { calculateVagalRecoveryScore } from "@/lib/breathingRecovery";
import type { BreathingResetRecord } from "@/types/neuropulse";

interface BreathingPacerModalProps {
  open: boolean;
  onClose: () => void;
  initialResetMode?: "sigh" | "eyes";
  currentRmssd: number;
  signalGatePassed: boolean;
  signalGateReason: string;
  onActiveChange?: (
    active: boolean,
    progress01: number,
    resetMode?: "sigh" | "eyes"
  ) => void;
  onComplete?: (record: BreathingResetRecord) => void;
}

const SESSION_DURATION_SEC = 60;
const EYE_RESET_DURATION_SEC = 20;
const SIGH_CYCLE_SEC = 7;

export function BreathingPacerModal({
  open,
  onClose,
  initialResetMode = "sigh",
  currentRmssd,
  signalGatePassed,
  signalGateReason,
  onActiveChange,
  onComplete,
}: BreathingPacerModalProps) {
  const [resetMode, setResetMode] = useState<"sigh" | "eyes">(initialResetMode);
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [baselineRmssd, setBaselineRmssd] = useState<number | null>(null);
  const [peakRmssd, setPeakRmssd] = useState<number>(0);
  const [preSampleCount, setPreSampleCount] = useState(0);
  const [recoveryResult, setRecoveryResult] = useState<BreathingResetRecord | null>(null);
  const [recoveryUnavailable, setRecoveryUnavailable] = useState(false);

  const currentRmssdRef = useRef(currentRmssd);
  const baselineRef = useRef(baselineRmssd);
  const signalGatePassedRef = useRef(signalGatePassed);
  const preSamplesRef = useRef<{ timestamp: number; rmssd: number }[]>([]);
  const exerciseSamplesRef = useRef<{ timestamp: number; rmssd: number }[]>([]);
  useEffect(() => {
    currentRmssdRef.current = currentRmssd;
    signalGatePassedRef.current = signalGatePassed;
  }, [currentRmssd, signalGatePassed]);
  useEffect(() => {
    baselineRef.current = baselineRmssd;
  }, [baselineRmssd]);

  useEffect(() => {
    if (!open) return;

    let lastSampleAt = 0;
    const sampleTimer = window.setInterval(() => {
      const now = performance.now();
      if (now - lastSampleAt < 950) return;
      lastSampleAt = now;
      const rmssd = currentRmssdRef.current;
      if (!signalGatePassedRef.current || rmssd <= 0) return;

      const sample = { timestamp: now, rmssd };
      if (running && resetMode === "sigh") {
        exerciseSamplesRef.current.push(sample);
      } else if (!running && resetMode === "sigh") {
        preSamplesRef.current.push(sample);
        preSamplesRef.current = preSamplesRef.current.filter(
          (entry) => now - entry.timestamp <= 15_000
        );
        setPreSampleCount(preSamplesRef.current.length);
      }
    }, 250);

    return () => window.clearInterval(sampleTimer);
  }, [open, running, resetMode]);

  useEffect(() => {
    if (!running) {
      onActiveChange?.(false, 0);
      return;
    }

    const activeDurationSec =
      resetMode === "sigh" ? SESSION_DURATION_SEC : EYE_RESET_DURATION_SEC;
    const startTime = performance.now() - elapsedSec * 1000;
    const interval = window.setInterval(() => {
      const nextElapsed = Math.min(
        activeDurationSec,
        (performance.now() - startTime) / 1000
      );
      setElapsedSec(nextElapsed);
      if (signalGatePassedRef.current) {
        setPeakRmssd((prev) => Math.max(prev, currentRmssdRef.current));
      }
      onActiveChange?.(true, nextElapsed / activeDurationSec, resetMode);

      if (nextElapsed >= activeDurationSec) {
        setRunning(false);
        onActiveChange?.(false, 1);
        if (resetMode === "eyes") {
          setRecoveryUnavailable(false);
          return;
        }
        const now = performance.now();
        const finalSamples = exerciseSamplesRef.current.filter(
          (sample) => now - sample.timestamp <= 10_000
        );
        const finalR = median(finalSamples.map((sample) => sample.rmssd));
        const baseR = baselineRef.current;
        const recoveryScore =
          baseR !== null && finalSamples.length >= 5
            ? calculateVagalRecoveryScore(baseR, finalR)
            : null;

        if (baseR !== null && recoveryScore !== null) {
          const record: BreathingResetRecord = {
            timestamp: Date.now(),
            baselineRmssd: Number(baseR.toFixed(1)),
            finalRmssd: Number(finalR.toFixed(1)),
            deltaRmssd: Number((finalR - baseR).toFixed(1)),
            recoveryScore,
          };
          setRecoveryResult(record);
          setRecoveryUnavailable(false);
          onComplete?.(record);
        } else {
          setRecoveryUnavailable(true);
        }
      }
    }, 50);

    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, resetMode]);

  if (!open) return null;

  const handleClose = () => {
    setRunning(false);
    setElapsedSec(0);
    setResetMode("sigh");
    setBaselineRmssd(null);
    setPeakRmssd(0);
    setRecoveryResult(null);
    setRecoveryUnavailable(false);
    setPreSampleCount(0);
    preSamplesRef.current = [];
    exerciseSamplesRef.current = [];
    onActiveChange?.(false, 0);
    onClose();
  };

  const startExercise = () => {
    const now = performance.now();
    const baselineSamples = preSamplesRef.current
      .filter((sample) => now - sample.timestamp <= 10_000)
      .map((sample) => sample.rmssd);
    if (
      resetMode === "sigh" &&
      (!signalGatePassed || baselineSamples.length < 5)
    ) {
      return;
    }
    const base =
      resetMode === "sigh" ? median(baselineSamples) : null;
    setBaselineRmssd(base);
    baselineRef.current = base;
    setPeakRmssd(base ?? 0);
    setElapsedSec(0);
    setRecoveryResult(null);
    setRecoveryUnavailable(false);
    exerciseSamplesRef.current = [];
    setRunning(true);
  };

  const activeDurationSec =
    resetMode === "sigh" ? SESSION_DURATION_SEC : EYE_RESET_DURATION_SEC;
  const sighCyclePosition = elapsedSec % SIGH_CYCLE_SEC;
  const inhalePhase = sighCyclePosition < 2.2;
  const topUpPhase = sighCyclePosition >= 2.2 && sighCyclePosition < 3.2;
  const phaseDuration = inhalePhase ? 2.2 : topUpPhase ? 1 : 3.8;
  const phaseOffset = inhalePhase
    ? sighCyclePosition
    : topUpPhase
      ? sighCyclePosition - 2.2
      : sighCyclePosition - 3.2;
  const phaseProgress = phaseOffset / phaseDuration;
  const easedScale =
    resetMode === "eyes"
      ? 0.82
      : inhalePhase || topUpPhase
        ? 0.58 + 0.42 * (0.5 - 0.5 * Math.cos(Math.PI * phaseProgress))
        : 1 - 0.42 * (0.5 - 0.5 * Math.cos(Math.PI * phaseProgress));
  const completed = elapsedSec >= activeDurationSec - 0.1;
  const effectiveCurrent =
    signalGatePassed && currentRmssd > 0
      ? currentRmssd
      : baselineRmssd ?? 0;
  const rmssdDelta =
    baselineRmssd !== null && signalGatePassed
      ? effectiveCurrent - baselineRmssd
      : 0;
  const liveRecoveryScore =
    baselineRmssd !== null && signalGatePassed
      ? calculateVagalRecoveryScore(baselineRmssd, effectiveCurrent)
      : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-lg rounded-2xl border border-slate-800 bg-[#101722] p-6 shadow-2xl">
        <button
          onClick={handleClose}
          aria-label="Close breathing pacer"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <Wind className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Micro-reset
            </h3>
            <p className="text-xs text-slate-400">
              Optional study reset · local timer
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-[#0B0F17] p-1">
          <button
            type="button"
            disabled={running}
            onClick={() => {
              setResetMode("sigh");
              setElapsedSec(0);
              setBaselineRmssd(null);
              baselineRef.current = null;
              preSamplesRef.current = [];
              exerciseSamplesRef.current = [];
              setPreSampleCount(0);
              setRecoveryResult(null);
            }}
            className={`rounded-lg px-3 py-2 text-[10px] font-semibold transition-colors ${
              resetMode === "sigh"
                ? "bg-emerald-500/15 text-emerald-200"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            60s physiological sigh
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() => {
              setResetMode("eyes");
              setElapsedSec(0);
              setBaselineRmssd(null);
              baselineRef.current = null;
              preSamplesRef.current = [];
              exerciseSamplesRef.current = [];
              setPreSampleCount(0);
              setRecoveryResult(null);
            }}
            className={`rounded-lg px-3 py-2 text-[10px] font-semibold transition-colors ${
              resetMode === "eyes"
                ? "bg-sky-500/15 text-sky-200"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            20-20-20 eye reset
          </button>
        </div>

        {/* Breathing Visualizer */}
        <div className="my-6 flex flex-col items-center justify-center">
          <div className="relative flex h-52 w-52 items-center justify-center">
            <div className="absolute inset-0 rounded-full border border-emerald-500/20" />
            <div
              className="rounded-full bg-gradient-to-br from-emerald-500/30 via-sky-500/25 to-emerald-400/20 border border-emerald-400/60 shadow-[0_0_40px_rgba(16,185,129,0.25)] transition-transform duration-75"
              style={{
                width: "196px",
                height: "196px",
                transform: `scale(${running ? easedScale : 0.65})`,
              }}
            />
            <div className="relative z-10 flex flex-col items-center text-center">
              <span className="font-mono text-sm font-bold uppercase tracking-widest text-emerald-300">
                {completed
                  ? "Reset Complete"
                  : running
                  ? resetMode === "eyes"
                    ? "Look 20 ft away"
                    : inhalePhase
                      ? "Inhale"
                      : topUpPhase
                        ? "Second inhale"
                        : "Long exhale"
                    : "Ready"}
              </span>
              <span className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-100">
                {running
                  ? `${Math.ceil(activeDurationSec - elapsedSec)}s`
                  : `${Math.round(activeDurationSec - elapsedSec)}s`}
              </span>
              <span className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
                {Math.round(elapsedSec)}s / {activeDurationSec}s
              </span>
            </div>
          </div>
        </div>

        {/* Live Biofeedback HRV Tracking */}
        {resetMode === "sigh" && (
        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-800 bg-[#0B0F17] p-3 text-center sm:grid-cols-4">
          <div>
            <div className="text-[10px] font-mono uppercase text-slate-500">
              Baseline RMSSD
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-300 tabular-nums">
              {baselineRmssd !== null ? `${baselineRmssd.toFixed(1)} ms` : "--"}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-mono uppercase text-slate-500">
              Live RMSSD
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-sky-300 tabular-nums">
              {signalGatePassed && currentRmssd > 0
                ? `${currentRmssd.toFixed(1)} ms`
                : "--"}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-mono uppercase text-slate-500">
              RMSSD Delta
            </div>
            <div
              className={`mt-0.5 flex items-center justify-center gap-0.5 font-mono text-sm font-semibold tabular-nums ${
                rmssdDelta >= 0 ? "text-emerald-400" : "text-amber-400"
              }`}
            >
              {baselineRmssd !== null ? (
                <>
                  {rmssdDelta >= 0 ? "+" : ""}
                  {rmssdDelta.toFixed(1)} ms
                  {rmssdDelta > 1 && <ArrowUpRight className="h-3.5 w-3.5" />}
                </>
              ) : (
                "--"
              )}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-mono uppercase text-slate-500">
              Vagal Recovery Score
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-300">
              {recoveryResult?.recoveryScore ?? liveRecoveryScore ?? "--"}
              <span className="ml-0.5 text-[10px] text-slate-500">/100</span>
            </div>
          </div>
        </div>
        )}

        {completed && resetMode === "sigh" && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-100">
            <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-sky-300" />
            <span>
              {recoveryResult
                ? `Qualified RMSSD changed ${recoveryResult.deltaRmssd >= 0 ? "+" : ""}${recoveryResult.deltaRmssd.toFixed(1)} ms; recovery score ${recoveryResult.recoveryScore}/100. This within-session signal change does not prove stress reduction.`
                : recoveryUnavailable
                  ? "Break complete, but there were not enough quality-locked pre/post samples to calculate a score."
                  : "Break complete. Waiting for enough quality-locked samples to report an estimate."}
            </span>
          </div>
        )}
        {running && resetMode === "sigh" && !signalGatePassed && (
          <p role="status" className="mt-2 text-[10px] text-amber-300">
            {signalGateReason}; recovery scoring pauses until the signal gate passes.
          </p>
        )}

        <div className="mt-5 flex items-center justify-end gap-2.5">
          {running ? (
            <button
              onClick={() => setRunning(false)}
              className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Pause
            </button>
          ) : (
            <button
              onClick={startExercise}
              disabled={
                resetMode === "sigh" &&
                (!signalGatePassed || preSampleCount < 5)
              }
              className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {elapsedSec > 0 ? (
                <>
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restart {activeDurationSec}s Reset
                </>
              ) : (
                resetMode === "sigh"
                  ? "Start 60s Physiological Sigh"
                  : "Start 20s Eye Reset"
              )}
            </button>
          )}
        </div>
        {!running &&
          resetMode === "sigh" &&
          (!signalGatePassed || preSampleCount < 5) && (
          <p className="mt-2 text-right text-[10px] text-slate-500">
            {signalGatePassed
              ? `Collecting a 5-sample pre-break RMSSD baseline (${preSampleCount}/5).`
              : `${signalGateReason}; wait for a usable pre-break baseline.`}
          </p>
        )}
        <p className="mt-3 text-[9px] leading-relaxed text-slate-500">
          {resetMode === "sigh"
            ? `Slow first inhale, a short top-up inhale, then a long relaxed exhale. Recovery score compares quality-gated RMSSD before and after; it is not proof of vagal recovery.${peakRmssd > 0 ? ` Peak observed RMSSD: ${peakRmssd.toFixed(1)} ms.` : ""}`
            : "Look at an object about 20 feet away for 20 seconds. Repeat roughly every 20 minutes during screen work."}
        </p>
      </div>
    </div>
  );
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}
