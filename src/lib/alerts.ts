import type { CognitivePrediction } from "@/types/neuropulse";

export interface AlertEvent {
  id: number;
  timestamp: number;
  reason: "stress" | "fatigue";
  sustainedSec: number;
  title: string;
  message: string;
}

export class AlertTracker {
  private overloadStartMs: number | null = null;
  private overloadKind: "stress" | "fatigue" | null = null;
  private lastAlertMs = 0;
  private nextId = 1;

  reset(): void {
    this.overloadStartMs = null;
    this.overloadKind = null;
  }

  /**
   * Evaluates current cognitive state against sustained-duration debounce
   * and Flow-state suppression rules.
   */
  evaluate(
    prediction: CognitivePrediction | null,
    nowMs: number,
    thresholdMs: number,
    cooldownMs = 180_000,
    enabled = true
  ): {
    sustainedSec: number;
    suppressedByFlow: boolean;
    triggered: AlertEvent | null;
  } {
    if (!enabled || !prediction) {
      this.reset();
      return { sustainedSec: 0, suppressedByFlow: false, triggered: null };
    }

    // Flow-State Suppression: never interrupt Optimal Flow
    if (prediction.state === "focused") {
      this.reset();
      return { sustainedSec: 0, suppressedByFlow: true, triggered: null };
    }

    const activeKind: "stress" | "fatigue" | null =
      prediction.state === "stress" && prediction.probabilities.stress >= 0.55
        ? "stress"
        : prediction.state === "fatigue" &&
            prediction.probabilities.fatigue >= 0.55
          ? "fatigue"
          : null;

    if (!activeKind) {
      this.reset();
      return { sustainedSec: 0, suppressedByFlow: false, triggered: null };
    }

    if (this.overloadStartMs === null || this.overloadKind !== activeKind) {
      this.overloadStartMs = nowMs;
      this.overloadKind = activeKind;
    }

    const sustainedMs = Math.max(0, nowMs - this.overloadStartMs);
    const sustainedSec = Math.round(sustainedMs / 1000);

    if (
      sustainedMs >= thresholdMs &&
      (this.lastAlertMs === 0 || nowMs - this.lastAlertMs >= cooldownMs)
    ) {
      this.lastAlertMs = nowMs;
      const minsLabel =
        sustainedSec >= 60
          ? `${Math.max(1, Math.round(sustainedSec / 60))} min`
          : `${sustainedSec}s`;

      const title = "NeuroPulse Study Companion";
      const message =
        activeKind === "stress"
          ? `High cognitive load detected for ${minsLabel} — take a 60s vagal breathing reset?`
          : `Neural fatigue / vigilance decay detected for ${minsLabel} — pause for a 60s reset or posture check.`;

      return {
        sustainedSec,
        suppressedByFlow: false,
        triggered: {
          id: this.nextId++,
          timestamp: Date.now(),
          reason: activeKind,
          sustainedSec,
          title,
          message,
        },
      };
    }

    return { sustainedSec, suppressedByFlow: false, triggered: null };
  }
}

let sharedAudioCtx: AudioContext | null = null;

/**
 * Synthesizes a soft, ambient sine-wave harmonic chime via WebAudio API
 * (zero external audio files).
 */
export function playAmbientChime(volume = 0.35, muted = false): boolean {
  if (muted || volume <= 0 || typeof window === "undefined") return false;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return false;

  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }

    const now = sharedAudioCtx.currentTime;
    const masterGain = sharedAudioCtx.createGain();
    const peakGain = Math.min(0.25, Math.max(0.02, volume * 0.22));
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(peakGain, now + 0.14);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);
    masterGain.connect(sharedAudioCtx.destination);

    // Warm harmonic triad (A4-ish 432 Hz + 540 Hz + 648 Hz)
    const freqs = [432, 540, 648];
    freqs.forEach((f, idx) => {
      if (!sharedAudioCtx) return;
      const osc = sharedAudioCtx.createOscillator();
      const voiceGain = sharedAudioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, now + idx * 0.09);
      voiceGain.gain.setValueAtTime(idx === 0 ? 0.55 : 0.3, now);
      osc.connect(voiceGain);
      voiceGain.connect(masterGain);
      osc.start(now + idx * 0.09);
      osc.stop(now + 1.95);
    });

    return true;
  } catch {
    return false;
  }
}

export function sendDesktopNotification(title: string, body: string): boolean {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return false;
  }
  if (Notification.permission !== "granted") {
    return false;
  }
  try {
    new Notification(title, {
      body,
      tag: "neuropulse-study-companion",
      silent: true, // WebAudio chime handles gentle audio
    });
    return true;
  } catch {
    return false;
  }
}
