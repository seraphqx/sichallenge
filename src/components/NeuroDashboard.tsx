/**
 * Coordinates local camera capture, worker DSP, browser-side inference, and
 * study controls; frames and biometric state stay in this page and worker memory.
 */
"use client";

import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  BellOff,
  Brain,
  Camera,
  Cpu,
  Crosshair,
  Eye,
  HeartPulse,
  Lock,
  Moon,
  Radio,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Timer,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wind,
  X,
} from "lucide-react";
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { assessSignalGate } from "@/lib/dsp";
import { getCalibrationGuidance } from "@/lib/calibrationGuidance";
import {
  createLocalFaceLandmarker,
  drawArOverlay,
  LowLightEnhancer,
  OcularTracker,
  SkinRoiExtractor,
  startWebcamStream,
  stopWebcamStream,
} from "@/lib/vision";
import {
  applyPostureFatigueAdjustment,
  NeuroCognitiveClassifier,
  STATE_METADATA,
} from "@/lib/neuroModel";
import {
  derivePersonalBaseline,
  getPersonalCalibrationPhase,
  isValidPersonalBaselineSample,
  PERSONAL_CALIBRATION_DURATION_MS,
  PERSONAL_CALIBRATION_MAX_DURATION_MS,
  PERSONAL_CALIBRATION_MIN_SAMPLES,
  type PersonalBaselineSample,
} from "@/lib/personalBaseline";
import { DEMO_PRESETS, SyntheticPhysioGenerator } from "@/lib/synthetic";
import {
  AlertTracker,
  playAmbientChime,
  sendDesktopNotification,
  type AlertEvent,
} from "@/lib/alerts";
import {
  appendBreathingReset,
  appendSessionSnapshot,
} from "@/lib/sessionAnalytics";
import type {
  BreathingResetRecord,
  CognitivePrediction,
  DemoPresetId,
  DspTelemetry,
  InputMode,
  OcularMetrics,
  PersonalBaseline,
  SessionSnapshot,
  WorkerOutboundMessage,
} from "@/types/neuropulse";
import { VagalGauge } from "./VagalGauge";
import { BvpOscilloscope } from "./BvpOscilloscope";
import { BreathingPacerModal } from "./BreathingPacerModal";
import { MethodologyDrawer } from "./MethodologyDrawer";
import { FloatingPipHud } from "./FloatingPipHud";
import { NeuralActivityPanel } from "./NeuralActivityPanel";
import { SessionAnalyticsPanel } from "./SessionAnalyticsPanel";
import { SignalQualityHud } from "./SignalQualityHud";
import { ValidationBenchmarkPanel } from "./ValidationBenchmarkPanel";
import { ContextualVitalsCoach } from "./ContextualVitalsCoach";
import { ScreenStudyTutor } from "./ScreenStudyTutor";

const INITIAL_TELEMETRY: DspTelemetry = {
  bpm: 0,
  rmssd: 0,
  vagalToneScore: 0,
  sqi: 0,
  signalQuality: "CALIBRATING",
  bvpWaveform: [],
  bvpTimestamps: [],
  peakIndices: [],
  ibiList: [],
  spectrum: [],
  bufferFillRatio: 0,
  sampleRateHz: 30,
};

const INITIAL_OCULAR: OcularMetrics = {
  blinkRate: 0,
  perclos: 0,
  gazeVariance: 0,
  avgBlinkDurationMs: 0,
  earLeft: 1,
  earRight: 1,
  isBlinking: false,
  headPitchDeg: 0,
  headYawDeg: 0,
  chromaMaskCoverage: 0,
  ambientLuma: 128,
  roiLuma: 0,
  isLowLight: false,
  postureScore: 100,
  forwardSlumpPct: 0,
  verticalDropPct: 0,
  isSlumping: false,
  postureCalibrated: false,
  faceDetected: false,
};

const BASE_FOCUS_INTERVAL_SEC = 25 * 60;
const FLOW_EXTENSION_SEC = 5 * 60;

