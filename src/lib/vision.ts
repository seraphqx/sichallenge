/**
 * Runs local MediaPipe landmarking, ocular tracking, and facial ROI RGB sampling;
 * video frames and landmark measurements remain in browser memory and are never uploaded.
 */
import {
  FaceLandmarker,
  FilesetResolver,
  type FaceLandmarkerResult,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import type { OcularMetrics, RgbSample, RoiRgbPatch } from "@/types/neuropulse";

export interface RoiVisibilityWeights {
  forehead: number;
  leftCheek: number;
  rightCheek: number;
}

// Full face oval contour (36 landmarks)
export const FACE_OVAL_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378,
  400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21,
  54, 103, 67, 109,
] as const;

// Upper forehead skin patch (excludes eyebrows & hairline)
export const FOREHEAD_ROI_INDICES = [
  10, 338, 297, 332, 284, 298, 333, 299, 337, 151, 108, 69, 104, 68, 54, 103, 67,
  109,
] as const;

// Left malar cheek ROI (subject's right / viewer's left)
export const LEFT_CHEEK_ROI_INDICES = [
  117, 118, 119, 120, 47, 126, 209, 49, 131, 214, 207, 187, 123, 116,
] as const;

// Right malar cheek ROI (subject's left / viewer's right)
export const RIGHT_CHEEK_ROI_INDICES = [
  346, 347, 348, 349, 277, 355, 429, 279, 360, 434, 427, 411, 352, 345,
] as const;

export const LEFT_EYE_INDICES = [
  33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
] as const;

export const RIGHT_EYE_INDICES = [
  362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384,
  398,
] as const;

export interface FrameExtractionResult {
  rgbSample: RgbSample | null;
  ocular: OcularMetrics;
  landmarks: NormalizedLandmark[] | null;
}

/**
 * Initializes MediaPipe FaceLandmarker using locally hosted WASM & model assets
 * so zero video or biometric data ever leaves the browser.
 */
export async function createLocalFaceLandmarker(): Promise<FaceLandmarker> {
  const vision = await FilesetResolver.forVisionTasks("/wasm");

  const baseOptions = {
    modelAssetPath: "/models/face_landmarker.task",
  };

  try {
    return await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { ...baseOptions, delegate: "GPU" },
      runningMode: "VIDEO",
      numFaces: 1,
      minFaceDetectionConfidence: 0.3,
      minFacePresenceConfidence: 0.3,
      minTrackingConfidence: 0.3,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
  } catch {
    // Fallback to CPU delegate if WebGL GPU delegate is unavailable
    return await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { ...baseOptions, delegate: "CPU" },
      runningMode: "VIDEO",
      numFaces: 1,
      minFaceDetectionConfidence: 0.3,
      minFacePresenceConfidence: 0.3,
      minTrackingConfidence: 0.3,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
  }
}

/**
 * Opens webcam stream at 640x480 @ 30 FPS. Allows continuous low-light auto-exposure
 * so dim study rooms don't lock into underexposed frames (0.75 Hz HPF cancels AE drift).
 */
export async function startWebcamStream(
  videoEl: HTMLVideoElement
): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 30, max: 30 },
      facingMode: "user",
    },
    audio: false,
  });

  const [track] = stream.getVideoTracks();
  if (track && typeof track.getCapabilities === "function") {
    try {
      const caps = track.getCapabilities() as MediaTrackCapabilities & {
        exposureMode?: string[];
        exposureCompensation?: { min: number; max: number };
      };
      const advanced: Record<string, unknown>[] = [];
      if (caps.exposureMode?.includes("continuous")) {
        advanced.push({ exposureMode: "continuous" });
      }
      if (caps.exposureCompensation && caps.exposureCompensation.max > 0) {
        advanced.push({
          exposureCompensation: Math.min(1.0, caps.exposureCompensation.max),
        });
      }
      if (advanced.length > 0) {
        await track.applyConstraints({
          advanced: advanced as MediaTrackConstraintSet[],
        });
      }
    } catch {
      // Proceed with browser default constraints if unsupported
    }
  }

  videoEl.srcObject = stream;
  await videoEl.play();
  return stream;
}

export function stopWebcamStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

interface EyelidSample {
  timestamp: number;
  closed80Pct: boolean;
}

