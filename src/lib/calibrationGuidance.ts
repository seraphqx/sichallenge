/**
 * Converts local camera and signal-gate diagnostics into practical calibration
 * guidance; inputs are transient in-memory measurements and no data is sent.
 */
import type { SignalGateResult } from "@/lib/dsp";
import type { OcularMetrics } from "@/types/neuropulse";

export interface CalibrationGuidance {
  message: string;
  enableScreenFillLight: boolean;
  canCollectSample: boolean;
}

export function getCalibrationGuidance(
  gate: SignalGateResult,
  ocular: Pick<
    OcularMetrics,
    | "faceDetected"
    | "faceWidthRatio"
    | "headYawDeg"
    | "motionArtifact"
    | "ambientLuma"
    | "roiLuma"
  >,
  frameRateHz: number,
  screenFillLightEnabled: boolean,
  frameAgeMs = 0
): CalibrationGuidance {
  if (frameAgeMs > 1500) {
    return {
      message: Number.isFinite(frameAgeMs)
        ? `No new camera frame for ${(frameAgeMs / 1000).toFixed(1)} seconds. Keep this tab visible, close other camera apps, and check that the camera is still connected.`
        : "No camera frame has arrived yet. Keep this tab visible, close other camera apps, and check that the camera is still connected.",
      enableScreenFillLight: false,
      canCollectSample: false,
    };
  }

  if (!ocular.faceDetected) {
    return {
      message: ocular.ambientLuma < 58
        ? screenFillLightEnabled
          ? "No face is visible and the camera view is dim. Add a lamp in front of you, then center your face and uncover the lens."
          : "No face is visible and the camera view is dim. Screen fill has been enabled; center your face in the frame and uncover the lens."
        : "No face is visible to the camera. Center your face in the frame and uncover the lens.",
      enableScreenFillLight:
        ocular.ambientLuma < 58 && !screenFillLightEnabled,
      canCollectSample: false,
    };
  }

  if (ocular.faceWidthRatio !== undefined && ocular.faceWidthRatio < 0.2) {
    return {
      message:
        "Your face is too small in frame. Move the computer or camera closer until your face fills about one-third of the preview.",
      enableScreenFillLight: false,
      canCollectSample: false,
    };
  }

  if (ocular.faceWidthRatio !== undefined && ocular.faceWidthRatio > 0.68) {
    return {
      message:
        "Your face is too close or partly cropped. Move the computer or camera farther away until your whole face is visible.",
      enableScreenFillLight: false,
      canCollectSample: false,
    };
  }

  if (Math.abs(ocular.headYawDeg) > 25) {
    return {
      message:
        "Your face is turned away. Turn your head toward the camera and keep both cheeks visible.",
      enableScreenFillLight: false,
      canCollectSample: false,
    };
  }

  if (ocular.motionArtifact || /stabilizing|hold still/i.test(gate.reason)) {
    return {
      message:
        "Head or camera movement is disrupting the pulse trace. Face forward, pause talking, and rest the computer on a stable surface.",
      enableScreenFillLight: false,
      canCollectSample: false,
    };
  }

  if (ocular.ambientLuma < 58 || /low light/i.test(gate.reason)) {
    return {
      message: screenFillLightEnabled
        ? "Frame-corner lighting is still dim with screen fill on. Add a steady lamp in front of you if the pulse remains noisy."
        : "Frame-corner lighting is dim. Screen fill has been enabled; add a steady lamp in front of you if the pulse remains noisy.",
      enableScreenFillLight: !screenFillLightEnabled,
      canCollectSample: gate.passed,
    };
  }

  if (
    !gate.passed &&
    ocular.roiLuma !== undefined &&
    ocular.roiLuma < 50
  ) {
    return {
      message: screenFillLightEnabled
        ? "The face ROI has very low reflected light, so the pulse is hard to distinguish from sensor noise. Screen fill is on; add a steady light in front of you if possible."
        : "The face ROI has very low reflected light, so the pulse is hard to distinguish from sensor noise. Screen fill has been enabled; add a steady light in front of you if possible.",
      enableScreenFillLight: !screenFillLightEnabled,
      canCollectSample: false,
    };
  }

  if (ocular.ambientLuma > 180 || /bright/i.test(gate.reason)) {
    return {
      message:
        "Frame corners are very bright. Check that the face itself is not washed out; move away from direct sun if facial pixels are clipped.",
      enableScreenFillLight: false,
      canCollectSample: gate.passed,
    };
  }

  if (frameRateHz > 0 && frameRateHz < 12) {
    return {
      message:
        `Camera is delivering only ${frameRateHz.toFixed(0)} frames/sec. Keep this tab visible, close video-call or CPU-heavy tabs, and stabilize the camera.`,
      enableScreenFillLight: false,
      canCollectSample: false,
    };
  }

  if (/snr|spectral|confidence/i.test(gate.reason)) {
    return {
      message:
        "The face is visible but the pulse pattern is too noisy to trust. Sit still, face the camera, and use steady front lighting for several seconds.",
      enableScreenFillLight: false,
      canCollectSample: false,
    };
  }

  if (/dsp quality.*poor/i.test(gate.reason)) {
    return {
      message:
        "The pulse trace is unstable. Keep your head still, move the camera to a steady surface, and avoid flickering or backlighting.",
      enableScreenFillLight: false,
      canCollectSample: false,
    };
  }

  if (!gate.passed) {
    return {
      message: `${gate.reason}. Keep your face centered and still while the camera rebuilds a clean pulse window.`,
      enableScreenFillLight: false,
      canCollectSample: false,
    };
  }

  return {
    message:
      "Signal is usable. Sit comfortably, breathe normally, and keep a steady position while samples are collected.",
    enableScreenFillLight: false,
    canCollectSample: true,
  };
}