export function NeuroDashboard() {
  const [mode, setMode] = useState<InputMode>("demo");
  const modeRef = useRef<InputMode>("demo");
  const [demoPreset, setDemoPreset] = useState<DemoPresetId>("calm");
  const [telemetry, setTelemetry] = useState<DspTelemetry>(INITIAL_TELEMETRY);
  const [ocular, setOcular] = useState<OcularMetrics>(INITIAL_OCULAR);
  const [prediction, setPrediction] = useState<CognitivePrediction | null>(null);
  const [personalBaseline, setPersonalBaseline] =
    useState<PersonalBaseline | null>(null);
  const [calibrationStatus, setCalibrationStatus] = useState<
    "idle" | "calibrating" | "complete" | "insufficient"
  >("idle");
  const [calibrationProgress, setCalibrationProgress] = useState({
    elapsedMs: 0,
    validSamples: 0,
  });
  const [calibrationGateReason, setCalibrationGateReason] = useState(
    "Waiting for a stable face and pulse signal."
  );
  const [webcamStatus, setWebcamStatus] = useState<
    "idle" | "loading" | "active" | "error"
  >("idle");
  const [cameraFrameRate, setCameraFrameRate] = useState(0);
  const [webcamError, setWebcamError] = useState<string | null>(null);
  const [pacerOpen, setPacerOpen] = useState(false);
  const [pacerMode, setPacerMode] = useState<"sigh" | "eyes">("sigh");
  const [methodologyOpen, setMethodologyOpen] = useState(false);
  const [studyTimerRunning, setStudyTimerRunning] = useState(false);
  const [focusBlockComplete, setFocusBlockComplete] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState<
    "insights" | "benchmark" | null
  >(null);
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const [tfReady, setTfReady] = useState(false);
  const [screenFillLight, setScreenFillLight] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [localTutorClearRequest, setLocalTutorClearRequest] = useState(0);

  // Study Companion state: alerts, chimes, background timer, and local session analytics
  const [studySeconds, setStudySeconds] = useState(0);
  const [focusElapsedSec, setFocusElapsedSec] = useState(0);
  const [focusTargetSec, setFocusTargetSec] = useState(
    BASE_FOCUS_INTERVAL_SEC
  );
  const [focusExtensions, setFocusExtensions] = useState(0);
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [alertThresholdMs, setAlertThresholdMs] = useState(120_000);
  const [chimeMuted, setChimeMuted] = useState(false);
  const [chimeVolume, setChimeVolume] = useState(0.45);
  const [notifPermission, setNotifPermission] = useState<
    "default" | "granted" | "denied" | "unsupported"
  >("default");
  const [sustainedOverloadSec, setSustainedOverloadSec] = useState(0);
  const [suppressedByFlow, setSuppressedByFlow] = useState(false);
  const [activeAlertToast, setActiveAlertToast] = useState<AlertEvent | null>(
    null
  );
  const [snapshots, setSnapshots] = useState<SessionSnapshot[]>([]);
  const [breathingResets, setBreathingResets] = useState<
    BreathingResetRecord[]
  >([]);
  const [sessionDataGeneration, setSessionDataGeneration] = useState(0);
  const [breathingActiveAny, setBreathingActiveAny] = useState(false);
  const getLatestPrediction = useEffectEvent(() => prediction);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const classifierRef = useRef<NeuroCognitiveClassifier | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const roiExtractorRef = useRef<SkinRoiExtractor | null>(null);
  const lowLightEnhancerRef = useRef<LowLightEnhancer | null>(null);
  const ocularTrackerRef = useRef<OcularTracker>(new OcularTracker());
  const synthGenRef = useRef<SyntheticPhysioGenerator>(
    new SyntheticPhysioGenerator()
  );
  const alertTrackerRef = useRef<AlertTracker>(new AlertTracker());
  const demoFrameRunnerRef = useRef<((nowMs: number) => void) | null>(null);
  const webcamFrameRunnerRef = useRef<
    ((nowMs: number, fromHeartbeat?: boolean) => void) | null
  >(null);
  const focusElapsedRef = useRef(0);
  const focusTargetRef = useRef(BASE_FOCUS_INTERVAL_SEC);
  const studyTimerRunningRef = useRef(false);

  const ocularLatestRef = useRef<OcularMetrics>(INITIAL_OCULAR);
  const telemetryLatestRef = useRef<DspTelemetry>(INITIAL_TELEMETRY);
  const personalBaselineRef = useRef<PersonalBaseline | null>(null);
  const calibrationSamplesRef = useRef<PersonalBaselineSample[]>([]);
  const calibrationStartedAtRef = useRef<number | null>(null);
  const lastCalibrationSampleAtRef = useRef(0);
  const lastCameraFrameAtRef = useRef(0);
  const cameraFrameRateRef = useRef(0);
  const screenFillLightRef = useRef(false);
  const beginPersonalCalibration = useCallback(() => {
    workerRef.current?.postMessage({ type: "reset" });
    ocularTrackerRef.current.reset();
    telemetryLatestRef.current = INITIAL_TELEMETRY;
    ocularLatestRef.current = INITIAL_OCULAR;
    personalBaselineRef.current = null;
    calibrationSamplesRef.current = [];
    calibrationStartedAtRef.current = performance.now();
    lastCalibrationSampleAtRef.current = performance.now();
    setPersonalBaseline(null);
    setTelemetry(INITIAL_TELEMETRY);
    setOcular(INITIAL_OCULAR);
    setCalibrationProgress({ elapsedMs: 0, validSamples: 0 });
    setCalibrationGateReason("Waiting for a stable face and pulse signal.");
    setCalibrationStatus("calibrating");
    setPrediction(null);
  }, []);
  const companionConfigRef = useRef({
    alertsEnabled,
    alertThresholdMs,
    chimeMuted,
    chimeVolume,
    breathingActiveAny,
  });

  useEffect(() => {
    companionConfigRef.current = {
      alertsEnabled,
      alertThresholdMs,
      chimeMuted,
      chimeVolume,
      breathingActiveAny,
    };
  }, [
    alertsEnabled,
    alertThresholdMs,
    chimeMuted,
    chimeVolume,
    breathingActiveAny,
  ]);

  useEffect(() => {
    ocularLatestRef.current = ocular;
  }, [ocular]);

  useEffect(() => {
    telemetryLatestRef.current = telemetry;
  }, [telemetry]);

  useEffect(() => {
    cameraFrameRateRef.current = cameraFrameRate;
  }, [cameraFrameRate]);

  useEffect(() => {
    screenFillLightRef.current = screenFillLight;
  }, [screenFillLight]);

  useEffect(() => {
    personalBaselineRef.current = null;
    calibrationSamplesRef.current = [];
    calibrationStartedAtRef.current = null;
  }, [mode]);

  useEffect(() => {
    if (calibrationStatus !== "calibrating") return;
    let finalized = false;
    const timer = window.setInterval(() => {
      if (finalized) return;
      const now = performance.now();
      const startedAt = calibrationStartedAtRef.current;
      if (startedAt === null) return;

      const elapsedMs = Math.min(
        now - startedAt,
        PERSONAL_CALIBRATION_MAX_DURATION_MS
      );
      if (now - lastCalibrationSampleAtRef.current >= 1000) {
        lastCalibrationSampleAtRef.current = now;
        const tel = telemetryLatestRef.current;
        const oc = ocularLatestRef.current;
        const gate = assessSignalGate(tel, oc);
        const guidance = getCalibrationGuidance(
          gate,
          oc,
          cameraFrameRateRef.current,
          screenFillLightRef.current,
          lastCameraFrameAtRef.current > 0
            ? now - lastCameraFrameAtRef.current
            : Number.POSITIVE_INFINITY
        );
        const sample = {
          bpm: tel.bpm,
          rmssd: tel.rmssd,
          blinkRate: oc.blinkRate,
        };
        if (
          gate.signalUsable &&
          guidance.canCollectSample &&
          isValidPersonalBaselineSample(sample)
        ) {
          calibrationSamplesRef.current.push(sample);
          setCalibrationGateReason(
            `${guidance.message} Collected ${calibrationSamplesRef.current.length} of ${PERSONAL_CALIBRATION_MIN_SAMPLES} samples.`
          );
        } else {
          setCalibrationGateReason(guidance.message);
        }
      }

      const samples = calibrationSamplesRef.current;
      const phase = getPersonalCalibrationPhase(samples.length, elapsedMs);
      setCalibrationProgress({
        elapsedMs,
        validSamples: samples.length,
      });

      if (phase !== "collecting") {
        finalized = true;
        const baseline = derivePersonalBaseline(samples);
        if (baseline) {
          personalBaselineRef.current = baseline;
          setPersonalBaseline(baseline);
          setCalibrationStatus("complete");
          playAmbientChime(
            companionConfigRef.current.chimeVolume,
            companionConfigRef.current.chimeMuted
          );
        } else {
          setCalibrationStatus("insufficient");
        }
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [calibrationStatus]);

  // Initialize TensorFlow.js Cognitive Classifier & rPPG DSP Web Worker once
  useEffect(() => {
    let active = true;

    queueMicrotask(() => {
      if (!active) return;
      setNotifPermission(
        typeof Notification === "undefined"
          ? "unsupported"
          : Notification.permission
      );
    });

    const classifier = new NeuroCognitiveClassifier();
    classifierRef.current = classifier;
    classifier
      .init()
      .then(() => {
        if (active) setTfReady(true);
      })
      .catch((err) => {
        console.error("TF.js init error:", err);
      });

    const worker = new Worker(
      new URL("../workers/rppg.worker.ts", import.meta.url),
      { type: "module" }
    );
    workerRef.current = worker;

    let lastSecTickMs = performance.now();
    let lastSnapshotLogMs = performance.now();

    worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
      if (!active) return;

      if (event.data?.type === "heartbeat") {
        const hbNow = performance.now();
        demoFrameRunnerRef.current?.(hbNow);
        webcamFrameRunnerRef.current?.(hbNow, true);

        // Keep frame freshness current even when the camera or browser stops delivering frames.
        if (hbNow - lastSecTickMs >= 1000) {
          lastSecTickMs = hbNow;
          if (modeRef.current === "webcam") {
            const cameraFrameAgeMs =
              lastCameraFrameAtRef.current > 0
                ? hbNow - lastCameraFrameAtRef.current
                : Number.POSITIVE_INFINITY;
            const currentOcular = {
              ...ocularLatestRef.current,
              cameraFrameAgeMs,
            };
            ocularLatestRef.current = currentOcular;
            setOcular(currentOcular);
          }

          if (studyTimerRunningRef.current) {
            setStudySeconds((s) => s + 1);
            const nextFocusElapsed = focusElapsedRef.current + 1;
            focusElapsedRef.current = nextFocusElapsed;
            setFocusElapsedSec(nextFocusElapsed);
            if (nextFocusElapsed >= focusTargetRef.current) {
              const currentPrediction = getLatestPrediction();
              const currentTelemetry = telemetryLatestRef.current;
              const currentOcular = ocularLatestRef.current;
              const focusSignalUsable =
                modeRef.current === "webcam" &&
                assessSignalGate(currentTelemetry, currentOcular).passed;
              const flowState =
                focusSignalUsable &&
                currentPrediction?.state === "focused" &&
                currentPrediction.cognitiveStrainIndex < 30;
              if (flowState) {
                const nextTarget = focusTargetRef.current + FLOW_EXTENSION_SEC;
                focusTargetRef.current = nextTarget;
                setFocusTargetSec(nextTarget);
                setFocusExtensions((count) => count + 1);
              } else {
                studyTimerRunningRef.current = false;
                setStudyTimerRunning(false);
                setFocusBlockComplete(true);
              }
            }
          }

          const cfg = companionConfigRef.current;
          const liveTelemetry = telemetryLatestRef.current;
          const liveOcular = ocularLatestRef.current;
          const baseline = personalBaselineRef.current;
          const hasPairedBreakSignals =
            modeRef.current === "webcam" &&
            baseline !== null &&
            assessSignalGate(liveTelemetry, liveOcular).passed &&
            liveTelemetry.rmssd > 0 &&
            liveTelemetry.rmssd <= baseline.rmssd * 0.75 &&
            (liveOcular.perclos >= 15 ||
              (liveOcular.blinkRate > 0 &&
                liveOcular.blinkRate <= baseline.blinkRate * 0.7));
          const evalRes = alertTrackerRef.current.evaluate(
            hasPairedBreakSignals ? getLatestPrediction() : null,
            hbNow,
            Math.max(120_000, cfg.alertThresholdMs),
            180_000,
            cfg.alertsEnabled
          );
          setSustainedOverloadSec(evalRes.sustainedSec);
          setSuppressedByFlow(evalRes.suppressedByFlow);

          if (evalRes.triggered) {
            setActiveAlertToast(evalRes.triggered);
            playAmbientChime(cfg.chimeVolume, cfg.chimeMuted);
            sendDesktopNotification(
              evalRes.triggered.title,
              evalRes.triggered.message
            );
          }

          // Keep downsampled research summaries in memory only.
          if (hbNow - lastSnapshotLogMs >= 60_000) {
            const tel = telemetryLatestRef.current;
            const oc = ocularLatestRef.current;
            const pred = getLatestPrediction();
            if (
              tel.bpm > 0 &&
              oc.faceDetected &&
              pred &&
              assessSignalGate(tel, oc).passed
            ) {
              lastSnapshotLogMs = hbNow;
              setSnapshots((current) =>
                appendSessionSnapshot(current, {
                  timestamp: Date.now(),
                  bpm: tel.bpm,
                  rmssd: tel.rmssd,
                  vagalToneScore: tel.vagalToneScore,
                  cognitiveState: pred.state,
                  postureScore: oc.postureScore,
                  breathingResetActive: cfg.breathingActiveAny,
                })
              );
            }
          }
        }
        return;
      }

      if (event.data?.type !== "telemetry" || !event.data.telemetry) return;
      const nextTel = event.data.telemetry;
      setTelemetry(nextTel);
      telemetryLatestRef.current = nextTel;
      if (nextTel.stabilizing) return;

      const oc = ocularLatestRef.current;
      const currentMode = modeRef.current;
      if (
        classifierRef.current &&
        (currentMode === "demo" || personalBaselineRef.current !== null) &&
        nextTel.bpm > 0 &&
        assessSignalGate(nextTel, oc).passed
      ) {
        try {
          const rawPred = classifierRef.current.predict({
            bpm: nextTel.bpm,
            rmssd: nextTel.rmssd,
            sqi: nextTel.sqi,
            blinkRate: oc.blinkRate,
            perclos: oc.perclos,
            gazeVariance: oc.gazeVariance,
          }, currentMode === "webcam" ? personalBaselineRef.current ?? undefined : undefined);
          const adjusted = applyPostureFatigueAdjustment(
            rawPred,
            oc.postureScore,
            oc.isSlumping
          );
          setPrediction(adjusted);
        } catch {
          // Classifier still warming up
        }
      } else {
        setPrediction(null);
      }
    };

    worker.postMessage({ type: "start-heartbeat", intervalMs: 33 });

    return () => {
      active = false;
      worker.postMessage({ type: "stop-heartbeat" });
      worker.terminate();
      workerRef.current = null;
      classifier.dispose();
      classifierRef.current = null;
      stopWebcamStream(streamRef.current);
      streamRef.current = null;
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
    };
  }, []);

  // Synthetic Demo Mode loop driven by unthrottled Web Worker 30 Hz heartbeat
  useEffect(() => {
    if (mode !== "demo") {
      demoFrameRunnerRef.current = null;
      return;
    }

    stopWebcamStream(streamRef.current);
    streamRef.current = null;

    const worker = workerRef.current;
    const gen = synthGenRef.current;
    gen.reset();
    gen.setPreset(demoPreset);
    worker?.postMessage({ type: "reset" });

    // Pre-seed 6.5s of synthetic samples so judges see locked telemetry within ~2s
    const now = performance.now();
    const seedFrames = 195;
    for (let i = seedFrames; i >= 1; i--) {
      const ts = now - i * (1000 / 30);
      const { rgb, ocular: oc } = gen.nextFrame(ts);
      ocularLatestRef.current = oc;
      worker?.postMessage({ type: "sample", sample: rgb });
    }
    let lastDrawTime = 0;
    demoFrameRunnerRef.current = (t: number) => {
      const { rgb, ocular: nextOc } = gen.nextFrame(t);
      setOcular(nextOc);
      ocularLatestRef.current = nextOc;
      worker?.postMessage({ type: "sample", sample: rgb });

      if (!document.hidden && t - lastDrawTime >= 32) {
        lastDrawTime = t;
        drawSyntheticViewport(
          overlayCanvasRef.current,
          nextOc,
          telemetryLatestRef.current,
          t
        );
      }
    };

    return () => {
      demoFrameRunnerRef.current = null;
    };
  }, [mode, demoPreset, beginPersonalCalibration]);

  // Live Webcam + MediaPipe FaceLandmarker loop (requestVideoFrameCallback + Worker Heartbeat background fallback)
  useEffect(() => {
    if (mode !== "webcam") {
      webcamFrameRunnerRef.current = null;
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let rvfcId = 0;
    let lastProcessedMs = 0;
    let lastFrameRateUpdateMs = 0;
    let lastVideoCurrentTime = -1;
    const cameraFrameTimestamps: number[] = [];
    let measuredCameraFrameRateHz = 0;
    let activeTrack: MediaStreamTrack | null = null;
    let trackEndedHandler: (() => void) | null = null;
    const activeVideoEl = videoRef.current as
      | (HTMLVideoElement & {
          cancelVideoFrameCallback?: (id: number) => void;
        })
      | null;

    const processWebcamFrame = (now: number, fromHeartbeat = false) => {
      if (cancelled) return;
      // Only let worker heartbeat drive frames when tab is hidden or rvfc/rAF stalled (>50ms)
      if (fromHeartbeat && !document.hidden && now - lastProcessedMs < 50) {
        return;
      }
      if (now - lastProcessedMs < 50) return;
      lastProcessedMs = now;

      const video = videoRef.current;
      const landmarker = landmarkerRef.current;
      const overlay = overlayCanvasRef.current;
      if (!video || !landmarker || video.readyState < 2) return;
      if (video.currentTime <= lastVideoCurrentTime) return;
      lastVideoCurrentTime = video.currentTime;
      lastCameraFrameAtRef.current = now;
      cameraFrameTimestamps.push(now);
      const cutoff = now - 3000;
      while (
        cameraFrameTimestamps.length > 1 &&
        cameraFrameTimestamps[0] < cutoff
      ) {
        cameraFrameTimestamps.shift();
      }
      if (cameraFrameTimestamps.length > 1) {
        const first = cameraFrameTimestamps[0];
        const last = cameraFrameTimestamps[cameraFrameTimestamps.length - 1];
        const elapsedSec = (last - first) / 1000;
        if (elapsedSec > 0) {
          measuredCameraFrameRateHz =
            (cameraFrameTimestamps.length - 1) / elapsedSec;
        }
      }
      if (now - lastFrameRateUpdateMs >= 1000) {
        lastFrameRateUpdateMs = now;
        setCameraFrameRate(Number(measuredCameraFrameRateHz.toFixed(1)));
      }

      const detection = lowLightEnhancerRef.current
        ? lowLightEnhancerRef.current.prepareDetectionInput(video)
        : { source: video, ambientLuma: 128, isLowLight: false };

      const result = landmarker.detectForVideo(detection.source, now);
      const nextOcular = ocularTrackerRef.current.update(result, now);
      nextOcular.ambientLuma = detection.ambientLuma;
      nextOcular.isLowLight = detection.isLowLight;
      nextOcular.cameraFrameAgeMs = 0;
      nextOcular.cameraFrameRateHz = measuredCameraFrameRateHz;
      const landmarks = result.faceLandmarks?.[0] ?? null;
      let samplePosted = false;

      let roiWeights = undefined;
      if (landmarks && roiExtractorRef.current) {
        const extracted = roiExtractorRef.current.extractMeanRgb(
          video,
          landmarks,
          now,
          nextOcular.headYawDeg
        );
        roiWeights = extracted.roiWeights;
        nextOcular.chromaMaskCoverage = extracted.chromaMaskCoverage;
        nextOcular.roiLuma = extracted.roiLuma;

        if (extracted.sample) {
          extracted.sample.motionArtifact = nextOcular.motionArtifact;
          workerRef.current?.postMessage({
            type: "sample",
            sample: extracted.sample,
          });
          samplePosted = true;
        }
      }

      if (nextOcular.motionArtifact && !samplePosted) {
        workerRef.current?.postMessage({
          type: "sample",
          sample: {
            timestamp: now,
            r: 0,
            g: 0,
            b: 0,
            motionArtifact: true,
          },
        });
      }

      setOcular(nextOcular);
      ocularLatestRef.current = nextOcular;

      if (overlay && !document.hidden) {
        const targetW = video.videoWidth || 640;
        const targetH = video.videoHeight || 480;
        if (overlay.width !== targetW || overlay.height !== targetH) {
          overlay.width = targetW;
          overlay.height = targetH;
        }
        const ctx = overlay.getContext("2d");
        if (ctx) {
          drawArOverlay(
            ctx,
            overlay.width,
            overlay.height,
            landmarks,
            nextOcular,
            telemetryLatestRef.current.signalQuality,
            true,
            roiWeights
          );
        }
      }
    };

    const startLive = async () => {
      ocularTrackerRef.current.reset();
      workerRef.current?.postMessage({ type: "reset" });
      setCameraFrameRate(0);
      lastCameraFrameAtRef.current = 0;

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Webcam API is unavailable in this browser context.");
        }

        if (!landmarkerRef.current) {
          landmarkerRef.current = await createLocalFaceLandmarker();
        }
        if (!roiExtractorRef.current) {
          roiExtractorRef.current = new SkinRoiExtractor(640, 480);
        }
        if (!lowLightEnhancerRef.current) {
          lowLightEnhancerRef.current = new LowLightEnhancer(320, 240);
        }

        if (cancelled || !videoRef.current) return;
        const stream = await startWebcamStream(videoRef.current);
        if (cancelled) {
          stopWebcamStream(stream);
          return;
        }
        streamRef.current = stream;
        activeTrack = stream.getVideoTracks()[0] ?? null;
        if (!activeTrack) {
          stopWebcamStream(stream);
          streamRef.current = null;
          throw new Error("The selected camera did not provide a video track.");
        }
        trackEndedHandler = () => {
          setWebcamError("The camera stream stopped. Reconnect it and restart calibration.");
          setWebcamStatus("error");
          setCalibrationStatus("insufficient");
          setCalibrationGateReason("The camera stopped delivering video frames.");
          stopWebcamStream(streamRef.current);
          streamRef.current = null;
        };
        activeTrack.addEventListener("ended", trackEndedHandler);
        setWebcamStatus("active");
        beginPersonalCalibration();

        webcamFrameRunnerRef.current = processWebcamFrame;

        const video = videoRef.current as HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: (now: number) => void) => number;
          cancelVideoFrameCallback?: (id: number) => void;
        };

        if (typeof video.requestVideoFrameCallback === "function") {
          const onVideoFrame = (now: number) => {
            if (cancelled) return;
            processWebcamFrame(now, false);
            rvfcId = video.requestVideoFrameCallback!(onVideoFrame);
          };
          rvfcId = video.requestVideoFrameCallback(onVideoFrame);
        } else {
          const onRaf = (now: number) => {
            if (cancelled) return;
            processWebcamFrame(now, false);
            rafId = requestAnimationFrame(onRaf);
          };
          rafId = requestAnimationFrame(onRaf);
        }
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Unable to initialize webcam or MediaPipe FaceLandmarker.";
        setWebcamError(msg);
        setWebcamStatus("error");
      }
    };

    startLive();

    return () => {
      cancelled = true;
      webcamFrameRunnerRef.current = null;
      if (activeTrack && trackEndedHandler) {
        activeTrack.removeEventListener("ended", trackEndedHandler);
      }
      cancelAnimationFrame(rafId);
      if (
        activeVideoEl &&
        rvfcId &&
        typeof activeVideoEl.cancelVideoFrameCallback === "function"
      ) {
        activeVideoEl.cancelVideoFrameCallback(rvfcId);
      }
      const currentStream = streamRef.current;
      stopWebcamStream(currentStream);
      if (activeVideoEl?.srcObject === currentStream) {
        activeVideoEl.srcObject = null;
      }
      streamRef.current = null;
    };
  }, [mode, beginPersonalCalibration]);

  const handleBreathingActiveChange = useCallback(
    (
      active: boolean,
      progress01: number,
      resetMode: "sigh" | "eyes" = "sigh"
    ) => {
      setBreathingActiveAny(active && resetMode === "sigh");
      if (mode === "demo") {
        synthGenRef.current.setResonanceBoost(
          active && resetMode === "sigh" ? progress01 : 0
        );
      }
    },
    [mode]
  );

  const handleBreathingComplete = useCallback((record: BreathingResetRecord) => {
    setBreathingResets((current) => appendBreathingReset(current, record));
  }, []);

  const handleRequestNotifications = async () => {
    if (typeof Notification === "undefined") {
      setNotifPermission("unsupported");
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
  };

  const toggleScreenFillLight = () => {
    setScreenFillLight((current) => !current);
    if (mode === "webcam" && webcamStatus === "active") {
      beginPersonalCalibration();
    }
  };

  const handleCaptureSnapshotNow = () => {
    const tel = telemetryLatestRef.current;
    const oc = ocularLatestRef.current;
    const pred = prediction;
    if (tel.bpm <= 0 || !pred || !assessSignalGate(tel, oc).passed) return;
    setSnapshots((current) =>
      appendSessionSnapshot(current, {
        timestamp: Date.now(),
        bpm: tel.bpm,
        rmssd: tel.rmssd,
        vagalToneScore: tel.vagalToneScore,
        cognitiveState: pred.state,
        postureScore: oc.postureScore,
        breathingResetActive: breathingActiveAny,
      })
    );
  };

  const handleClearSessionHistory = () => {
    setSnapshots([]);
    setBreathingResets([]);
    setSessionDataGeneration((generation) => generation + 1);
  };

  const switchMode = useCallback((nextMode: InputMode) => {
    modeRef.current = nextMode;
    workerRef.current?.postMessage({ type: "reset" });
    telemetryLatestRef.current = INITIAL_TELEMETRY;
    ocularLatestRef.current = INITIAL_OCULAR;
    personalBaselineRef.current = null;
    calibrationSamplesRef.current = [];
    calibrationStartedAtRef.current = null;
    setPersonalBaseline(null);
    setCalibrationProgress({ elapsedMs: 0, validSamples: 0 });
    setCalibrationGateReason("Waiting for a stable face and pulse signal.");
    setCalibrationStatus("idle");
    setTelemetry(INITIAL_TELEMETRY);
    setOcular(INITIAL_OCULAR);
    setPrediction(null);
    setWebcamError(null);
    setCameraFrameRate(0);
    lastCameraFrameAtRef.current = 0;
    setWebcamStatus(nextMode === "webcam" ? "loading" : "idle");
    setMode(nextMode);
  }, []);

  const handleStartStudyTimer = () => {
    if (focusBlockComplete) {
      focusElapsedRef.current = 0;
      focusTargetRef.current = BASE_FOCUS_INTERVAL_SEC;
      setFocusElapsedSec(0);
      setFocusTargetSec(BASE_FOCUS_INTERVAL_SEC);
      setStudySeconds(0);
      setFocusExtensions(0);
      setFocusBlockComplete(false);
    }
    studyTimerRunningRef.current = true;
    setStudyTimerRunning(true);
  };

  const handlePauseStudyTimer = () => {
    studyTimerRunningRef.current = false;
    setStudyTimerRunning(false);
  };

  const handleResetStudyTimer = () => {
    studyTimerRunningRef.current = false;
    focusElapsedRef.current = 0;
    focusTargetRef.current = BASE_FOCUS_INTERVAL_SEC;
    setStudyTimerRunning(false);
    setFocusBlockComplete(false);
    setFocusElapsedSec(0);
    setFocusTargetSec(BASE_FOCUS_INTERVAL_SEC);
    setStudySeconds(0);
    setFocusExtensions(0);
  };

  const handleClearAllData = () => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        "Clear in-memory health readings, baseline, study history, validation entries, task queue, shared-screen text, and saved tutor flashcards, and stop the webcam and screen share? Downloaded exports and the optional cached model are managed separately."
      )
    ) {
      return;
    }

    switchMode("demo");
    setLocalTutorClearRequest((request) => request + 1);
    workerRef.current?.postMessage({ type: "reset" });
    ocularTrackerRef.current.reset();
    synthGenRef.current.reset();
    synthGenRef.current.setPreset("calm");
    personalBaselineRef.current = null;
    calibrationSamplesRef.current = [];
    calibrationStartedAtRef.current = null;
    lastCameraFrameAtRef.current = 0;
    telemetryLatestRef.current = INITIAL_TELEMETRY;
    ocularLatestRef.current = INITIAL_OCULAR;
    focusElapsedRef.current = 0;
    focusTargetRef.current = BASE_FOCUS_INTERVAL_SEC;
    studyTimerRunningRef.current = false;
    alertTrackerRef.current.reset();
    setTelemetry(INITIAL_TELEMETRY);
    setOcular(INITIAL_OCULAR);
    setPrediction(null);
    setPersonalBaseline(null);
    setCalibrationStatus("idle");
    setCalibrationProgress({ elapsedMs: 0, validSamples: 0 });
    setCalibrationGateReason("Waiting for a stable face and pulse signal.");
    setSnapshots([]);
    setBreathingResets([]);
    setStudySeconds(0);
    setFocusElapsedSec(0);
    setFocusTargetSec(BASE_FOCUS_INTERVAL_SEC);
    setFocusExtensions(0);
    setFocusBlockComplete(false);
    setStudyTimerRunning(false);
    setSustainedOverloadSec(0);
    setSuppressedByFlow(false);
    setActiveAlertToast(null);
    handleBreathingActiveChange(false, 0);
    setPacerOpen(false);
    setPacerMode("sigh");
    setActiveDrawer(null);
    setMethodologyOpen(false);
    setModelNotice(null);
    setDemoPreset("calm");
  };

  const handleResetWindow = () => {
    setTelemetry(INITIAL_TELEMETRY);
    setPrediction(null);
    if (mode === "webcam") beginPersonalCalibration();
    ocularTrackerRef.current.reset();
    workerRef.current?.postMessage({ type: "reset" });
    if (mode === "demo") {
      synthGenRef.current.reset();
      synthGenRef.current.setPreset(demoPreset);
    }
  };

  const handleLoadCustomModel = async () => {
    if (!classifierRef.current) return;
    try {
      setModelNotice("Loading /models/model.json...");
      await classifierRef.current.loadCustomModel("/models/model.json");
      setModelNotice("Custom TensorFlow.js weights loaded from /models/model.json");
    } catch {
      setModelNotice(
        "No local model.json found — using fixed illustrative weights. The classifier has not been trained on UBFC-Phys, DROZY, or student data."
      );
    }
  };

  const measuredSignalGate = assessSignalGate(telemetry, ocular);
  const signalGate =
    mode === "webcam"
      ? measuredSignalGate
      : {
          ...measuredSignalGate,
          passed: false,
          reason: "Synthetic demo is not a physiological measurement",
        };
  const qualityBadge =
    telemetry.stabilizing || ocular.motionArtifact
      ? {
          text: "STABILIZING · HEAD MOTION",
          cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
        }
      : ocular.cameraFrameAgeMs !== undefined &&
        ocular.cameraFrameAgeMs > 1500
      ? {
          text: "CAMERA FRAME STALLED · READINGS PAUSED",
          cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
        }
      : ocular.cameraFrameRateHz !== undefined &&
        ocular.cameraFrameRateHz > 0 &&
        ocular.cameraFrameRateHz < 12
      ? {
          text: "LOW CAMERA RATE · READINGS PAUSED",
          cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
        }
      : mode === "webcam" &&
        signalGate.signalUsable &&
        !signalGate.passed
      ? {
          text: "SIGNAL USABLE · LOW QUALITY · MODEL PAUSED",
          cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
        }
      : telemetry.signalQuality === "LOCKED"
      ? {
          text: "SIGNAL LOCKED",
          cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
        }
      : telemetry.signalQuality === "CALIBRATING"
        ? {
            text: `CALIBRATING (${Math.round(telemetry.bufferFillRatio * 100)}%)`,
            cls: "border-sky-500/40 bg-sky-500/15 text-sky-300",
          }
        : {
            text: "SIGNAL NOT USABLE · SEE QUALITY HUD",
            cls: "border-amber-500/40 bg-amber-500/15 text-amber-300",
          };

  const stateColor =
    prediction?.state === "focused"
      ? "text-emerald-400 border-emerald-500/35 bg-emerald-500/10"
      : prediction?.state === "stress"
        ? "text-rose-400 border-rose-500/35 bg-rose-500/10"
        : "text-amber-400 border-amber-500/35 bg-amber-500/10";
  const calibrationSamplePercent =
    (calibrationProgress.validSamples / PERSONAL_CALIBRATION_MIN_SAMPLES) *
    100;
  const calibrationTimePercent =
    (calibrationProgress.elapsedMs / PERSONAL_CALIBRATION_DURATION_MS) * 100;
  const calibrationPercent = Math.min(
    100,
    Math.round(Math.min(calibrationSamplePercent, calibrationTimePercent))
  );
  const focusRemaining = Math.max(0, focusTargetSec - focusElapsedSec);
  const focusProgress = Math.min(
    100,
    Math.round((focusElapsedSec / Math.max(1, focusTargetSec)) * 100)
  );
  const focusFlowActive =
    mode === "webcam" &&
    signalGate.passed &&
    prediction?.state === "focused" &&
    prediction.cognitiveStrainIndex < 30;
  const liveMeasurementReady =
    mode === "webcam" &&
    signalGate.signalUsable &&
    telemetry.bpm > 0 &&
    telemetry.rmssd > 0;
  const tutorStressHigh =
    liveMeasurementReady &&
    signalGate.passed &&
    prediction !== null &&
    prediction.cognitiveStrainIndex >= 60 &&
    (prediction.state === "stress" || prediction.state === "fatigue");
  const inferenceReady = mode === "webcam" && signalGate.passed;
  const cameraFramingReady =
    mode === "webcam" &&
    webcamStatus === "active" &&
    ocular.faceDetected &&
    (ocular.faceWidthRatio === undefined ||
      (ocular.faceWidthRatio >= 0.2 && ocular.faceWidthRatio <= 0.68)) &&
    Math.abs(ocular.headYawDeg) <= 25;
  const hrvTrendLabel =
    !liveMeasurementReady
      ? "Paused"
      : !inferenceReady
        ? "Low signal quality · inference paused"
      : personalBaseline
        ? telemetry.rmssd < personalBaseline.rmssd * 0.7
          ? "Higher strain proxy"
          : telemetry.rmssd < personalBaseline.rmssd * 0.9
            ? "Moderate change"
            : "Near personal baseline"
        : telemetry.rmssd < 25
          ? "Higher strain proxy"
          : telemetry.rmssd < 50
            ? "Moderate"
            : "Recovery-compatible";

  return (
    <div
      className="np-app flex min-h-screen flex-col"
      data-theme={darkMode ? "dark" : "light"}
    >
      {/* Optional Soft Screen Fill Light Halo for dark/dim study environments */}
      {screenFillLight && (
        <div
          aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-40 border-[clamp(28px,6vw,84px)] border-[#fff7eb]/90 shadow-[inset_0_0_95px_rgba(255,247,235,0.42)] transition-opacity"
        />
      )}

      {/* 1. Top Privacy & Safety Banner */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#fffdf8]/95 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-center gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-center text-[11px] font-medium text-emerald-900">
          <Lock className="h-3.5 w-3.5 text-emerald-400 flex-shrink-0" />
          <span>
            Camera, face, and pulse processing stays on-device; no video or
            biometrics are uploaded or saved between page visits. Educational
            wellness prototype — not a medical device.
          </span>
        </div>

        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.18)]">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-100">
                  NeuroPulse
                </h1>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                  LOCAL STUDY COMPANION
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Make room for focus, recovery, and a kinder study rhythm.
              </p>
            </div>
          </div>

          <nav aria-label="Study workspace" className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveDrawer("insights")}
              className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-2 text-[11px] font-medium text-slate-300 transition-colors hover:border-sky-500/40 hover:text-sky-200"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Insights
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveDrawer((active) =>
                  active === "benchmark" ? null : "benchmark"
                )
              }
              aria-pressed={activeDrawer === "benchmark"}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-medium transition-colors ${
                activeDrawer === "benchmark"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                  : "border-slate-800 bg-[#0B0F17] text-slate-300 hover:border-emerald-500/40 hover:text-emerald-200"
              }`}
            >
              <HeartPulse className="h-3.5 w-3.5" />
              Research mode
            </button>
            <button
              type="button"
              onClick={() => setMethodologyOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-2 text-[11px] font-medium text-slate-300 transition-colors hover:border-violet-500/40 hover:text-violet-200"
            >
              <Lock className="h-3.5 w-3.5" />
              Science &amp; AI
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((enabled) => !enabled)}
              aria-pressed={darkMode}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-2 text-[11px] font-medium text-slate-300 transition-colors hover:border-sky-500/40"
            >
              {darkMode ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
              {darkMode ? "Light mode" : "Dark mode"}
            </button>
            <button
              type="button"
              onClick={handleClearAllData}
              className="flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-2 text-[11px] font-medium text-rose-800 transition-colors hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear session data
            </button>
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switcher: Demo vs Live Webcam */}
            <div className="flex rounded-lg border border-slate-800 bg-[#060911] p-0.5 text-xs">
              <button
                onClick={() => switchMode("demo")}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
                  mode === "demo"
                    ? "bg-sky-500/20 text-sky-300 border border-sky-500/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Demo Mode
              </button>
              <button
                onClick={() => switchMode("webcam")}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
                  mode === "webcam"
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Camera className="h-3.5 w-3.5" />
                Live Webcam
              </button>
            </div>

            <button
              onClick={toggleScreenFillLight}
              title="Manually change display fill; live calibration restarts because this changes the camera scene"
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                screenFillLight
                  ? "border-amber-300/70 bg-amber-100 text-slate-950 shadow-[0_0_20px_rgba(253,230,138,0.35)]"
                  : "border-slate-700 bg-slate-800/70 text-slate-200 hover:bg-slate-800"
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              {screenFillLight ? "Fill Light On" : "Screen Fill Light"}
            </button>

            <FloatingPipHud
              telemetry={telemetry}
              prediction={prediction}
              studySeconds={studySeconds}
              postureScore={ocular.postureScore}
              signalGatePassed={signalGate.passed}
              onBreathingActiveChange={handleBreathingActiveChange}
              onBreathingComplete={handleBreathingComplete}
            />

            <button
              onClick={() => setPacerOpen(true)}
              title="Open local breathing and eye-reset timers"
              className="flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Wind className="h-3.5 w-3.5" />
              Micro-reset
            </button>
          </div>
        </div>
      </header>

      {/* Main Dashboard Grid */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 space-y-4">
        <section
          aria-live="polite"
          className={`rounded-xl border px-4 py-3 ${
            calibrationStatus === "complete"
              ? "border-emerald-500/30 bg-emerald-500/5"
              : calibrationStatus === "insufficient"
                ? "border-amber-500/35 bg-amber-500/5"
                : "border-sky-500/30 bg-sky-500/5"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <HeartPulse className="h-4 w-4 text-sky-300" />
                Camera setup &amp; resting baseline
              </div>
              {calibrationStatus === "complete" && personalBaseline ? (
                mode === "webcam" ? (
                  <p className="mt-1 text-[10px] text-slate-400">
                  In-memory median · HR {personalBaseline.bpm} BPM · RMSSD{" "}
                  {personalBaseline.rmssd} ms · blink {personalBaseline.blinkRate}/min.
                  Model interpretation waits for the 60% signal-quality gate.
                  The local coach can still explain limitations for a usable,
                  lower-quality sample.
                  </p>
                ) : null
              ) : mode === "demo" ? (
                <p className="mt-1 text-[10px] text-slate-400">
                  Demo presets are synthetic and do not create a personal
                  baseline. Select Live Webcam to calibrate measured signals.
                </p>
              ) : calibrationStatus === "insufficient" ? (
                <p className="mt-1 text-[10px] text-amber-200">
                  Could not collect {PERSONAL_CALIBRATION_MIN_SAMPLES} stable
                  samples within{" "}
                  {PERSONAL_CALIBRATION_MAX_DURATION_MS / 1000} seconds (
                  {calibrationProgress.validSamples}/
                  {PERSONAL_CALIBRATION_MIN_SAMPLES}). {calibrationGateReason}
                  {cameraFrameRate > 0 &&
                    ` Camera cadence: ${cameraFrameRate.toFixed(0)} fps.`}
                </p>
              ) : (
                <>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Sit at rest, keep your face visible, and breathe normally.
                    Calibration requires at least{" "}
                    {PERSONAL_CALIBRATION_DURATION_MS / 1000} seconds and{" "}
                    {PERSONAL_CALIBRATION_MIN_SAMPLES} quality-gated samples; it
                    can extend to{" "}
                    {PERSONAL_CALIBRATION_MAX_DURATION_MS / 1000} seconds.
                    Only signal-gated measurements stay in this page&apos;s memory.
                  </p>
                  {calibrationStatus === "calibrating" && (
                    <p className="mt-1 text-[10px] text-amber-200">
                      {calibrationGateReason}
                      {cameraFrameRate > 0 &&
                        ` · Camera ${cameraFrameRate.toFixed(0)} fps`}
                    </p>
                  )}
                  {mode === "webcam" && (
                    <>
                      <ol
                        aria-label="Calibration stages"
                        className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-3"
                      >
                        <li
                          className={`rounded-lg border px-2.5 py-2 ${
                            cameraFramingReady
                              ? "border-emerald-500/30 bg-emerald-500/5"
                              : "border-slate-800 bg-[#070b15]"
                          }`}
                        >
                          <span className="block text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                            1 · Camera fit
                          </span>
                          <span className="mt-0.5 block text-[10px] text-slate-200">
                            {webcamStatus !== "active"
                              ? "Starting camera"
                              : cameraFramingReady
                                ? "Face centered and tracked"
                                : "Center face; show forehead and cheeks"}
                          </span>
                        </li>
                        <li
                          className={`rounded-lg border px-2.5 py-2 ${
                            signalGate.signalUsable
                              ? signalGate.passed
                                ? "border-emerald-500/30 bg-emerald-500/5"
                                : "border-amber-500/30 bg-amber-500/5"
                              : "border-slate-800 bg-[#070b15]"
                          }`}
                        >
                          <span className="block text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                            2 · Pulse quality
                          </span>
                          <span className="mt-0.5 block text-[10px] text-slate-200">
                            {signalGate.signalUsable
                              ? signalGate.passed
                                ? `Quality score ${signalGate.signalQualityPercent}%`
                                : `Tentative ${signalGate.signalQualityPercent}% · model paused`
                              : "Building a stable pulse trace"}
                          </span>
                        </li>
                        <li
                          className={`rounded-lg border px-2.5 py-2 ${
                            calibrationStatus === "complete"
                              ? "border-emerald-500/30 bg-emerald-500/5"
                              : "border-slate-800 bg-[#070b15]"
                          }`}
                        >
                          <span className="block text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                            3 · Resting baseline
                          </span>
                          <span className="mt-0.5 block text-[10px] text-slate-200">
                            {calibrationStatus === "complete"
                              ? "Ready"
                              : `${calibrationProgress.validSamples}/${PERSONAL_CALIBRATION_MIN_SAMPLES} samples · minimum 30 sec`}
                          </span>
                        </li>
                      </ol>
                      <p className="mt-2 text-[9px] leading-relaxed text-slate-500">
                        Keep your head still during pulse capture—turning adds
                        motion noise, it does not train this model. The face
                        mesh tracks ROI position locally; no face template is
                        saved.
                      </p>
                    </>
                  )}
                  <div
                    className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800"
                    role="progressbar"
                    aria-label="Personal baseline stable sample progress"
                    aria-valuemin={0}
                    aria-valuemax={PERSONAL_CALIBRATION_MIN_SAMPLES}
                    aria-valuenow={Math.min(
                      calibrationProgress.validSamples,
                      PERSONAL_CALIBRATION_MIN_SAMPLES
                    )}
                  >
                    <div
                      className="h-full rounded-full bg-sky-400 transition-[width]"
                      style={{ width: `${calibrationPercent}%` }}
                    />
                  </div>
                  <p className="mt-1 font-mono text-[9px] text-slate-500">
                    {calibrationProgress.validSamples}/
                    {PERSONAL_CALIBRATION_MIN_SAMPLES} usable samples ·{" "}
                    {Math.floor(calibrationProgress.elapsedMs / 1000)}/
                    {PERSONAL_CALIBRATION_MAX_DURATION_MS / 1000} sec
                    {" · "}minimum {PERSONAL_CALIBRATION_DURATION_MS / 1000} sec
                  </p>
                </>
              )}
            </div>
            <div
              aria-label={`Baseline calibration sample progress ${calibrationPercent}%`}
              role="img"
              className="relative flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-full"
              style={{
                background: `conic-gradient(#38bdf8 ${calibrationPercent}%, rgba(51,65,85,.55) ${calibrationPercent}%)`,
              }}
            >
              <div className="flex h-[54px] w-[54px] items-center justify-center rounded-full bg-[#0B0F17] font-mono text-xs font-semibold tabular-nums text-sky-200">
                {calibrationPercent}%
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                mode === "demo"
                  ? switchMode("webcam")
                  : beginPersonalCalibration()
              }
              disabled={mode === "webcam" && webcamStatus !== "active"}
              className="rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-[10px] font-medium text-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {mode === "demo"
                ? "Switch to live webcam"
                : calibrationStatus === "complete"
                  ? "Recalibrate"
                  : "Restart calibration"}
            </button>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-800/90 bg-[#101722] p-4 transition-colors hover:border-slate-700 md:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                  <Timer className="h-4 w-4 text-sky-300" />
                  Study timer · 25-minute block
                </div>
                <p className="mt-1 text-[10px] text-slate-500">
                  Start when you begin studying. Pause or reset whenever you
                  like; healthy breaks are encouraged, never forced.
                </p>
              </div>
              <span
                className={`rounded-full border px-2.5 py-1 font-mono text-[9px] font-semibold ${
                  focusFlowActive
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                    : "border-slate-700 bg-slate-800/70 text-slate-400"
                }`}
              >
                {focusFlowActive ? "FLOW · EXTENSION AVAILABLE" : studyTimerRunning ? "FOCUSING" : "READY WHEN YOU ARE"}
              </span>
            </div>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
              <div className="font-mono text-4xl font-semibold tracking-tight tabular-nums text-slate-100">
                {String(Math.floor(focusRemaining / 60)).padStart(2, "0")}:
                {String(focusRemaining % 60).padStart(2, "0")}
                <span className="ml-2 text-xs font-medium text-slate-500">
                  {focusBlockComplete ? "complete" : "remaining"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-500">
                  {focusExtensions} flow extension{focusExtensions === 1 ? "" : "s"}
                </span>
                <button
                  type="button"
                  onClick={
                    studyTimerRunning
                      ? handlePauseStudyTimer
                      : handleStartStudyTimer
                  }
                  className="rounded-lg border border-emerald-700/25 bg-emerald-50 px-3 py-2 text-[10px] font-semibold text-emerald-900 transition-colors hover:bg-emerald-100"
                >
                  {studyTimerRunning ? "Pause" : focusBlockComplete ? "Start next block" : "Start studying"}
                </button>
                <button
                  type="button"
                  onClick={handleResetStudyTimer}
                  aria-label="Reset study timer"
                  title="Reset study timer"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-slate-700 hover:bg-stone-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPacerOpen(true)}
                  className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-[10px] font-semibold text-sky-200 transition-colors hover:bg-sky-500/20"
                >
                  Micro-reset
                </button>
              </div>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-[width] duration-700"
                style={{ width: `${focusProgress}%` }}
              />
            </div>
            <p className="mt-2 text-[9px] text-slate-500">
              {focusBlockComplete
                ? "Focus block complete. Consider a breathing or eye-rest break, then begin another block when ready."
                : mode === "webcam"
                ? focusFlowActive
                  ? "Personalized live signals currently support a Flow-state extension."
                  : signalGate.passed
                    ? "A brief model estimate alone never triggers a break suggestion."
                    : "Adaptive biometric nudges pause until the live signal gate passes."
                : "Synthetic demo does not drive biometric focus extensions or break recommendations."}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800/90 bg-[#101722] p-4 transition-colors hover:border-slate-700">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Active study signal
            </div>
            <div className="mt-4 flex items-end justify-between">
              <div>
                <div className="font-mono text-3xl font-semibold tabular-nums text-slate-100">
                  {prediction?.cognitiveStrainIndex ?? "--"}
                  <span className="ml-1 text-xs text-slate-500">/100</span>
                </div>
                <div className="mt-1 text-[10px] text-slate-500">
                  Cognitive strain estimate
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono text-lg font-semibold tabular-nums text-sky-200">
                  {String(Math.floor(studySeconds / 60)).padStart(2, "0")}:
                  {String(studySeconds % 60).padStart(2, "0")}
                </div>
                <div className="text-[10px] text-slate-500">session elapsed</div>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-[10px]">
              <span className="text-slate-500">
                RMSSD baseline deviation · not a stress diagnosis
              </span>
              <span
                className={`font-medium ${
                  hrvTrendLabel === "Higher strain proxy"
                    ? "text-amber-300"
                    : hrvTrendLabel === "Paused"
                      ? "text-slate-500"
                      : "text-emerald-300"
                }`}
              >
                {hrvTrendLabel}
              </span>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-[10px]">
              <span className="text-slate-500">Estimated eye closure (PERCLOS)</span>
              <span className="font-mono tabular-nums text-slate-200">
                {ocular.faceDetected ? `${ocular.perclos.toFixed(1)}%` : "--"}
              </span>
            </div>
            <div className="mt-3 border-t border-slate-800 pt-3">
              <p className="text-[10px] leading-relaxed text-slate-500">
                Use this as a check-in, not a diagnosis. If the estimate feels
                off, trust how you feel and take a break when you need one.
              </p>
              <button
                type="button"
                onClick={() => setMethodologyOpen(true)}
                className="mt-2 text-[10px] font-semibold text-sky-800 underline underline-offset-2"
              >
                See how the local model works
              </button>
            </div>
          </div>
        </section>

        <section
          aria-label="On-device wellness support and study resets"
          className="grid gap-4 lg:grid-cols-3"
        >
          <div className="lg:col-span-2">
            <ContextualVitalsCoach
              key={sessionDataGeneration}
              bpm={telemetry.bpm}
              rmssd={telemetry.rmssd}
              signalQualityPercent={measuredSignalGate.signalQualityPercent}
              mode={mode}
              signalReady={liveMeasurementReady}
              personalBaseline={personalBaseline}
            />
          </div>
          <div className="rounded-2xl border border-slate-800/90 bg-[#101722] p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-slate-100">
              Small reset, whenever you need
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              Pick a gentle break. You stay in control; no reading is required
              to use either tool.
            </p>
            <div className="mt-4 grid gap-2">
              <button
                type="button"
                onClick={() => {
                  setPacerMode("sigh");
                  setPacerOpen(true);
                }}
                className="flex items-center justify-between rounded-xl border border-emerald-700/25 bg-emerald-50 px-3 py-3 text-left text-xs font-semibold text-emerald-950 hover:bg-emerald-100"
              >
                <span>One-minute breathing reset</span>
                <Wind className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPacerMode("eyes");
                  setPacerOpen(true);
                }}
                className="flex items-center justify-between rounded-xl border border-sky-700/25 bg-sky-50 px-3 py-3 text-left text-xs font-semibold text-sky-950 hover:bg-sky-100"
              >
                <span>20-20-20 eye-rest timer</span>
                <Eye className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-[10px] leading-relaxed text-slate-500">
              A pulse estimate alone never proves stress. If you feel unwell,
              stop and ask someone you trust for help.
            </p>
          </div>
        </section>

        <ScreenStudyTutor
          stressHigh={tutorStressHigh}
          signalReady={liveMeasurementReady && signalGate.passed}
          strainScore={
            liveMeasurementReady && signalGate.passed
              ? prediction?.cognitiveStrainIndex ?? null
              : null
          }
          studySeconds={studySeconds}
          clearRequest={localTutorClearRequest}
        />

        {/* Background Study Companion Alert Toast */}
        {activeAlertToast && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/45 bg-amber-950/40 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5 text-amber-100">
              <Bell className="h-4 w-4 text-amber-400 flex-shrink-0" />
              <span>
                <strong>{activeAlertToast.title}:</strong>{" "}
                {activeAlertToast.message}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setActiveAlertToast(null);
                  setPacerOpen(true);
                }}
                className="rounded-lg bg-amber-400 px-3 py-1 font-semibold text-slate-950 hover:bg-amber-300"
              >
                Start 60s Reset
              </button>
              <button
                onClick={() => setActiveAlertToast(null)}
                className="rounded-lg border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Top Row: Camera/ROI Viewport (Left 5 cols) + Oscilloscope & Primary Cardiac Telemetry (Right 7 cols) */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left Column: Optical Capture + AR ROI Overlay + Demo Controls */}
          <section className="lg:col-span-5 rounded-xl border border-slate-800/90 bg-[#0b1120]/90 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-sky-400" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  {mode === "webcam"
                    ? "Optical ROI Capture (640×480 @ 30 Hz)"
                    : "Synthetic Neuro-State Simulator"}
                </h2>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${qualityBadge.cls}`}
              >
                {qualityBadge.text}
              </span>
            </div>

            {/* Viewport Container */}
            <div className="np-visual-dark relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-slate-800 bg-[#050810]">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`h-full w-full object-cover -scale-x-100 ${
                  mode === "webcam" && webcamStatus === "active"
                    ? "block"
                    : "hidden"
                }`}
              />
              <canvas
                ref={overlayCanvasRef}
                width={640}
                height={480}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />

              {/* Status overlays */}
              {mode === "webcam" && webcamStatus === "loading" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#050810]/90 text-xs text-slate-300">
                  <div className="h-6 w-6 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
                  <span>Loading local MediaPipe WASM &amp; camera stream...</span>
                </div>
              )}

              {mode === "webcam" && webcamStatus === "error" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#050810]/95 p-5 text-center">
                  <AlertTriangle className="h-7 w-7 text-amber-400" />
                  <p className="text-xs font-medium text-slate-200">
                    Webcam unavailable: {webcamError}
                  </p>
                  <button
                    onClick={() => switchMode("demo")}
                    className="rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    Switch to Synthetic Demo Mode
                  </button>
                </div>
              )}

              {/* Bottom HUD telemetry strip inside viewport */}
              <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex items-center justify-between rounded-md border border-slate-800/80 bg-[#060911]/85 px-2.5 py-1 font-mono text-[10px] text-slate-300 backdrop-blur-sm">
                <span>
                  {ocular.faceDetected
                    ? `FACE LOCK · SCENE ${ocular.ambientLuma} · ROI ${ocular.roiLuma ?? "--"} · CHROMA ${Math.round(ocular.chromaMaskCoverage * 100)}%`
                    : `SEARCHING FOR FACE · LUMA ${ocular.ambientLuma}`}
                </span>
                <span className="tabular-nums">
                  PITCH {ocular.headPitchDeg.toFixed(1)}° · YAW{" "}
                  {ocular.headYawDeg.toFixed(1)}°
                </span>
              </div>
            </div>

            {mode === "webcam" && ocular.isLowLight && !screenFillLight && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                <span>
                  Frame-corner light is dim (Luma {ocular.ambientLuma}/255).
                  Add steady front lighting and avoid lighting changes during
                  calibration. Manual display fill restarts calibration.
                </span>
              </div>
            )}

            {/* Demo Mode Presets OR Live Webcam Controls */}
            {mode === "demo" ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-mono uppercase tracking-wider text-slate-500">
                    Simulate Neuro-States (Demo Presets)
                  </span>
                  <button
                    onClick={handleResetWindow}
                    className="flex items-center gap-1 text-slate-400 hover:text-slate-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Buffer
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(Object.keys(DEMO_PRESETS) as DemoPresetId[]).map((id) => {
                    const preset = DEMO_PRESETS[id];
                    const selected = demoPreset === id;
                    return (
                      <button
                        key={id}
                        onClick={() => setDemoPreset(id)}
                        className={`rounded-lg border p-2.5 text-left transition-all ${
                          selected
                            ? "border-sky-400/60 bg-sky-500/15 shadow-[0_0_16px_rgba(56,189,248,0.12)]"
                            : "border-slate-800 bg-[#070b15] hover:border-slate-700"
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-100">
                          {preset.name}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                          {preset.targetBpm} BPM · {preset.targetRmssdMs}ms HRV
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#070b15] px-3 py-2 text-xs text-slate-400">
                <span>
                  ROI: Forehead + Left/Right Malar Cheeks (YCbCr Skin Filter)
                </span>
                <button
                  onClick={handleResetWindow}
                  className="flex items-center gap-1 font-medium text-sky-400 hover:text-sky-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Recalibrate
                </button>
              </div>
            )}
          </section>

          {/* Right Column: Real-Time Oscilloscope + Cardiac & Ocular Telemetry Cards */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            <BvpOscilloscope
              waveform={telemetry.bvpWaveform}
              peakIndices={telemetry.peakIndices}
              spectrum={telemetry.spectrum}
              bpm={
                mode === "demo" || liveMeasurementReady ? telemetry.bpm : 0
              }
              sqi={telemetry.sqi}
              signalQuality={telemetry.signalQuality}
              ibiList={telemetry.ibiList}
              signalQualityPercent={measuredSignalGate.signalQualityPercent}
              readingReady={mode === "demo" || liveMeasurementReady}
            />
            <SignalQualityHud
              telemetry={telemetry}
              ocular={ocular}
              mode={mode}
            />

            {/* Primary Biometric Cards Row */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Heart Rate + Vagal Tone Gauge */}
              <div className="rounded-xl border border-slate-800/90 bg-[#0b1120]/90 p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-emerald-400" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Cardiac &amp; Vagal Balance
                    </h3>
                  </div>
                  <div className="text-right">
                    <span className="font-mono text-2xl font-bold tabular-nums text-slate-100">
                      {mode === "demo"
                        ? telemetry.bpm > 0
                          ? telemetry.bpm.toFixed(0)
                          : "--"
                        : liveMeasurementReady
                          ? telemetry.bpm.toFixed(0)
                          : "--"}
                    </span>
                    <span className="ml-1 font-mono text-xs text-slate-400">
                      BPM
                    </span>
                  </div>
                </div>

                <VagalGauge
                  score={
                    mode === "demo" || liveMeasurementReady
                      ? telemetry.vagalToneScore
                      : 0
                  }
                  rmssd={
                    mode === "demo" || liveMeasurementReady
                      ? telemetry.rmssd
                      : 0
                  }
                  locked={
                    mode === "demo"
                      ? telemetry.signalQuality === "LOCKED"
                      : liveMeasurementReady
                  }
                />
                <p className="text-[10px] text-slate-500">
                  Adaptive on-device estimate · not a medical reading
                </p>
              </div>

              {/* Ocular Cognitive Fatigue Metrics */}
              <div className="rounded-xl border border-slate-800/90 bg-[#0b1120]/90 p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Eye className="h-4 w-4 text-sky-400" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Ocular Cognitive Load
                    </h3>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      ocular.isBlinking
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {ocular.isBlinking ? "BLINK" : "EYES OPEN"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-slate-800/80 bg-[#070b15] p-3">
                    <div className="text-[10px] font-mono uppercase text-slate-500">
                      Blink Rate
                    </div>
                    <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-100">
                      {ocular.faceDetected ? ocular.blinkRate.toFixed(1) : "--"}
                      <span className="ml-1 text-xs font-normal text-slate-400">
                        /min
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                      Avg dur: {ocular.avgBlinkDurationMs || "--"} ms
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-800/80 bg-[#070b15] p-3">
                    <div className="text-[10px] font-mono uppercase text-slate-500">
                      PERCLOS (30s)
                    </div>
                    <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-100">
                      {ocular.faceDetected ? ocular.perclos.toFixed(1) : "--"}
                      <span className="ml-0.5 text-xs font-normal text-slate-400">
                        %
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                      Exploratory measure · no validated threshold
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                    <span>Gaze &amp; Head Pose Instability</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {(ocular.gazeVariance * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${
                        ocular.gazeVariance > 0.55
                          ? "bg-amber-400"
                          : "bg-sky-400"
                      }`}
                      style={{
                        width: `${Math.min(100, Math.round(ocular.gazeVariance * 100))}%`,
                      }}
                    />
                  </div>
                </div>

                {/* Head Posture & Screen-Slump Drift */}
                <div className="rounded-lg border border-slate-800/80 bg-[#070b15] px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="text-slate-400">Head Posture:</span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          ocular.isSlumping
                            ? "text-amber-400"
                            : "text-emerald-400"
                        }`}
                      >
                        {ocular.faceDetected
                          ? `${ocular.postureScore}/100`
                          : "--"}
                      </span>
                      {ocular.isSlumping && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-300">
                          SCREEN SLUMP
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                      Lean {ocular.forwardSlumpPct >= 0 ? "+" : ""}
                      {ocular.forwardSlumpPct.toFixed(1)}% · Drop{" "}
                      {ocular.verticalDropPct >= 0 ? "+" : ""}
                      {ocular.verticalDropPct.toFixed(1)}%
                    </div>
                  </div>
                  <button
                    onClick={() => ocularTrackerRef.current.calibratePosture()}
                    className="flex flex-shrink-0 items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Crosshair className="h-3 w-3 text-sky-400" />
                    Calibrate Posture
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <MethodologyDrawer
          open={methodologyOpen}
          onClose={() => setMethodologyOpen(false)}
        >
        {/* On-device neural activity is intentionally kept inside the science modal. */}
        <section className="rounded-xl border border-slate-800/90 bg-[#0b1120]/90 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-500/15 text-purple-400">
                <Brain className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  TensorFlow.js Neuro-Cognitive State Inference
                </h2>
                <p className="text-[11px] text-slate-400">
                  {prediction?.modelSource === "custom"
                    ? "Custom TF.js model"
                    : "Built-in 6 → 12 ReLU → 3 Softmax MLP"}{" "}
                  (
                  {tfReady ? "On-Device WebGL/CPU Active" : "Initializing..."}) ·{" "}
                  {prediction?.modelSource === "custom"
                    ? "Custom weights"
                    : "Illustrative, untrained weights"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleLoadCustomModel}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
              >
                <Upload className="h-3 w-3 text-purple-400" />
                Load same-origin model.json
              </button>
            </div>
          </div>

          {modelNotice && (
            <div className="mt-3 rounded-lg border border-slate-700/80 bg-[#060911] px-3 py-1.5 text-[11px] text-slate-300">
              {modelNotice}
            </div>
          )}

          <NeuralActivityPanel
            prediction={prediction}
            personalized={mode === "webcam"}
          />

          <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Predicted State + 3-Class Probabilities */}
            <div className="lg:col-span-5 flex flex-col justify-between gap-4">
              {prediction ? (
                <>
                  <div className={`rounded-xl border p-4 ${stateColor}`}>
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider opacity-85">
                        Experimental Model Output
                      </span>
                      <span className="font-mono text-xs font-bold tabular-nums">
                        {(prediction.confidence * 100).toFixed(1)}% top class score · not accuracy
                      </span>
                    </div>
                    <div className="mt-1 text-lg font-bold text-slate-100">
                      {prediction.label}
                    </div>
                    <div className="mt-3 flex items-baseline gap-2 border-t border-current/15 pt-2">
                      <span className="font-mono text-[10px] uppercase tracking-wider opacity-80">
                        Exploratory Strain Index
                      </span>
                      <span className="font-mono text-lg font-bold tabular-nums">
                        {prediction.cognitiveStrainIndex}
                      </span>
                      <span className="font-mono text-[10px] opacity-70">/100</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-300/90 leading-relaxed">
                      {STATE_METADATA[prediction.state].description}
                    </p>
                    <p className="mt-1 text-[9px] text-slate-400">
                      {mode === "demo"
                        ? "Synthetic demo output using reference feature centers; not a personal or physiological reading."
                        : "100 × (load-like + fatigue-like model scores), using your calibrated HR/RMSSD/blink baseline; exploratory, not a diagnosis."}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {(
                      [
                        {
                          key: "focused",
                          label: "Focused-like pattern",
                          color: "bg-emerald-400",
                        },
                        {
                          key: "stress",
                          label: "Load-like pattern",
                          color: "bg-rose-400",
                        },
                        {
                          key: "fatigue",
                          label: "Fatigue-like pattern",
                          color: "bg-amber-400",
                        },
                      ] as const
                    ).map((item) => {
                      const pct = Math.round(
                        prediction.probabilities[item.key] * 100
                      );
                      return (
                        <div key={item.key}>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-slate-300">{item.label}</span>
                            <span className="font-mono font-semibold tabular-nums text-slate-200">
                              {pct}%
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${item.color}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="flex h-44 items-center justify-center rounded-xl border border-slate-800 bg-[#070b15] px-4 text-center text-xs text-slate-400">
                  {mode === "webcam" && signalGate.signalUsable && !signalGate.passed
                    ? `Model interpretation paused: signal-quality score ${signalGate.signalQualityPercent}% (60% prototype gate). No current model output is shown.`
                    : mode === "webcam" && !personalBaseline
                      ? "Complete a reliable resting baseline before model interpretation can run."
                      : "Waiting for a stable, quality-gated pulse window."}
                </div>
              )}
            </div>

            {/* Explainable Feature Attribution Bars */}
            <div className="lg:col-span-7 rounded-xl border border-slate-800/80 bg-[#070b15] p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-purple-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Explainable Feature Attribution (Why This State?)
                  </h3>
                </div>
                <span className="font-mono text-[10px] text-slate-500">
                  Δ model score vs. neutral input
                </span>
              </div>

              {prediction ? (
                <div className="space-y-2.5">
                  {prediction.featureImportances.map((item) => {
                    const magPct = Math.min(
                      100,
                      Math.round(Math.abs(item.contribution) * 180)
                    );
                    const supports = item.direction === "supports";
                    return (
                      <div key={item.feature} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-200">
                              {item.label}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                              z = {item.normalizedValue >= 0 ? "+" : ""}
                              {item.normalizedValue.toFixed(2)}
                            </span>
                          </div>
                          <span
                            className={`font-mono text-[11px] font-semibold tabular-nums ${
                              supports ? "text-emerald-400" : "text-slate-400"
                            }`}
                          >
                            Δ {item.contribution >= 0 ? "+" : ""}
                            {item.contribution.toFixed(2)}{" "}
                            {supports ? "supports" : "opposes"}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/90">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              supports ? "bg-purple-400" : "bg-slate-600"
                            }`}
                            style={{ width: `${Math.max(4, magPct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex h-36 items-center justify-center text-xs text-slate-500">
                  Waiting for first inference pass...
                </div>
              )}
            </div>
          </div>
        </section>
        </MethodologyDrawer>

        {/* Study Companion Alerts Control Strip (Notifications + WebAudio Chimes + Background Engine) */}
        <section className="rounded-xl border border-slate-800/90 bg-[#0b1120]/90 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setAlertsEnabled((v) => !v)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                alertsEnabled
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-slate-700 bg-slate-800/60 text-slate-400"
              }`}
            >
              {alertsEnabled ? (
                <Bell className="h-3.5 w-3.5" />
              ) : (
                <BellOff className="h-3.5 w-3.5" />
              )}
              Study Companion Alerts: {alertsEnabled ? "On" : "Paused"}
            </button>

            <span className="font-mono text-[11px] text-slate-400">
              {suppressedByFlow
                ? "Flow-State Suppression Active (Alerts Paused)"
                : sustainedOverloadSec > 0
                  ? `Sustained Load: ${sustainedOverloadSec}s / ${Math.round(alertThresholdMs / 1000)}s`
                  : "Monitoring background autonomic trend · Worker Unthrottled"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <label className="flex items-center gap-1.5 text-slate-400">
              <span>Debounce:</span>
              <select
                value={alertThresholdMs}
                onChange={(e) => setAlertThresholdMs(Number(e.target.value))}
                className="rounded-md border border-slate-700 bg-[#070b15] px-2 py-1 font-mono text-[11px] text-slate-200"
              >
                <option value={15_000}>15s (Demo)</option>
                <option value={60_000}>1 min</option>
                <option value={120_000}>2 min</option>
                <option value={180_000}>3 min</option>
              </select>
            </label>

            <button
              onClick={handleRequestNotifications}
              disabled={notifPermission === "unsupported"}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                notifPermission === "granted"
                  ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                  : "border-slate-700 bg-slate-800/70 text-slate-200 hover:bg-slate-800"
              }`}
            >
              {notifPermission === "granted"
                ? "OS Push: Enabled"
                : notifPermission === "denied"
                  ? "OS Push: Blocked"
                  : notifPermission === "unsupported"
                    ? "OS Push: N/A"
                    : "Enable OS Push"}
            </button>

            <div className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#070b15] px-2 py-1">
              <button
                onClick={() => setChimeMuted((m) => !m)}
                aria-label={chimeMuted ? "Unmute chimes" : "Mute chimes"}
                className="text-slate-300 hover:text-white"
              >
                {chimeMuted ? (
                  <VolumeX className="h-3.5 w-3.5 text-slate-500" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={chimeMuted ? 0 : chimeVolume}
                onChange={(e) => {
                  setChimeMuted(false);
                  setChimeVolume(Number(e.target.value));
                }}
                aria-label="Chime volume"
                className="w-16 accent-emerald-400"
              />
              <button
                onClick={() => playAmbientChime(chimeVolume, false)}
                className="ml-1 font-mono text-[10px] font-semibold text-sky-300 hover:text-sky-200"
              >
                Test Chime
              </button>
            </div>
          </div>
        </section>

      </main>

      {activeDrawer && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/65 backdrop-blur-sm"
          onClick={() => setActiveDrawer(null)}
        >
          <aside
            aria-label={
              activeDrawer === "insights"
                ? "Session insights"
                : "Validation benchmark"
            }
            aria-modal="true"
            role="dialog"
            onClick={(event) => event.stopPropagation()}
            className="h-full w-full max-w-2xl overflow-y-auto border-l border-slate-800 bg-[#0B0F17] p-4 shadow-2xl sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  {activeDrawer === "insights"
                    ? "Session insights"
                    : "Validation benchmark"}
                </h2>
                <p className="mt-1 text-[10px] text-slate-500">
                  Local browser data · explicit export only
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveDrawer(null)}
                aria-label="Close study drawer"
                className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {activeDrawer === "insights" ? (
              <SessionAnalyticsPanel
                snapshots={snapshots}
                resets={breathingResets}
                onCaptureNow={handleCaptureSnapshotNow}
                onClearHistory={handleClearSessionHistory}
              />
            ) : (
              <ValidationBenchmarkPanel
                telemetry={telemetry}
                ocular={ocular}
                mode={mode}
              />
            )}
          </aside>
        </div>
      )}

      <footer className="border-t border-slate-800/70 bg-[#070b15] px-4 py-3 text-center text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
          NeuroPulse Lab · Local Web Worker DSP + MediaPipe FaceLandmarker +
          TensorFlow.js · Educational Wellness Biofeedback Only
        </span>
      </footer>

      <BreathingPacerModal
        key={`${pacerMode}-${pacerOpen ? "open" : "closed"}`}
        open={pacerOpen}
        initialResetMode={pacerMode}
        onClose={() => {
          setPacerOpen(false);
          setPacerMode("sigh");
        }}
        currentRmssd={telemetry.rmssd}
        signalGatePassed={signalGate.passed}
        signalGateReason={signalGate.reason}
        onActiveChange={handleBreathingActiveChange}
        onComplete={handleBreathingComplete}
      />

    </div>
  );
}

/**
 * Renders a clinical synthetic AR face & optical ROI pulse visualization when
 * running in Demo / Synthetic Signal Mode without a physical webcam.
 */
function drawSyntheticViewport(
  canvas: HTMLCanvasElement | null,
  ocular: OcularMetrics,
  telemetry: DspTelemetry,
  nowMs: number
): void {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle radial scan backdrop
  const cx = w / 2;
  const cy = h * 0.48;
  const latestWave =
    telemetry.bvpWaveform.length > 0
      ? telemetry.bvpWaveform[telemetry.bvpWaveform.length - 1]
      : Math.sin(nowMs / 250);
  const pulseGlow = Math.max(0.12, Math.min(0.42, 0.22 + latestWave * 0.14));

  const bgGrad = ctx.createRadialGradient(cx, cy, 20, cx, cy, 220);
  bgGrad.addColorStop(0, "rgba(56, 189, 248, 0.08)");
  bgGrad.addColorStop(1, "rgba(5, 8, 16, 0)");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Head silhouette wireframe
  ctx.save();
  ctx.strokeStyle = "rgba(148, 163, 184, 0.32)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(
    cx + ocular.headYawDeg * 1.4,
    cy + ocular.headPitchDeg * 1.2,
    108,
    144,
    0,
    0,
    Math.PI * 2
  );
  ctx.stroke();

  const hx = cx + ocular.headYawDeg * 1.4;
  const hy = cy + ocular.headPitchDeg * 1.2;

  // Forehead ROI-1 polygon
  ctx.fillStyle = `rgba(16, 185, 129, ${pulseGlow})`;
  ctx.strokeStyle = "rgba(16, 185, 129, 0.85)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(hx - 62, hy - 96);
  ctx.lineTo(hx + 62, hy - 96);
  ctx.lineTo(hx + 72, hy - 54);
  ctx.lineTo(hx - 72, hy - 54);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Left & Right Malar Cheek ROIs
  const cheeks = [
    [
      [hx - 78, hy - 4],
      [hx - 28, hy + 4],
      [hx - 34, hy + 44],
      [hx - 74, hy + 34],
    ],
    [
      [hx + 78, hy - 4],
      [hx + 28, hy + 4],
      [hx + 34, hy + 44],
      [hx + 74, hy + 34],
    ],
  ];

  for (const poly of cheeks) {
    ctx.beginPath();
    poly.forEach(([px, py], idx) => {
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Eye reticles reacting to synthetic blinks
  const eyeOpenHeight = Math.max(2, 13 * ocular.earLeft);
  ctx.strokeStyle = ocular.isBlinking
    ? "rgba(251, 191, 36, 0.95)"
    : "rgba(56, 189, 248, 0.85)";
  ctx.lineWidth = 1.6;

  for (const offsetX of [-42, 42]) {
    ctx.beginPath();
    ctx.ellipse(hx + offsetX, hy - 26, 20, eyeOpenHeight, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.font = "600 10px ui-monospace, SFMono-Regular, monospace";
  ctx.fillStyle = "rgba(226, 232, 240, 0.85)";
  ctx.textAlign = "center";
  ctx.fillText("SYNTHETIC ROI-1 FOREHEAD", hx, hy - 71);
  ctx.fillText("ROI-2", hx - 53, hy + 22);
  ctx.fillText("ROI-3", hx + 53, hy + 22);

  ctx.restore();
}