interface PoseSample {
  timestamp: number;
  pitchDeg: number;
  yawDeg: number;
  gazeOffset: number;
}

interface MotionLandmarkSample {
  timestamp: number;
  points: Array<{ x: number; y: number }>;
}

/**
 * Tracks blink rate (blinks/min), PERCLOS (>80% eyelid closure over rolling 30s),
 * blink duration, and head pose pitch/yaw + gaze variance.
 */
export class OcularTracker {
  private eyelidHistory: EyelidSample[] = [];
  private blinkTimestamps: number[] = [];
  private blinkDurationsMs: number[] = [];
  private poseHistory: PoseSample[] = [];
  private motionLandmarkSample: MotionLandmarkSample | null = null;
  private motionHoldUntil = 0;
  private lastHeadMotionVelocity = 0;
  private inBlink = false;
  private blinkStartMs = 0;

  // Posture baseline & screen-slump tracking
  private baselineSamples: { noseY: number; scale: number }[] = [];
  private baselineNoseY: number | null = null;
  private baselineScale: number | null = null;
  private latestNoseY: number | null = null;
  private latestScale: number | null = null;

  reset(): void {
    this.eyelidHistory = [];
    this.blinkTimestamps = [];
    this.blinkDurationsMs = [];
    this.poseHistory = [];
    this.motionLandmarkSample = null;
    this.motionHoldUntil = 0;
    this.lastHeadMotionVelocity = 0;
    this.inBlink = false;
    this.blinkStartMs = 0;
    this.baselineSamples = [];
    this.baselineNoseY = null;
    this.baselineScale = null;
    this.latestNoseY = null;
    this.latestScale = null;
  }

  calibratePosture(): void {
    if (this.latestNoseY !== null && this.latestScale !== null) {
      this.baselineNoseY = this.latestNoseY;
      this.baselineScale = this.latestScale;
      this.baselineSamples = [];
    } else {
      this.baselineSamples = [];
      this.baselineNoseY = null;
      this.baselineScale = null;
    }
  }

