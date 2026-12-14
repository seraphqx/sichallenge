"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PictureInPicture2, X } from "lucide-react";
import { calculateVagalRecoveryScore } from "@/lib/breathingRecovery";
import type {
  BreathingResetRecord,
  CognitivePrediction,
  DspTelemetry,
} from "@/types/neuropulse";

interface DocumentPictureInPictureApi {
  requestWindow: (options?: {
    width?: number;
    height?: number;
  }) => Promise<Window>;
}

interface FloatingPipHudProps {
  telemetry: DspTelemetry;
  prediction: CognitivePrediction | null;
  studySeconds: number;
  postureScore: number;
  signalGatePassed: boolean;
  onBreathingActiveChange?: (active: boolean, progress01: number) => void;
  onBreathingComplete?: (record: BreathingResetRecord) => void;
}

const SESSION_DURATION_SEC = 60;
const HALF_CYCLE_SEC = 5.5;

const PIP_STYLES = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: #060911;
    color: #f1f5f9;
    font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    overflow: hidden;
    user-select: none;
    height: 100vh;
    width: 100vw;
  }
  .hud-shell {
    height: 100%;
    width: 100%;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    background: radial-gradient(circle at top right, rgba(56,189,248,0.08), transparent 60%), #060911;
    border: 1px solid rgba(51, 65, 85, 0.7);
  }
  .top-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .ring {
    width: 14px;
    height: 14px;
    border-radius: 9999px;
    border: 2.5px solid currentColor;
    flex-shrink: 0;
  }
  .state-text {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: #e2e8f0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 155px;
  }
  .timer {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: #94a3b8;
    background: rgba(15, 23, 42, 0.9);
    border: 1px solid rgba(51, 65, 85, 0.8);
    padding: 2px 6px;
    border-radius: 6px;
  }
  .metrics {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
  }
  .metric-box {
    background: #0b1120;
    border: 1px solid rgba(30, 41, 59, 0.95);
    border-radius: 8px;
    padding: 6px 7px;
  }
  .metric-label {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 9px;
    color: #64748b;
    text-transform: uppercase;
  }
  .metric-val {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 15px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: #f8fafc;
    margin-top: 1px;
  }
  .metric-unit {
    font-size: 10px;
    font-weight: 500;
    color: #94a3b8;
    margin-left: 2px;
  }
  .reset-btn {
    width: 100%;
    border: 1px solid rgba(16, 185, 129, 0.45);
    background: rgba(16, 185, 129, 0.14);
    color: #6ee7b7;
    font-size: 11px;
    font-weight: 600;
    border-radius: 8px;
    padding: 6px 10px;
    cursor: pointer;
    transition: background 0.15s ease;
  }
  .reset-btn:hover {
    background: rgba(16, 185, 129, 0.25);
  }
  .reset-btn:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }
  .pacer-box {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 4px 2px;
  }
  .pacer-orb-wrap {
    width: 66px;
    height: 66px;
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
    flex-shrink: 0;
  }
  .pacer-orb {
    width: 62px;
    height: 62px;
    border-radius: 9999px;
    background: radial-gradient(circle, rgba(16,185,129,0.45), rgba(56,189,248,0.22));
    border: 1.5px solid rgba(52, 211, 153, 0.85);
    box-shadow: 0 0 18px rgba(16, 185, 129, 0.35);
    transition: transform 75ms linear;
  }
  .pacer-info {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .pacer-phase {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 13px;
    font-weight: 700;
    color: #6ee7b7;
    letter-spacing: 0.06em;
  }
  .pacer-sub {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 10px;
    color: #cbd5e1;
    font-variant-numeric: tabular-nums;
  }
  .cancel-btn {
    border: 1px solid rgba(71, 85, 105, 0.8);
    background: rgba(30, 41, 59, 0.85);
    color: #cbd5e1;
    font-size: 10px;
    font-weight: 600;
    border-radius: 6px;
    padding: 4px 8px;
    cursor: pointer;
    align-self: flex-start;
    margin-top: 2px;
  }
`;

export function FloatingPipHud({
  telemetry,
  prediction,
  studySeconds,
  postureScore,
  signalGatePassed,
  onBreathingActiveChange,
  onBreathingComplete,
}: FloatingPipHudProps) {
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [fallbackActive, setFallbackActive] = useState(false);
  const [pipNotice, setPipNotice] = useState<string | null>(null);

  // Inline 60s Vagal Reset state inside the floating mini-HUD
  const [breathingActive, setBreathingActive] = useState(false);
  const [breathingElapsed, setBreathingElapsed] = useState(0);
  const [baselineRmssd, setBaselineRmssd] = useState<number | null>(null);
  const [recoveryScore, setRecoveryScore] = useState<number | null>(null);
  const [preSampleCount, setPreSampleCount] = useState(0);
  const preSamplesRef = useRef<{ timestamp: number; rmssd: number }[]>([]);
  const exerciseSamplesRef = useRef<{ timestamp: number; rmssd: number }[]>([]);

  const fallbackCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fallbackVideoRef = useRef<HTMLVideoElement | null>(null);
  const fallbackStreamRef = useRef<MediaStream | null>(null);
  const latestPropsRef = useRef({
    telemetry,
    prediction,
    studySeconds,
    postureScore,
    breathingActive,
    breathingElapsed,
    baselineRmssd,
    recoveryScore,
    signalGatePassed,
  });

  useEffect(() => {
    latestPropsRef.current = {
      telemetry,
      prediction,
      studySeconds,
      postureScore,
      breathingActive,
      breathingElapsed,
      baselineRmssd,
      recoveryScore,
      signalGatePassed,
    };
  }, [
    telemetry,
    prediction,
    studySeconds,
    postureScore,
    breathingActive,
    breathingElapsed,
    baselineRmssd,
    recoveryScore,
    signalGatePassed,
  ]);

  useEffect(() => {
    let lastSampleAt = 0;
    const id = window.setInterval(() => {
      const now = performance.now();
      if (now - lastSampleAt < 950) return;
      lastSampleAt = now;
      const current = latestPropsRef.current;
      const rmssd = current.telemetry.rmssd;
      if (!current.signalGatePassed || rmssd <= 0) return;

      const sample = { timestamp: now, rmssd };
      if (current.breathingActive) {
        exerciseSamplesRef.current.push(sample);
      } else {
        preSamplesRef.current.push(sample);
        preSamplesRef.current = preSamplesRef.current.filter(
          (entry) => now - entry.timestamp <= 15_000
        );
        setPreSampleCount(preSamplesRef.current.length);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  // Breathing timer inside PiP HUD
  useEffect(() => {
    if (!breathingActive) {
      onBreathingActiveChange?.(false, 0);
      return;
    }

    const startMs = performance.now() - breathingElapsed * 1000;
    const id = window.setInterval(() => {
      const next = Math.min(
        SESSION_DURATION_SEC,
        (performance.now() - startMs) / 1000
      );
      setBreathingElapsed(next);
      onBreathingActiveChange?.(true, next / SESSION_DURATION_SEC);

      if (next >= SESSION_DURATION_SEC) {
        setBreathingActive(false);
        onBreathingActiveChange?.(false, 1);
        const now = performance.now();
        const finalSamples = exerciseSamplesRef.current.filter(
          (sample) => now - sample.timestamp <= 10_000
        );
        const finalRmssd = median(finalSamples.map((sample) => sample.rmssd));
        const base = latestPropsRef.current.baselineRmssd;
        const score =
          base !== null && finalSamples.length >= 5
            ? calculateVagalRecoveryScore(base, finalRmssd)
            : null;
        setRecoveryScore(score);
        if (base !== null && score !== null) {
          onBreathingComplete?.({
            timestamp: Date.now(),
            baselineRmssd: Number(base.toFixed(1)),
            finalRmssd: Number(finalRmssd.toFixed(1)),
            deltaRmssd: Number((finalRmssd - base).toFixed(1)),
            recoveryScore: score,
          });
        }
      }
    }, 50);

    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breathingActive]);

  const startPipBreathing = () => {
    const now = performance.now();
    const samples = preSamplesRef.current
      .filter((sample) => now - sample.timestamp <= 10_000)
      .map((sample) => sample.rmssd);
    if (!signalGatePassed || samples.length < 5) return;
    const base = median(samples);
    setBaselineRmssd(base);
    setRecoveryScore(null);
    setBreathingElapsed(0);
    exerciseSamplesRef.current = [];
    setBreathingActive(true);
  };

  const stopPipBreathing = () => {
    setBreathingActive(false);
    setBreathingElapsed(0);
    onBreathingActiveChange?.(false, 0);
  };

  const stopFallbackStream = useCallback(() => {
    fallbackStreamRef.current?.getTracks().forEach((track) => track.stop());
    fallbackStreamRef.current = null;
    const video = fallbackVideoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
  }, []);

  const attachHudWindow = useCallback(
    (win: Window) => {
      const styleEl = win.document.createElement("style");
      styleEl.textContent = PIP_STYLES;
      win.document.head.appendChild(styleEl);
      win.document.title = "NeuroPulse Study HUD";

      win.addEventListener(
        "pagehide",
        () => {
          setPipWindow(null);
          setBreathingActive(false);
          onBreathingActiveChange?.(false, 0);
        },
        { once: true }
      );

      setPipWindow(win);
    },
    [onBreathingActiveChange]
  );

  const openDetachedHud = useCallback((): boolean => {
    const win = window.open(
      "",
      "neuropulse-study-hud",
      "popup=yes,width=340,height=190,resizable=yes"
    );
    if (!win) return false;

    attachHudWindow(win);
    setPipNotice(
      "Opened the interactive HUD in a separate window because Document PiP is unavailable."
    );
    return true;
  }, [attachHudWindow]);

  useEffect(() => () => stopFallbackStream(), [stopFallbackStream]);

  // Fallback <canvas> -> <video>.requestPictureInPicture() renderer loop
  useEffect(() => {
    if (!fallbackActive) return;

    const timer = window.setInterval(() => {
      const canvas = fallbackCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const s = latestPropsRef.current;
      drawCanvasMiniHud(ctx, canvas.width, canvas.height, s);
    }, 67); // ~15 FPS

    return () => window.clearInterval(timer);
  }, [fallbackActive]);

  const closePip = useCallback(() => {
    if (pipWindow && !pipWindow.closed) {
      pipWindow.close();
    }
    setPipWindow(null);
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
    }
    stopFallbackStream();
    setFallbackActive(false);
    setBreathingActive(false);
    onBreathingActiveChange?.(false, 0);
  }, [pipWindow, onBreathingActiveChange, stopFallbackStream]);

  const openPip = async () => {
    setPipNotice(null);
    if (pipWindow || fallbackActive) {
      closePip();
      return;
    }

    const docPip = (
      window as unknown as { documentPictureInPicture?: DocumentPictureInPictureApi }
    ).documentPictureInPicture;

    if (docPip && typeof docPip.requestWindow === "function") {
      try {
        const win = await docPip.requestWindow({ width: 276, height: 168 });
        attachHudWindow(win);
        return;
      } catch {
        if (openDetachedHud()) return;
      }
    }

    if (!docPip && openDetachedHud()) return;

    // Fallback: Canvas -> Video Picture-in-Picture
    try {
      const canvas = fallbackCanvasRef.current;
      const video = fallbackVideoRef.current;
      if (!canvas || !video || !document.pictureInPictureEnabled) {
        throw new Error("Picture-in-Picture is not supported in this browser.");
      }

      const ctx = canvas.getContext("2d");
      if (ctx) {
        drawCanvasMiniHud(ctx, canvas.width, canvas.height, latestPropsRef.current);
      }

      const stream = canvas.captureStream(15);
      fallbackStreamRef.current = stream;
      video.srcObject = stream;
      await video.play();

      const onLeave = () => {
        setFallbackActive(false);
        stopFallbackStream();
        video.removeEventListener("leavepictureinpicture", onLeave);
      };
      video.addEventListener("leavepictureinpicture", onLeave);

      await video.requestPictureInPicture();
      setFallbackActive(true);
    } catch (err) {
      stopFallbackStream();
      if (openDetachedHud()) return;
      const msg =
        err instanceof Error ? err.message : "Unable to launch floating HUD.";
      setPipNotice(msg);
    }
  };

  const isOpen = Boolean(pipWindow) || fallbackActive;
  const ringVisual = resolveRingVisual(prediction, postureScore);
  const formattedTimer = formatMmSs(studySeconds);

  const fullCycle = HALF_CYCLE_SEC * 2;
  const cyclePos = breathingElapsed % fullCycle;
  const isInhale = cyclePos < HALF_CYCLE_SEC;
  const phaseProgress = isInhale
    ? cyclePos / HALF_CYCLE_SEC
    : (cyclePos - HALF_CYCLE_SEC) / HALF_CYCLE_SEC;
  const orbScale = isInhale
    ? 0.56 + 0.44 * (0.5 - 0.5 * Math.cos(Math.PI * phaseProgress))
    : 1.0 - 0.44 * (0.5 - 0.5 * Math.cos(Math.PI * phaseProgress));
  const rmssdDelta =
    baselineRmssd !== null && signalGatePassed && telemetry.rmssd > 0
      ? telemetry.rmssd - baselineRmssd
      : 0;
  const liveRecoveryScore =
    baselineRmssd !== null && signalGatePassed
      ? calculateVagalRecoveryScore(baselineRmssd, telemetry.rmssd)
      : null;

  return (
    <>
      <button
        onClick={openPip}
        title="Open always-on-top floating study mini-HUD"
        className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
          isOpen
            ? "border-sky-400/60 bg-sky-500/20 text-sky-200"
            : "border-slate-700 bg-slate-800/70 text-slate-200 hover:bg-slate-800"
        }`}
      >
        {isOpen ? (
          <>
            <X className="h-3.5 w-3.5 text-sky-300" />
            Close Study HUD
          </>
        ) : (
          <>
            <PictureInPicture2 className="h-3.5 w-3.5 text-sky-400" />
            Pop Out Study HUD
          </>
        )}
      </button>

      {pipNotice && (
        <span className="text-[11px] text-amber-300">{pipNotice}</span>
      )}

      {/* Hidden elements used only for the Canvas -> Video PiP fallback */}
      <canvas
        ref={fallbackCanvasRef}
        width={300}
        height={176}
        className="hidden"
      />
      <video
        ref={fallbackVideoRef}
        muted
        playsInline
        aria-hidden="true"
        className="fixed left-0 top-0 h-px w-px opacity-0 pointer-events-none"
      />

      {/* React Portal into Document Picture-in-Picture window */}
      {pipWindow &&
        createPortal(
          <div className="hud-shell">
            <div className="top-row">
              <div className="brand">
                <div
                  className="ring"
                  style={{
                    color: ringVisual.color,
                    boxShadow: `0 0 12px ${ringVisual.glow}`,
                  }}
                />
                <span className="state-text">{ringVisual.shortLabel}</span>
              </div>
              <span className="timer">{formattedTimer}</span>
            </div>

            {breathingActive ? (
              <div className="pacer-box">
                <div className="pacer-orb-wrap">
                  <div
                    className="pacer-orb"
                    style={{ transform: `scale(${orbScale})` }}
                  />
                </div>
                <div className="pacer-info">
                  <div className="pacer-phase">
                    {isInhale ? "INHALE" : "EXHALE"}{" "}
                    {(
                      HALF_CYCLE_SEC -
                      (isInhale ? cyclePos : cyclePos - HALF_CYCLE_SEC)
                    ).toFixed(1)}
                    s
                  </div>
                  <div className="pacer-sub">
                    {Math.round(breathingElapsed)}s / {SESSION_DURATION_SEC}s · Δ{" "}
                    {rmssdDelta >= 0 ? "+" : ""}
                    {rmssdDelta.toFixed(1)} ms · score{" "}
                    {recoveryScore ?? liveRecoveryScore ?? "--"}/100
                  </div>
                  <button className="cancel-btn" onClick={stopPipBreathing}>
                    Stop Reset
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="metrics">
                  <div className="metric-box">
                    <div className="metric-label">HEART RATE</div>
                    <div className="metric-val">
                      {telemetry.bpm > 0 ? telemetry.bpm.toFixed(0) : "--"}
                      <span className="metric-unit">BPM</span>
                    </div>
                  </div>
                  <div className="metric-box">
                    <div className="metric-label">HRV RMSSD</div>
                    <div className="metric-val">
                      {telemetry.rmssd > 0 ? telemetry.rmssd.toFixed(0) : "--"}
                      <span className="metric-unit">ms</span>
                    </div>
                  </div>
                  <div className="metric-box">
                    <div className="metric-label">VAGAL</div>
                    <div className="metric-val">
                      {telemetry.vagalToneScore > 0
                        ? telemetry.vagalToneScore
                        : "--"}
                      <span className="metric-unit">/100</span>
                    </div>
                  </div>
                </div>

                {recoveryScore !== null && (
                  <div className="pacer-sub">
                    Last Vagal Recovery Score: {recoveryScore}/100 · observed
                    RMSSD change only
                  </div>
                )}

                <button
                  className="reset-btn"
                  onClick={startPipBreathing}
                  disabled={!signalGatePassed || preSampleCount < 5}
                >
                  {preSampleCount < 5
                    ? `Collecting pre-break baseline (${preSampleCount}/5)`
                    : "Start 60s paced-breathing break"}
                </button>
              </>
            )}
          </div>,
          pipWindow.document.body
        )}
    </>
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

