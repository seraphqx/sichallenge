/**
 * Displays and exports the user's in-memory session snapshots and reset records.
 * Receives page-local observations and never persists or transmits biometric data.
 */
"use client";

import React, { useMemo, useState } from "react";
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
  PlusCircle,
  Trash2,
} from "lucide-react";
import {
  buildMarkdownReport,
  computeSessionSummary,
} from "@/lib/sessionAnalytics";
import type {
  BreathingResetRecord,
  SessionSnapshot,
} from "@/types/neuropulse";

interface SessionAnalyticsPanelProps {
  snapshots: SessionSnapshot[];
  resets: BreathingResetRecord[];
  onCaptureNow: () => void;
  onClearHistory: () => void;
}

export function SessionAnalyticsPanel({
  snapshots,
  resets,
  onCaptureNow,
  onClearHistory,
}: SessionAnalyticsPanelProps) {
  const [expanded, setExpanded] = useState(true);

  const summary = useMemo(
    () => computeSessionSummary(snapshots, resets),
    [snapshots, resets]
  );

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportMarkdown = () => {
    const md = buildMarkdownReport(summary, snapshots, resets);
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadFile(
      md,
      `neuropulse-study-summary-${dateStr}.md`,
      "text/markdown;charset=utf-8"
    );
  };

  const handleExportJson = () => {
    const payload = JSON.stringify({ summary, snapshots, resets }, null, 2);
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadFile(
      payload,
      `neuropulse-study-summary-${dateStr}.json`,
      "application/json"
    );
  };

  const recentSnapshots = snapshots.slice(-48);
  const maxRmssd = Math.max(
    80,
    ...recentSnapshots.map((s) => s.rmssd)
  );

  return (
    <section className="rounded-xl border border-slate-800/90 bg-[#0b1120]/90 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
            <BarChart3 className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Session Analytics — Signal &amp; Focus Timeline
              </h2>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              In-memory, 1-min snapshots ·{" "}
              {summary.bestHourLabel
                ? `Peak focus hour: ${summary.bestHourLabel}`
                : "Recording automatic 1-minute study intervals"}
            </p>
          </div>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onCaptureNow}
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
          >
            <PlusCircle className="h-3.5 w-3.5 text-sky-400" />
            Log Snapshot
          </button>
          <button
            onClick={handleExportMarkdown}
            disabled={snapshots.length === 0}
            className="flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export Study Summary (.md)
          </button>
          <button
            onClick={handleExportJson}
            disabled={snapshots.length === 0}
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40"
          >
            JSON
          </button>
          {snapshots.length > 0 && (
            <button
              onClick={onClearHistory}
              title="Clear in-memory session history"
              className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="mt-4 space-y-4">
          {/* 4 Summary KPIs */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-800 bg-[#070b15] p-3">
              <div className="font-mono text-[10px] uppercase text-slate-500">
                Total Flow Minutes
              </div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-400">
                {summary.totalFlowMinutes}
                <span className="ml-1 text-xs font-normal text-slate-400">
                  min ({summary.flowPct}%)
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#070b15] p-3">
              <div className="font-mono text-[10px] uppercase text-slate-500">
                Exploratory Load-like / Fatigue-like Windows
              </div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-300">
                {summary.peakLoadWindows.length}
                <span className="ml-1 text-xs font-normal text-slate-400">
                  ({summary.stressMinutes + summary.fatigueMinutes} min)
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#070b15] p-3">
              <div className="font-mono text-[10px] uppercase text-slate-500">
                HRV Reset Recovery
              </div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-sky-300">
                {summary.avgResetDeltaRmssd !== null
                  ? `${summary.avgResetDeltaRmssd >= 0 ? "+" : ""}${summary.avgResetDeltaRmssd} ms`
                  : "--"}
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#070b15] p-3">
              <div className="font-mono text-[10px] uppercase text-slate-500">
                Avg Posture / Battery
              </div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-100">
                {summary.totalSnapshots > 0
                  ? `${summary.avgPostureScore}`
                  : "--"}
                <span className="ml-1 text-xs font-normal text-slate-400">
                  /100
                </span>
              </div>
            </div>
          </div>

          {/* Focus & HRV Timeline Strip */}
          <div className="rounded-lg border border-slate-800 bg-[#070b15] p-3">
            <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-mono uppercase tracking-wider text-slate-500">
                Exploratory Model-State Timeline (RMSSD Bars)
              </span>
              <div className="flex items-center gap-3 font-mono text-[10px]">
                <span className="flex items-center gap-1 text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Focused-like
                </span>
                <span className="flex items-center gap-1 text-rose-300">
                  <span className="h-2 w-2 rounded-full bg-rose-400" />
                  Load-like
                </span>
                <span className="flex items-center gap-1 text-amber-300">
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  Fatigue-like
                </span>
              </div>
            </div>

            {recentSnapshots.length === 0 ? (
              <div className="flex h-20 items-center justify-center text-xs text-slate-500">
                Snapshots are kept only while this page is open and logged
                automatically every 60 seconds (or use &ldquo;Log Snapshot&rdquo;).
              </div>
            ) : (
              <div className="flex h-24 items-end gap-1.5 pt-2">
                {recentSnapshots.map((s, idx) => {
                  const hPct = Math.max(
                    12,
                    Math.round((s.rmssd / maxRmssd) * 100)
                  );
                  const barColor =
                    s.cognitiveState === "focused"
                      ? "bg-emerald-400/85"
                      : s.cognitiveState === "stress"
                        ? "bg-rose-400/85"
                        : "bg-amber-400/85";
                  const timeStr = new Date(s.timestamp).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  return (
                    <div
                      key={`${s.timestamp}-${idx}`}
                      title={`${timeStr} · ${s.cognitiveState.toUpperCase()} · ${s.bpm.toFixed(0)} BPM · RMSSD ${s.rmssd.toFixed(1)} ms · Posture ${s.postureScore}/100`}
                      className="group relative flex flex-1 flex-col items-center justify-end h-full"
                    >
                      <div
                        className={`w-full max-w-[20px] rounded-t-sm transition-all ${barColor} ${
                          s.breathingResetActive
                            ? "ring-1 ring-sky-300"
                            : ""
                        }`}
                        style={{ height: `${hPct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <p className="text-[10px] leading-relaxed text-slate-500">
            Model-state labels come from illustrative, unvalidated weights.
            They are not diagnoses or validated measures of focus, stress, or
            fatigue.
          </p>
        </div>
      )}
    </section>
  );
}