  update(result: FaceLandmarkerResult, timestampMs: number): OcularMetrics {
    const landmarks = result.faceLandmarks?.[0];
    if (!landmarks || landmarks.length < 468) {
      return {
        blinkRate: 0,
        perclos: 0,
        gazeVariance: 0,
        avgBlinkDurationMs: 0,
        earLeft: 1,
        earRight: 1,
        isBlinking: false,
        headPitchDeg: 0,
        headYawDeg: 0,
        skinPixelRatio: 0,
        ambientLuma: 0,
        isLowLight: false,
        postureScore: 100,
        forwardSlumpPct: 0,
        verticalDropPct: 0,
        isSlumping: false,
        postureCalibrated: this.baselineNoseY !== null,
        faceDetected: false,
        headMotionVelocity: this.lastHeadMotionVelocity,
        motionArtifact: timestampMs < this.motionHoldUntil,
      };
    }

    const motionLandmarkIndices = [1, 6, 10, 152, 234, 454];
    const motionPoints = motionLandmarkIndices.map((index) => ({
      x: landmarks[index].x,
      y: landmarks[index].y,
    }));
    const previousMotion = this.motionLandmarkSample;
    if (previousMotion) {
      const elapsedSec = (timestampMs - previousMotion.timestamp) / 1000;
      if (elapsedSec >= 0.005 && elapsedSec <= 0.5) {
        const meanDisplacement =
          motionPoints.reduce((sum, point, index) => {
            const previous = previousMotion.points[index];
            return sum + Math.hypot(point.x - previous.x, point.y - previous.y);
          }, 0) / motionPoints.length;
        this.lastHeadMotionVelocity = Math.min(5, meanDisplacement / elapsedSec);
        if (this.lastHeadMotionVelocity >= 0.85) {
          this.motionHoldUntil = timestampMs + 900;
        }
      }
    }
    this.motionLandmarkSample = { timestamp: timestampMs, points: motionPoints };
    const motionArtifact = timestampMs < this.motionHoldUntil;

    const blendMap = new Map<string, number>();
    const categories = result.faceBlendshapes?.[0]?.categories;
    if (categories) {
      for (const cat of categories) {
        blendMap.set(cat.categoryName, cat.score);
      }
    }

    const blinkLeft = blendMap.get("eyeBlinkLeft") ?? 0;
    const blinkRight = blendMap.get("eyeBlinkRight") ?? 0;
    const avgClosure = 0.5 * (blinkLeft + blinkRight);

    // PERCLOS: eyelids > 80% closed over a rolling 30-second window
    const closed80Pct = avgClosure >= 0.78;
    this.eyelidHistory.push({ timestamp: timestampMs, closed80Pct });
    const perclosCutoff = timestampMs - 30_000;
    while (
      this.eyelidHistory.length > 0 &&
      this.eyelidHistory[0].timestamp < perclosCutoff
    ) {
      this.eyelidHistory.shift();
    }

    let closedCount = 0;
    for (let i = 0; i < this.eyelidHistory.length; i++) {
      if (this.eyelidHistory[i].closed80Pct) closedCount++;
    }
    const perclos =
      this.eyelidHistory.length > 0
        ? (closedCount / this.eyelidHistory.length) * 100
        : 0;

    // Blink event edge detection with hysteresis
    if (!this.inBlink && avgClosure >= 0.52) {
      this.inBlink = true;
      this.blinkStartMs = timestampMs;
    } else if (this.inBlink && avgClosure <= 0.34) {
      this.inBlink = false;
      const dur = timestampMs - this.blinkStartMs;
      if (dur >= 50 && dur <= 1200) {
        this.blinkTimestamps.push(timestampMs);
        this.blinkDurationsMs.push(dur);
        if (this.blinkDurationsMs.length > 25) {
          this.blinkDurationsMs.shift();
        }
      }
    }

    const blinkCutoff = timestampMs - 60_000;
    while (
      this.blinkTimestamps.length > 0 &&
      this.blinkTimestamps[0] < blinkCutoff
    ) {
      this.blinkTimestamps.shift();
    }

    const activeWindowSec =
      this.eyelidHistory.length >= 2
        ? Math.max(
            8,
            Math.min(
              60,
              (timestampMs - this.eyelidHistory[0].timestamp) / 1000
            )
          )
        : 10;
    const blinkRate = (this.blinkTimestamps.length / activeWindowSec) * 60;

    const avgBlinkDurationMs =
      this.blinkDurationsMs.length > 0
        ? this.blinkDurationsMs.reduce((a, b) => a + b, 0) /
          this.blinkDurationsMs.length
        : 140;

    // Head pose pitch/yaw from transformation matrix (or landmark geometry fallback)
    const { pitchDeg, yawDeg } = extractHeadPose(
      result.facialTransformationMatrixes?.[0]?.data,
      landmarks
    );

    const gazeHoriz =
      (blendMap.get("eyeLookInLeft") ?? 0) -
      (blendMap.get("eyeLookOutLeft") ?? 0);
    const gazeVert =
      (blendMap.get("eyeLookUpLeft") ?? 0) -
      (blendMap.get("eyeLookDownLeft") ?? 0);
    const gazeOffset = Math.hypot(gazeHoriz, gazeVert);

    this.poseHistory.push({ timestamp: timestampMs, pitchDeg, yawDeg, gazeOffset });
    const poseCutoff = timestampMs - 10_000;
    while (
      this.poseHistory.length > 0 &&
      this.poseHistory[0].timestamp < poseCutoff
    ) {
      this.poseHistory.shift();
    }

    const gazeVariance = computePoseInstability(this.poseHistory);

    // Head posture & screen-slump drift (nose-bridge Y & yaw-compensated inter-ocular scale)
    const noseBridge = landmarks[6];
    const glabella = landmarks[168];
    const leftOuterEye = landmarks[33];
    const rightOuterEye = landmarks[263];
    const currNoseY = 0.5 * (noseBridge.y + glabella.y);
    const rawInterOcular = Math.hypot(
      leftOuterEye.x - rightOuterEye.x,
      leftOuterEye.y - rightOuterEye.y
    );
    const yawCos = Math.max(0.65, Math.cos((yawDeg * Math.PI) / 180));
    const currScale = Math.max(0.02, rawInterOcular / yawCos);

    this.latestNoseY = currNoseY;
    this.latestScale = currScale;

    if (this.baselineNoseY === null && Math.abs(yawDeg) < 20) {
      this.baselineSamples.push({ noseY: currNoseY, scale: currScale });
      if (this.baselineSamples.length >= 25) {
        const sumN = this.baselineSamples.reduce((a, b) => a + b.noseY, 0);
        const sumS = this.baselineSamples.reduce((a, b) => a + b.scale, 0);
        this.baselineNoseY = sumN / this.baselineSamples.length;
        this.baselineScale = sumS / this.baselineSamples.length;
      }
    }

    let forwardSlumpPct = 0;
    let verticalDropPct = 0;
    let postureScore = 100;
    if (this.baselineNoseY !== null && this.baselineScale !== null) {
      forwardSlumpPct =
        ((currScale - this.baselineScale) / this.baselineScale) * 100;
      verticalDropPct = (currNoseY - this.baselineNoseY) * 100;
      const tiltPenalty = Math.max(0, -pitchDeg - 6) * 1.4;
      const slumpPenalty =
        Math.max(0, forwardSlumpPct - 6) * 1.3 +
        Math.max(0, verticalDropPct - 3.5) * 2.2 +
        tiltPenalty;
      postureScore = Math.round(Math.max(0, Math.min(100, 100 - slumpPenalty)));
    }

    return {
      blinkRate: Number(blinkRate.toFixed(1)),
      perclos: Number(perclos.toFixed(1)),
      gazeVariance: Number(gazeVariance.toFixed(2)),
      avgBlinkDurationMs: Math.round(avgBlinkDurationMs),
      earLeft: Number((1 - blinkLeft).toFixed(2)),
      earRight: Number((1 - blinkRight).toFixed(2)),
      isBlinking: this.inBlink,
      headPitchDeg: Number(pitchDeg.toFixed(1)),
      headYawDeg: Number(yawDeg.toFixed(1)),
      skinPixelRatio: 1,
      ambientLuma: 128,
      isLowLight: false,
      postureScore,
      forwardSlumpPct: Number(forwardSlumpPct.toFixed(1)),
      verticalDropPct: Number(verticalDropPct.toFixed(1)),
      isSlumping: postureScore < 65,
      postureCalibrated: this.baselineNoseY !== null,
      faceDetected: true,
      headMotionVelocity: Number(this.lastHeadMotionVelocity.toFixed(2)),
      motionArtifact,
    };
  }
}