function resolveRingVisual(
  prediction: CognitivePrediction | null,
  postureScore: number
): { color: string; glow: string; shortLabel: string } {
  if (!prediction) {
    return {
      color: "#38bdf8",
      glow: "rgba(56, 189, 248, 0.55)",
      shortLabel: "Calibrating Biometrics",
    };
  }
  if (prediction.state === "focused") {
    return {
      color: "#10b981",
      glow: "rgba(16, 185, 129, 0.65)",
      shortLabel: postureScore < 65 ? "Flow · Watch Posture" : "Optimal Flow",
    };
  }
  if (prediction.state === "stress") {
    if (prediction.probabilities.stress >= 0.65) {
      return {
        color: "#fb7185",
        glow: "rgba(251, 113, 133, 0.7)",
        shortLabel: "Sympathetic Overload",
      };
    }
    return {
      color: "#f59e0b",
      glow: "rgba(245, 158, 11, 0.65)",
      shortLabel: "Rising Cognitive Load",
    };
  }
  return {
    color: "#fb7185",
    glow: "rgba(251, 113, 133, 0.65)",
    shortLabel: "Fatigue / Vigilance Decay",
  };
}

function formatMmSs(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function drawCanvasMiniHud(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: {
    telemetry: DspTelemetry;
    prediction: CognitivePrediction | null;
    studySeconds: number;
    postureScore: number;
  }
) {
  ctx.fillStyle = "#060911";
  ctx.fillRect(0, 0, w, h);

  const ring = resolveRingVisual(state.prediction, state.postureScore);

  ctx.strokeStyle = ring.color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(22, 24, 7, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "#f1f5f9";
  ctx.font = "700 12px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(ring.shortLabel, 38, 28);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 12px ui-monospace, monospace";
  ctx.textAlign = "right";
  ctx.fillText(formatMmSs(state.studySeconds), w - 14, 28);
  ctx.textAlign = "left";

  const boxes = [
    {
      label: "BPM",
      val: state.telemetry.bpm > 0 ? state.telemetry.bpm.toFixed(0) : "--",
    },
    {
      label: "RMSSD",
      val:
        state.telemetry.rmssd > 0
          ? `${state.telemetry.rmssd.toFixed(0)}ms`
          : "--",
    },
    {
      label: "VAGAL",
      val:
        state.telemetry.vagalToneScore > 0
          ? `${state.telemetry.vagalToneScore}`
          : "--",
    },
  ];

  boxes.forEach((b, idx) => {
    const bx = 12 + idx * 94;
    const by = 52;
    ctx.fillStyle = "#0b1120";
    ctx.fillRect(bx, by, 86, 62);
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, 86, 62);

    ctx.fillStyle = "#64748b";
    ctx.font = "600 10px ui-monospace, monospace";
    ctx.fillText(b.label, bx + 8, by + 20);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "700 18px ui-monospace, monospace";
    ctx.fillText(b.val, bx + 8, by + 46);
  });

  ctx.fillStyle = "#64748b";
  ctx.font = "500 11px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText("NeuroPulse Study Companion (Canvas PiP)", 14, h - 18);
}
