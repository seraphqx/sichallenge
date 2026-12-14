import type {
  BreathingResetRecord,
  CognitiveStateId,
  SessionSnapshot,
} from "@/types/neuropulse";

const SNAPSHOTS_KEY = "neuropulse_session_snapshots_v1";
const RESETS_KEY = "neuropulse_breathing_resets_v1";
const MAX_SNAPSHOTS = 480; // up to 8 hours of 1-minute samples

export interface PeakWindowSummary {
  startTs: number;
  endTs: number;
  state: Exclude<CognitiveStateId, "focused">;
  minutes: number;
  peakBpm: number;
  minRmssd: number;
}

export interface SessionSummaryReport {
  totalSnapshots: number;
  totalMinutes: number;
  totalFlowMinutes: number;
  flowPct: number;
  stressMinutes: number;
  fatigueMinutes: number;
  avgBpm: number;
  avgRmssd: number;
  avgPostureScore: number;
  avgResetDeltaRmssd: number | null;
  peakLoadWindows: PeakWindowSummary[];
  bestHourLabel: string | null;
}

export function loadSessionSnapshots(): SessionSnapshot[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SNAPSHOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendSessionSnapshot(
  snapshot: SessionSnapshot
): SessionSnapshot[] {
  const existing = loadSessionSnapshots();
  const next = [...existing, snapshot].slice(-MAX_SNAPSHOTS);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function loadBreathingResets(): BreathingResetRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendBreathingReset(
  record: BreathingResetRecord
): BreathingResetRecord[] {
  const existing = loadBreathingResets();
  const next = [...existing, record].slice(-100);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(RESETS_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function clearSessionAnalytics(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SNAPSHOTS_KEY);
    window.localStorage.removeItem(RESETS_KEY);
  } catch {
    // Ignore
  }
}

export function computeSessionSummary(
  snapshots: readonly SessionSnapshot[],
  resets: readonly BreathingResetRecord[]
): SessionSummaryReport {
  if (snapshots.length === 0) {
    return {
      totalSnapshots: 0,
      totalMinutes: 0,
      totalFlowMinutes: 0,
      flowPct: 0,
      stressMinutes: 0,
      fatigueMinutes: 0,
      avgBpm: 0,
      avgRmssd: 0,
      avgPostureScore: 0,
      avgResetDeltaRmssd: null,
      peakLoadWindows: [],
      bestHourLabel: null,
    };
  }

  let flowCount = 0;
  let stressCount = 0;
  let fatigueCount = 0;
  let sumBpm = 0;
  let sumRmssd = 0;
  let sumPosture = 0;

  const hourStats = new Map<number, { flow: number; total: number }>();
  const peakLoadWindows: PeakWindowSummary[] = [];
  let activeWindow: PeakWindowSummary | null = null;

  for (const s of snapshots) {
    sumBpm += s.bpm;
    sumRmssd += s.rmssd;
    sumPosture += s.postureScore;

    const hour = new Date(s.timestamp).getHours();
    const hs = hourStats.get(hour) ?? { flow: 0, total: 0 };
    hs.total += 1;

    if (s.cognitiveState === "focused") {
      flowCount++;
      hs.flow += 1;
      if (activeWindow) {
        peakLoadWindows.push(activeWindow);
        activeWindow = null;
      }
    } else {
      if (s.cognitiveState === "stress") stressCount++;
      else fatigueCount++;

      if (activeWindow && activeWindow.state === s.cognitiveState) {
        activeWindow.endTs = s.timestamp;
        activeWindow.minutes += 1;
        activeWindow.peakBpm = Math.max(activeWindow.peakBpm, s.bpm);
        activeWindow.minRmssd = Math.min(activeWindow.minRmssd, s.rmssd);
      } else {
        if (activeWindow) peakLoadWindows.push(activeWindow);
        activeWindow = {
          startTs: s.timestamp,
          endTs: s.timestamp,
          state: s.cognitiveState,
          minutes: 1,
          peakBpm: s.bpm,
          minRmssd: s.rmssd,
        };
      }
    }
    hourStats.set(hour, hs);
  }
  if (activeWindow) peakLoadWindows.push(activeWindow);

  let bestHourLabel: string | null = null;
  let bestHourScore = -1;
  for (const [hr, stat] of hourStats.entries()) {
    const ratio = stat.flow / Math.max(1, stat.total);
    if (ratio > bestHourScore) {
      bestHourScore = ratio;
      bestHourLabel = `${String(hr).padStart(2, "0")}:00 (${Math.round(ratio * 100)}% flow)`;
    }
  }

  const avgResetDeltaRmssd =
    resets.length > 0
      ? Number(
          (
            resets.reduce((acc, r) => acc + r.deltaRmssd, 0) / resets.length
          ).toFixed(1)
        )
      : null;

  const total = snapshots.length;

  return {
    totalSnapshots: total,
    totalMinutes: total,
    totalFlowMinutes: flowCount,
    flowPct: Math.round((flowCount / total) * 100),
    stressMinutes: stressCount,
    fatigueMinutes: fatigueCount,
    avgBpm: Number((sumBpm / total).toFixed(1)),
    avgRmssd: Number((sumRmssd / total).toFixed(1)),
    avgPostureScore: Math.round(sumPosture / total),
    avgResetDeltaRmssd,
    peakLoadWindows,
    bestHourLabel,
  };
}

export function buildMarkdownReport(
  summary: SessionSummaryReport,
  snapshots: readonly SessionSnapshot[],
  resets: readonly BreathingResetRecord[]
): string {
  const dateStr = new Date().toISOString().slice(0, 10);
  const lines: string[] = [
    `# NeuroPulse Brain Battery & Focus Report (${dateStr})`,
    "",
    "_100% locally generated on-device · Educational & wellness summary only._",
    "",
    "## Session Overview",
    `- **Logged Study Intervals:** ${summary.totalSnapshots} min`,
    `- **Total Optimal Flow:** ${summary.totalFlowMinutes} min (${summary.flowPct}%)`,
    `- **Sympathetic Load / Stress:** ${summary.stressMinutes} min`,
    `- **Neural Fatigue / Slump:** ${summary.fatigueMinutes} min`,
    `- **Mean Heart Rate:** ${summary.avgBpm} BPM`,
    `- **Mean HRV (RMSSD):** ${summary.avgRmssd} ms`,
    `- **Mean Head Posture Score:** ${summary.avgPostureScore}/100`,
    `- **Peak Focus Hour:** ${summary.bestHourLabel ?? "N/A"}`,
    `- **Breathing Reset Avg HRV Recovery:** ${
      summary.avgResetDeltaRmssd !== null
        ? `${summary.avgResetDeltaRmssd >= 0 ? "+" : ""}${summary.avgResetDeltaRmssd} ms`
        : "No resets logged"
    }`,
    "",
    "## Peak Stress / Fatigue Windows",
  ];

  if (summary.peakLoadWindows.length === 0) {
    lines.push("- None detected.");
  } else {
    for (const w of summary.peakLoadWindows) {
      const start = new Date(w.startTs).toLocaleTimeString();
      const end = new Date(w.endTs).toLocaleTimeString();
      lines.push(
        `- **${w.state.toUpperCase()}** (${start} – ${end}, ${w.minutes} min) · Peak ${w.peakBpm.toFixed(0)} BPM · Min RMSSD ${w.minRmssd.toFixed(1)} ms`
      );
    }
  }

  if (resets.length > 0) {
    lines.push("", "## Vagal Breathing Resets");
    for (const r of resets) {
      lines.push(
        `- ${new Date(r.timestamp).toLocaleTimeString()}: ${r.baselineRmssd} ms → ${r.finalRmssd} ms (Δ ${r.deltaRmssd >= 0 ? "+" : ""}${r.deltaRmssd} ms)`
      );
    }
  }

  lines.push("", `## Raw Snapshots (${snapshots.length})`, "```json");
  lines.push(JSON.stringify(snapshots, null, 2));
  lines.push("```");
  return lines.join("\n");
}