function extractHeadPose(
  matrixData: number[] | Float32Array | undefined,
  landmarks: NormalizedLandmark[]
): { pitchDeg: number; yawDeg: number } {
  if (matrixData && matrixData.length >= 16) {
    // Column-major 4x4 transformation matrix from MediaPipe
    const r00 = matrixData[0];
    const r10 = matrixData[1];
    const r20 = matrixData[2];
    const r21 = matrixData[6];
    const r22 = matrixData[10];
    const sy = Math.hypot(r00, r10);
    const yawRad = Math.atan2(-r20, sy);
    const pitchRad = Math.atan2(r21, r22);
    return {
      pitchDeg: (pitchRad * 180) / Math.PI,
      yawDeg: (yawRad * 180) / Math.PI,
    };
  }

  // Fallback using nose tip (1), left cheek (234), right cheek (454), forehead (10), chin (152)
  const nose = landmarks[1];
  const left = landmarks[234];
  const right = landmarks[454];
  const top = landmarks[10];
  const chin = landmarks[152];
  const faceW = Math.max(0.01, right.x - left.x);
  const faceH = Math.max(0.01, chin.y - top.y);
  const yawDeg = ((nose.x - 0.5 * (left.x + right.x)) / faceW) * 65;
  const pitchDeg = ((nose.y - 0.5 * (top.y + chin.y)) / faceH) * 55;
  return { pitchDeg, yawDeg };
}

function computePoseInstability(history: readonly PoseSample[]): number {
  if (history.length < 5) return 0.1;
  let meanP = 0;
  let meanY = 0;
  let meanG = 0;
  for (const s of history) {
    meanP += s.pitchDeg;
    meanY += s.yawDeg;
    meanG += s.gazeOffset;
  }
  meanP /= history.length;
  meanY /= history.length;
  meanG /= history.length;

  let varP = 0;
  let varY = 0;
  let varG = 0;
  for (const s of history) {
    varP += (s.pitchDeg - meanP) ** 2;
    varY += (s.yawDeg - meanY) ** 2;
    varG += (s.gazeOffset - meanG) ** 2;
  }
  const stdP = Math.sqrt(varP / history.length);
  const stdY = Math.sqrt(varY / history.length);
  const stdG = Math.sqrt(varG / history.length);

  // Normalize combined angular & gaze jitter into [0, 1]
  const combined = (stdP + stdY) / 14 + stdG * 1.4;
  return Math.max(0, Math.min(1, combined));
}

