/**
 * Computes rolling rPPG telemetry from client-posted camera samples and holds
 * the last stable reading through motion artifacts; samples never leave this browser.
 */
/// <reference lib="webworker" />

import {
  AdaptiveBpmTracker,
  processMultiRoiRppgWindow,
  smoothDspTelemetry,
  WINDOW_DURATION_MS,
} from "@/lib/dsp";
import type {
  DspTelemetry,
  RgbSample,
  WorkerInboundMessage,
  WorkerOutboundMessage,
} from "@/types/neuropulse";

const BUFFER_RETENTION_MS = WINDOW_DURATION_MS + 600;
const PROCESS_INTERVAL_FRAMES = 3; // ~10 Hz DSP update at 30 FPS input

let sampleBuffer: RgbSample[] = [];
let frameCounter = 0;
let previousTelemetry: DspTelemetry | null = null;
let motionRecovery = false;
let stabilizationUntil = 0;
const bpmTracker = new AdaptiveBpmTracker();
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

function stopHeartbeat() {
  if (heartbeatTimer !== null) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

self.onmessage = (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;

  if (msg.type === "start-heartbeat") {
    stopHeartbeat();
    const intervalMs = Math.max(20, Math.min(200, msg.intervalMs ?? 33));
    heartbeatTimer = setInterval(() => {
      const hb: WorkerOutboundMessage = {
        type: "heartbeat",
        timestamp: performance.now(),
      };
      self.postMessage(hb);
    }, intervalMs);
    return;
  }

  if (msg.type === "stop-heartbeat") {
    stopHeartbeat();
    return;
  }

  if (msg.type === "reset") {
    sampleBuffer = [];
    frameCounter = 0;
    previousTelemetry = null;
    motionRecovery = false;
    stabilizationUntil = 0;
    bpmTracker.reset();
    return;
  }

  if (msg.type === "sample" && msg.sample) {
    const sample = msg.sample;
    if (
      !Number.isFinite(sample.timestamp) ||
      !Number.isFinite(sample.r) ||
      !Number.isFinite(sample.g) ||
      !Number.isFinite(sample.b)
    ) {
      return;
    }

    // Ensure strictly monotonic timestamps
    if (
      sampleBuffer.length > 0 &&
      sample.timestamp <= sampleBuffer[sampleBuffer.length - 1].timestamp
    ) {
      return;
    }

    if (sample.motionArtifact) {
      if (!motionRecovery) {
        sampleBuffer = [];
        frameCounter = 0;
        bpmTracker.reset();
        motionRecovery = true;
      }
      stabilizationUntil = sample.timestamp + 900;
      if (previousTelemetry) {
        self.postMessage({
          type: "telemetry",
          telemetry: { ...previousTelemetry, stabilizing: true },
        } satisfies WorkerOutboundMessage);
      }
      return;
    }

    if (motionRecovery && sample.timestamp < stabilizationUntil) return;

    sampleBuffer.push(sample);
    const cutoff = sample.timestamp - BUFFER_RETENTION_MS;
    while (sampleBuffer.length > 0 && sampleBuffer[0].timestamp < cutoff) {
      sampleBuffer.shift();
    }

    frameCounter++;
    if (frameCounter % PROCESS_INTERVAL_FRAMES === 0 || sampleBuffer.length < 30) {
      const rawTelemetry = processMultiRoiRppgWindow(sampleBuffer);
      const stabilizedTelemetry = bpmTracker.update(rawTelemetry);
      if (
        motionRecovery &&
        (stabilizedTelemetry.signalQuality !== "LOCKED" ||
          stabilizedTelemetry.bpm <= 0)
      ) {
        self.postMessage({
          type: "telemetry",
          telemetry: {
            ...(previousTelemetry ?? stabilizedTelemetry),
            stabilizing: true,
          },
        } satisfies WorkerOutboundMessage);
        return;
      }

      motionRecovery = false;
      const telemetry = smoothDspTelemetry(
        previousTelemetry,
        stabilizedTelemetry
      );
      previousTelemetry = { ...telemetry, stabilizing: false };
      const response: WorkerOutboundMessage = {
        type: "telemetry",
        telemetry: previousTelemetry,
      };
      self.postMessage(response);
    }
  }
};
