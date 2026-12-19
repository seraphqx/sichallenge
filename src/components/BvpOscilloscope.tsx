/**
 * Draws the locally filtered BVP trace and frequency spectrum alongside beat
 * telemetry; raw video is never accepted by this presentation component.
 */
"use client";

import React, { useEffect, useRef } from "react";
import type { SignalQualityLevel, SpectrumBin } from "@/types/neuropulse";

interface BvpOscilloscopeProps {
  waveform: number[];
  peakIndices: number[];
  spectrum: SpectrumBin[];
  bpm: number;
  sqi: number;
  signalQuality: SignalQualityLevel;
  ibiList: number[];
  signalQualityPercent: number;
  readingReady: boolean;
}

export function BvpOscilloscope({
  waveform,
  peakIndices,
  spectrum,
  bpm,
  sqi,
  signalQuality,
  ibiList,
  signalQualityPercent,
  readingReady,
}: BvpOscilloscopeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dataRef = useRef({
    waveform,
    peakIndices,
    signalQuality,
  });

  useEffect(() => {
    dataRef.current = { waveform, peakIndices, signalQuality };
  }, [waveform, peakIndices, signalQuality]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;

    const render = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(300, Math.round(rect.width * dpr));
      const targetH = Math.max(140, Math.round(rect.height * dpr));

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Oscilloscope subtle graticule
      ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
      ctx.lineWidth = 1 * dpr;
      const cols = 10;
      const rows = 4;
      for (let c = 1; c < cols; c++) {
        const x = (c / cols) * w;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        const y = (r / rows) * h;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Baseline zero-axis
      ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const { waveform: wave, peakIndices: peaks, signalQuality: sq } =
        dataRef.current;

      if (wave.length < 4) {
        // Idle flatline scan pulse
        const scanX = ((now * 0.18) % rect.width) * dpr;
        ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.moveTo(0, h / 2);
        ctx.lineTo(w, h / 2);
        ctx.stroke();

        ctx.fillStyle = "rgba(56, 189, 248, 0.9)";
        ctx.beginPath();
        ctx.arc(scanX, h / 2, 3.5 * dpr, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Show trailing up to 240 samples (8 seconds @ 30 Hz) for crisp visibility
        const visibleCount = Math.min(wave.length, 240);
        const startIdx = wave.length - visibleCount;
        const slice = wave.slice(startIdx);

        let maxAbs = 0.001;
        for (let i = 0; i < slice.length; i++) {
          const a = Math.abs(slice[i]);
          if (a > maxAbs) maxAbs = a;
        }
        const yScale = (h * 0.38) / maxAbs;

        const strokeColor =
          sq === "LOCKED"
            ? "#10b981"
            : sq === "CALIBRATING"
              ? "#38bdf8"
              : "#f59e0b";

        const glowColor =
          sq === "LOCKED"
            ? "rgba(16, 185, 129, 0.28)"
            : sq === "CALIBRATING"
              ? "rgba(56, 189, 248, 0.28)"
              : "rgba(245, 158, 11, 0.25)";

        // Draw gradient fill beneath curve
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < slice.length; i++) {
          const x = (i / Math.max(1, slice.length - 1)) * w;
          const y = h / 2 - slice[i] * yScale;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, glowColor);
        grad.addColorStop(1, "rgba(6, 9, 17, 0)");
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();

        // Draw BVP waveform trace
        ctx.save();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2.2 * dpr;
        ctx.lineJoin = "round";
        ctx.shadowColor = strokeColor;
        ctx.shadowBlur = 8 * dpr;
        ctx.beginPath();
        for (let i = 0; i < slice.length; i++) {
          const x = (i / Math.max(1, slice.length - 1)) * w;
          const y = h / 2 - slice[i] * yScale;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();

        // Draw systolic beat-detection peak markers
        for (const pIdx of peaks) {
          const localIdx = pIdx - startIdx;
          if (localIdx < 0 || localIdx >= slice.length) continue;
          const x = (localIdx / Math.max(1, slice.length - 1)) * w;
          const y = h / 2 - slice[localIdx] * yScale;

          ctx.fillStyle = "#f8fafc";
          ctx.beginPath();
          ctx.arc(x, y, 3.2 * dpr, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = 1.5 * dpr;
          ctx.beginPath();
          ctx.arc(x, y, 6.2 * dpr, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, []);

  const latestIbi =
    ibiList.length > 0 ? Math.round(ibiList[ibiList.length - 1]) : null;

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0b1120]/90 p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              signalQuality === "LOCKED"
                ? "bg-emerald-400 animate-pulse"
                : signalQuality === "CALIBRATING"
                  ? "bg-sky-400 animate-pulse"
                  : "bg-amber-400"
            }`}
          />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Live Blood Volume Pulse (BVP) Oscilloscope
          </h2>
          <span className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
            POS + 0.75–3.0 Hz Zero-Phase Butterworth
          </span>
        </div>

        <div className="flex items-center gap-3 font-mono text-xs text-slate-400 tabular-nums">
          <span>
            Last IBI:{" "}
            <strong className="text-slate-200">
              {readingReady && latestIbi ? `${latestIbi} ms` : "--"}
            </strong>
          </span>
          <span>
            Signal quality:{" "}
            <strong
              className={
                signalQualityPercent >= 60
                  ? "text-emerald-400"
                  : "text-amber-400"
              }
            >
              {signalQualityPercent}%
            </strong>
          </span>
          <span>
            SQI:{" "}
            <strong
              className={
                sqi >= 0.5
                  ? "text-emerald-400"
                  : sqi >= 0.32
                    ? "text-sky-400"
                    : "text-amber-400"
              }
            >
              {(sqi * 100).toFixed(0)}%
            </strong>
          </span>
        </div>
      </div>

      {/* 60 FPS Oscilloscope Canvas */}
      <div className="relative h-40 w-full overflow-hidden rounded-lg border border-slate-800/80 bg-[#050810]">
        <canvas ref={canvasRef} className="h-full w-full block" />
        <div className="pointer-events-none absolute bottom-1.5 right-2 font-mono text-[10px] text-slate-500">
          8.0s rolling trace · white rings = detected systolic peaks
        </div>
      </div>

      {/* Compact FFT Spectral Power Distribution (45-180 BPM) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span className="font-mono uppercase tracking-wider text-slate-500">
            FFT Cardiac Power Spectrum (45–180 BPM)
          </span>
          <span className="font-mono tabular-nums text-slate-300">
            Peak: {readingReady && bpm > 0 ? `${bpm.toFixed(1)} BPM (${(bpm / 60).toFixed(2)} Hz)` : "Reading paused"}
          </span>
        </div>
        <div className="flex h-10 items-end gap-[2px] rounded-md border border-slate-800/70 bg-[#070b15] px-2 py-1.5">
          {spectrum.length === 0 ? (
            <div className="flex w-full items-center justify-center text-[10px] font-mono text-slate-600">
              Accumulating FFT bins...
            </div>
          ) : (
            spectrum.map((bin, idx) => {
              const isPeak =
                readingReady && bpm > 0 && Math.abs(bin.bpm - bpm) < 3.5;
              const heightPct = Math.max(6, Math.round(bin.power * 100));
              return (
                <div
                  key={idx}
                  title={`${bin.bpm.toFixed(0)} BPM`}
                  className={`flex-1 rounded-t-sm transition-all duration-150 ${
                    isPeak ? "bg-emerald-400" : "bg-sky-500/40"
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