/**
 * Pre-enhances dim webcam frames on an offscreen canvas ONLY for MediaPipe landmarking,
 * leaving raw linear video pixels untouched for rPPG hemoglobin sampling.
 */
export class LowLightEnhancer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width = 320;
  private height = 240;

  constructor(width = 320, height = 240) {
    this.width = width;
    this.height = height;
    this.canvas = document.createElement("canvas");
    this.canvas.width = width;
    this.canvas.height = height;
    const ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Unable to initialize low-light enhancement canvas");
    this.ctx = ctx;
  }

  prepareDetectionInput(video: HTMLVideoElement): {
    source: HTMLVideoElement | HTMLCanvasElement;
    ambientLuma: number;
    isLowLight: boolean;
  } {
    const w = this.width;
    const h = this.height;
    this.ctx.drawImage(video, 0, 0, w, h);

    const imgData = this.ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Fast strided luma estimation (every 4th pixel)
    let lumaSum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 16) {
      lumaSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      count++;
    }
    const ambientLuma = count > 0 ? lumaSum / count : 128;
    const isLowLight = ambientLuma < 58;

    // If lighting is adequate, pass raw video directly to MediaPipe
    if (ambientLuma >= 85) {
      return {
        source: video,
        ambientLuma: Math.round(ambientLuma),
        isLowLight: false,
      };
    }

    // Build gamma-lift + stretch LUT for dim faces so MediaPipe keeps lock in dark rooms
    const gain = Math.min(2.6, 105 / Math.max(14, ambientLuma));
    const invGamma = 1 / 2.15;
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      const lifted = Math.pow(v / 255, invGamma) * 255;
      lut[v] = Math.min(255, Math.round(lifted * Math.min(1.55, 0.8 + gain * 0.28)));
    }

    for (let i = 0; i < data.length; i += 4) {
      data[i] = lut[data[i]];
      data[i + 1] = lut[data[i + 1]];
      data[i + 2] = lut[data[i + 2]];
    }
    this.ctx.putImageData(imgData, 0, 0);

    return {
      source: this.canvas,
      ambientLuma: Math.round(ambientLuma),
      isLowLight,
    };
  }
}

/**
 * Offscreen ROI RGB sampler with adaptive YCbCr skin-pixel filtering.
 * Uses full 640x480 resolution by default to maximize spatial averaging (4x pixels = 2x SNR)
 * and prevent 8-bit quantization noise in dim study environments.
 */
export class SkinRoiExtractor {
  private frameCanvas: HTMLCanvasElement;
  private frameCtx: CanvasRenderingContext2D;
  private maskCanvas: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D;
  private width = 640;
  private height = 480;

  constructor(width = 640, height = 480) {
    this.width = width;
    this.height = height;

    this.frameCanvas = document.createElement("canvas");
    this.frameCanvas.width = width;
    this.frameCanvas.height = height;
    const fCtx = this.frameCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    if (!fCtx) throw new Error("Unable to initialize 2D frame canvas");
    this.frameCtx = fCtx;

    this.maskCanvas = document.createElement("canvas");
    this.maskCanvas.width = width;
    this.maskCanvas.height = height;
    const mCtx = this.maskCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    if (!mCtx) throw new Error("Unable to initialize 2D mask canvas");
    this.maskCtx = mCtx;
  }

