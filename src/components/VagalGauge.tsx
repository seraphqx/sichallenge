"use client";

import React from "react";

interface VagalGaugeProps {
  score: number; // 0-100
  rmssd: number; // ms
  locked: boolean;
}

export function VagalGauge({ score, rmssd, locked }: VagalGaugeProps) {
  const clamped = Math.max(0, Math.min(100, score));
  const radius = 58;
  const strokeWidth = 10;
  const cx = 74;
  const cy = 72;
  // 240-degree arc from 150deg to 390deg
  const startAngle = 150;
  const totalAngle = 240;
  const circumference = 2 * Math.PI * radius;
  const arcLength = (totalAngle / 360) * circumference;
  const filledLength = (clamped / 100) * arcLength;

  const zone =
    clamped >= 65
      ? { label: "High Vagal Tone", color: "#10b981" }
      : clamped >= 38
        ? { label: "Balanced Tone", color: "#38bdf8" }
        : { label: "Vagal Withdrawal", color: "#f59e0b" };

  return (
    <div className="flex items-center gap-4">
      <div className="relative flex-shrink-0">
        <svg width="148" height="122" viewBox="0 0 148 122" className="overflow-visible">
          <defs>
            <linearGradient id="vagalGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#f59e0b" />
              <stop offset="45%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#10b981" />
            </linearGradient>
          </defs>
          {/* Background track arc */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${circumference}`}
            transform={`rotate(${startAngle} ${cx} ${cy})`}
          />
          {/* Active value arc */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="url(#vagalGrad)"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${filledLength} ${circumference}`}
            transform={`rotate(${startAngle} ${cx} ${cy})`}
            className="transition-all duration-300 ease-out"
          />
          <text
            x={cx}
            y={cy - 4}
            textAnchor="middle"
            className="fill-slate-100 font-mono text-[26px] font-bold tabular-nums"
          >
            {locked || rmssd > 0 ? Math.round(clamped) : "--"}
          </text>
          <text
            x={cx}
            y={cy + 14}
            textAnchor="middle"
            className="fill-slate-400 font-mono text-[10px] tracking-wider uppercase"
          >
            VAGAL INDEX
          </text>
        </svg>
      </div>

      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex items-center gap-1.5">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: zone.color }}
          />
          <span className="text-xs font-semibold text-slate-200 truncate">
            {rmssd > 0 ? zone.label : "Calibrating HRV..."}
          </span>
        </div>
        <div className="text-xs text-slate-400">
          RMSSD:{" "}
          <span className="font-mono font-semibold text-slate-200 tabular-nums">
            {rmssd > 0 ? `${rmssd.toFixed(1)} ms` : "-- ms"}
          </span>
        </div>
        <p className="text-[11px] leading-snug text-slate-500">
          Parasympathetic beat-to-beat modulation derived from sub-sample systolic IBI intervals.
        </p>
      </div>
    </div>
  );
}