  extractMeanRgb(
    video: HTMLVideoElement,
    landmarks: readonly NormalizedLandmark[],
    timestampMs: number,
    headYawDeg = 0
  ): {
    sample: RgbSample | null;
    skinPixelRatio: number;
    roiLuma: number;
    roiWeights: RoiVisibilityWeights;
  } {
    const w = this.width;
    const h = this.height;
    const emptyWeights: RoiVisibilityWeights = {
      forehead: 0,
      leftCheek: 0,
      rightCheek: 0,
    };

    this.frameCtx.drawImage(video, 0, 0, w, h);

    const foreheadGeom = buildInsetPolygon(FOREHEAD_ROI_INDICES, landmarks, w, h, 0.88);
    const leftGeom = buildInsetPolygon(LEFT_CHEEK_ROI_INDICES, landmarks, w, h, 0.88);
    const rightGeom = buildInsetPolygon(RIGHT_CHEEK_ROI_INDICES, landmarks, w, h, 0.88);

    // Relative cheek projected-area & head-yaw gating to reject foreshortened/occluded far cheeks
    const maxCheekArea = Math.max(1, leftGeom.area, rightGeom.area);
    const leftAreaRatio = leftGeom.area / maxCheekArea;
    const rightAreaRatio = rightGeom.area / maxCheekArea;

    const minAreaPx = 160;
    let foreheadVis = foreheadGeom.area >= minAreaPx ? Math.min(1, foreheadGeom.area / 1200) : 0;
    let leftVis =
      leftGeom.area >= minAreaPx && leftAreaRatio >= 0.44
        ? Math.min(1, leftGeom.area / 800) * leftAreaRatio
        : 0;
    let rightVis =
      rightGeom.area >= minAreaPx && rightAreaRatio >= 0.44
        ? Math.min(1, rightGeom.area / 800) * rightAreaRatio
        : 0;

    // Smooth yaw attenuation when turned sharply (>18 deg)
    if (Math.abs(headYawDeg) > 18) {
      const yawAtten = Math.max(0.15, 1 - (Math.abs(headYawDeg) - 18) / 38);
      if (leftGeom.area < rightGeom.area) leftVis *= yawAtten;
      else if (rightGeom.area < leftGeom.area) rightVis *= yawAtten;
    }

    // Ensure at least forehead or dominant cheek remains active if face is visible
    if (foreheadVis === 0 && leftVis === 0 && rightVis === 0) {
      foreheadVis = foreheadGeom.area > 60 ? 0.5 : 0;
    }

    const foreheadPatch = this.samplePolygonPatch(foreheadGeom.points, foreheadVis);
    const leftPatch = this.samplePolygonPatch(leftGeom.points, leftVis);
    const rightPatch = this.samplePolygonPatch(rightGeom.points, rightVis);

    const patches = [foreheadPatch, leftPatch, rightPatch].filter(
      (p): p is NonNullable<typeof p> => p !== null && p.patch.weight > 0.05
    );

    if (patches.length === 0) {
      return {
        sample: null,
        skinPixelRatio: 0,
        roiLuma: 0,
        roiWeights: emptyWeights,
      };
    }

    let weightSum = 0;
    let rMean = 0;
    let gMean = 0;
    let bMean = 0;
    let skinRatioSum = 0;
    let lumaSum = 0;

    for (const item of patches) {
      const wPatch = item.patch.weight * item.pixelCount;
      weightSum += wPatch;
      rMean += item.patch.r * wPatch;
      gMean += item.patch.g * wPatch;
      bMean += item.patch.b * wPatch;
      skinRatioSum += item.skinPixelRatio * wPatch;
      lumaSum += item.roiLuma * wPatch;
    }

    const roiWeights: RoiVisibilityWeights = {
      forehead: Number((foreheadPatch?.patch.weight ?? 0).toFixed(2)),
      leftCheek: Number((leftPatch?.patch.weight ?? 0).toFixed(2)),
      rightCheek: Number((rightPatch?.patch.weight ?? 0).toFixed(2)),
    };

    return {
      sample: {
        timestamp: timestampMs,
        r: rMean / weightSum,
        g: gMean / weightSum,
        b: bMean / weightSum,
        rois: {
          forehead: foreheadPatch?.patch,
          leftCheek: leftPatch?.patch,
          rightCheek: rightPatch?.patch,
        },
      },
      skinPixelRatio: Number((skinRatioSum / weightSum).toFixed(2)),
      roiLuma: Math.round(lumaSum / weightSum),
      roiWeights,
    };
  }

  private samplePolygonPatch(
    points: readonly { x: number; y: number }[],
    geomWeight: number
  ): {
    patch: RoiRgbPatch;
    pixelCount: number;
    skinPixelRatio: number;
    roiLuma: number;
  } | null {
    if (geomWeight <= 0.05 || points.length < 3) return null;
    const w = this.width;
    const h = this.height;

    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    for (const pt of points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }

    const x0 = Math.max(0, Math.floor(minX));
    const y0 = Math.max(0, Math.floor(minY));
    const boxW = Math.min(w - x0, Math.ceil(maxX) - x0 + 1);
    const boxH = Math.min(h - y0, Math.ceil(maxY) - y0 + 1);
    if (boxW <= 2 || boxH <= 2) return null;

    this.maskCtx.clearRect(x0, y0, boxW, boxH);
    this.maskCtx.fillStyle = "#ffffff";
    this.maskCtx.beginPath();
    points.forEach((pt, idx) => {
      if (idx === 0) this.maskCtx.moveTo(pt.x, pt.y);
      else this.maskCtx.lineTo(pt.x, pt.y);
    });
    this.maskCtx.closePath();
    this.maskCtx.fill();

    const framePixels = this.frameCtx.getImageData(x0, y0, boxW, boxH).data;
    const maskPixels = this.maskCtx.getImageData(x0, y0, boxW, boxH).data;

    let roiPixelCount = 0;
    let skinPixelCount = 0;
    let skinR = 0;
    let skinG = 0;
    let skinB = 0;
    let allR = 0;
    let allG = 0;
    let allB = 0;
    let lumaSum = 0;

    for (let i = 0; i < framePixels.length; i += 4) {
      if (maskPixels[i + 3] < 128) continue;

      const r = framePixels[i];
      const g = framePixels[i + 1];
      const b = framePixels[i + 2];

      roiPixelCount++;
      allR += r;
      allG += g;
      allB += b;

      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      lumaSum += y;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

      if (y > 10 && cb >= 66 && cb <= 142 && cr >= 124 && cr <= 180) {
        skinPixelCount++;
        skinR += r;
        skinG += g;
        skinB += b;
      }
    }

    if (roiPixelCount < 35) return null;

    const roiLuma = lumaSum / roiPixelCount;
    const skinPixelRatio = skinPixelCount / roiPixelCount;
    const useSkinFiltered =
      roiLuma >= 50 && skinPixelCount >= Math.max(30, roiPixelCount * 0.25);

    const rAvg = useSkinFiltered ? skinR / skinPixelCount : allR / roiPixelCount;
    const gAvg = useSkinFiltered ? skinG / skinPixelCount : allG / roiPixelCount;
    const bAvg = useSkinFiltered ? skinB / skinPixelCount : allB / roiPixelCount;
    const effectiveWeight =
      geomWeight * (roiLuma < 50 ? 1 : 0.45 + 0.55 * skinPixelRatio);

    return {
      patch: {
        r: rAvg,
        g: gAvg,
        b: bAvg,
        weight: Math.max(0, Math.min(1, effectiveWeight)),
      },
      pixelCount: useSkinFiltered ? skinPixelCount : roiPixelCount,
      skinPixelRatio,
      roiLuma,
    };
  }
}

function buildInsetPolygon(
  indices: readonly number[],
  landmarks: readonly NormalizedLandmark[],
  w: number,
  h: number,
  insetScale: number
): { points: { x: number; y: number }[]; area: number } {
  let cx = 0;
  let cy = 0;
  const raw = indices.map((idx) => {
    const pt = landmarks[idx];
    const x = Math.max(0, Math.min(w - 1, pt.x * w));
    const y = Math.max(0, Math.min(h - 1, pt.y * h));
    cx += x;
    cy += y;
    return { x, y };
  });
  cx /= raw.length;
  cy /= raw.length;

  const points = raw.map((p) => ({
    x: cx + (p.x - cx) * insetScale,
    y: cy + (p.y - cy) * insetScale,
  }));

  // 2D shoelace projected area
  let area2 = 0;
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    area2 += p1.x * p2.y - p2.x * p1.y;
  }
  return { points, area: Math.abs(area2) * 0.5 };
}

/**
 * Draws a crisp clinical AR overlay on the mirrored/unmirrored display canvas:
 * face oval wireframe, translucent forehead & malar cheek rPPG sampling zones,
 * and eye blink/gaze reticles.
 */
export function drawArOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  landmarks: readonly NormalizedLandmark[] | null,
  ocular: OcularMetrics,
  signalQuality: "POOR" | "CALIBRATING" | "LOCKED",
  mirrored = true,
  roiWeights?: RoiVisibilityWeights
): void {
  ctx.clearRect(0, 0, width, height);
  if (!landmarks || landmarks.length < 468) return;

  const mapX = (nx: number) => (mirrored ? (1 - nx) * width : nx * width);
  const mapY = (ny: number) => ny * height;

  const accentColor =
    signalQuality === "LOCKED"
      ? "rgba(16, 185, 129, 0.85)"
      : signalQuality === "CALIBRATING"
        ? "rgba(56, 189, 248, 0.85)"
        : "rgba(245, 158, 11, 0.85)";

  const fillColor =
    signalQuality === "LOCKED"
      ? "rgba(16, 185, 129, 0.16)"
      : signalQuality === "CALIBRATING"
        ? "rgba(56, 189, 248, 0.15)"
        : "rgba(245, 158, 11, 0.15)";

  ctx.save();

  // Subtle face contour wireframe
  ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  FACE_OVAL_INDICES.forEach((idx, i) => {
    const pt = landmarks[idx];
    if (i === 0) ctx.moveTo(mapX(pt.x), mapY(pt.y));
    else ctx.lineTo(mapX(pt.x), mapY(pt.y));
  });
  ctx.closePath();
  ctx.stroke();

  // Highlight active rPPG sampling polygons (Forehead + Left/Right Malar Cheeks)
  const roiPolys = [
    {
      indices: FOREHEAD_ROI_INDICES,
      label: "ROI-1 FOREHEAD",
      weight: roiWeights?.forehead ?? 1,
    },
    {
      indices: LEFT_CHEEK_ROI_INDICES,
      label: "ROI-2 MALAR",
      weight: roiWeights?.leftCheek ?? 1,
    },
    {
      indices: RIGHT_CHEEK_ROI_INDICES,
      label: "ROI-3 MALAR",
      weight: roiWeights?.rightCheek ?? 1,
    },
  ];

  for (const poly of roiPolys) {
    const active = poly.weight >= 0.18;
    ctx.beginPath();
    let cx = 0;
    let cy = 0;
    poly.indices.forEach((idx, i) => {
      const x = mapX(landmarks[idx].x);
      const y = mapY(landmarks[idx].y);
      cx += x;
      cy += y;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.setLineDash(active ? [] : [4, 4]);
    ctx.fillStyle = active ? fillColor : "rgba(148, 163, 184, 0.04)";
    ctx.fill();
    ctx.strokeStyle = active ? accentColor : "rgba(148, 163, 184, 0.28)";
    ctx.lineWidth = active ? 1.5 : 1;
    ctx.stroke();
    ctx.setLineDash([]);

    if (active) {
      ctx.fillStyle = accentColor;
      for (let i = 0; i < poly.indices.length; i += 3) {
        const pt = landmarks[poly.indices[i]];
        ctx.beginPath();
        ctx.arc(mapX(pt.x), mapY(pt.y), 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    cx /= poly.indices.length;
    cy /= poly.indices.length;
    ctx.font = "600 9px ui-monospace, SFMono-Regular, monospace";
    ctx.fillStyle = active
      ? "rgba(226, 232, 240, 0.88)"
      : "rgba(148, 163, 184, 0.45)";
    ctx.textAlign = "center";
    ctx.fillText(active ? poly.label : `${poly.label} (OFF-ANGLE)`, cx, cy + 3);
  }

  // Eye tracking contours (highlight amber when blinking)
  const eyeColor = ocular.isBlinking
    ? "rgba(251, 191, 36, 0.95)"
    : "rgba(56, 189, 248, 0.75)";
  ctx.strokeStyle = eyeColor;
  ctx.lineWidth = 1.3;

  for (const eye of [LEFT_EYE_INDICES, RIGHT_EYE_INDICES]) {
    ctx.beginPath();
    eye.forEach((idx, i) => {
      const pt = landmarks[idx];
      if (i === 0) ctx.moveTo(mapX(pt.x), mapY(pt.y));
      else ctx.lineTo(mapX(pt.x), mapY(pt.y));
    });
    ctx.closePath();
    ctx.stroke();
  }

  ctx.restore();
}
