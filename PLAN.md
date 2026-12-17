# NeuroPulse MVP Plan

## Current workspace

This repository is already a Next.js 16, browser-first NeuroPulse prototype,
not an empty project. It includes webcam/demo modes, multi-ROI POS rPPG,
heart-rate stabilization, MediaPipe face landmarks, a TensorFlow.js classifier,
local session summaries, and break/breathing features. The next implementation
step should validate and refine these existing pieces rather than replace them
or introduce a FastAPI service.

## 1. Core architecture

- Keep the Next.js app as the UI and static asset host; run camera capture,
  face analysis, signal processing, and inference in the browser.
- On explicit Live Webcam selection and camera permission, use MediaPipe FaceLandmarker to
  locate forehead and cheek regions. Extract per-region RGB samples from frames;
  pass samples, not video, to the DSP Web Worker.
- Use the existing POS (green-containing RGB) signal extraction, filtering,
  quality checks, and pulse estimation in the worker. Keep the UI responsive
  and show signal quality/calibration instead of presenting unreliable values
  as measurements.
- Collect a 30-second resting baseline from at least 20 quality-gated samples;
  use medians for HR, RMSSD, and blink rate. Keep it in memory only. Do not
  personalize real-camera inference until calibration succeeds; synthetic demo
  signals remain explicitly identified and use reference feature centers.
- Compute ocular measures from landmarks locally. The Cognitive Strain Index
  is 100 × (stress + fatigue probabilities) from personal-baseline-centered
  model inputs; expose signed sensitivity contributions and signal-gate status.
- Trigger optional, dismissible break nudges from sustained trends/session
  duration, not a single noisy estimate. Do not frame the index as a burnout
  diagnosis.

## 2. Biometrics and SI/ML features

- Display BPM and signal quality; estimate inter-beat intervals and RMSSD as a
  rough HRV/vagal-tone proxy only when the pulse signal is usable.
- Track blink rate, PERCLOS, and gaze/head instability from face landmarks.
- Measure RMSSD before and after paced-breathing breaks from quality-locked
  10-second medians. The displayed score is 50 + 50 × relative RMSSD change,
  clamped to 0–100; 50 means no change. It is an observed signal change, not
  proof of reduced stress or clinical vagal recovery.
- The hand-set 6→12→3 TensorFlow.js baseline is not trained on this project's
  student data and has no clinical or demographic validation. Explain
  feature-group influence as model sensitivity, not causation.
- Evaluate accuracy and limitations under varied lighting, motion, camera
  quality, and skin tones. Include demo data separately from live-camera
  measurements; do not imply synthetic/demo results are real biometrics.
- Use the collapsible benchmark panel to log a user-entered reference BPM,
  estimate spectral SNR, classify measured luma bands, and report MAE only for
  gate-passing samples. Keep records in memory until page close or explicit CSV
  download; disclose that the SNR and gate thresholds are prototype values.

## 3. Privacy, safety, and challenge compliance

- No application API/backend for camera frames or biometric data. Never record
  or upload video. Keep inference in-browser; use only same-origin static app,
  WASM, and model assets. State clearly that loading the app may fetch those
  assets, but camera frames and measurements are not sent to a server.
- Keep calibration, session summaries, and benchmark rows in page memory only;
  never persist raw frames, landmarks, biometric history, or research tags.
  Exports require an explicit user download.
- Ask for camera permission only after a clear user action; provide stop/pause
  controls and usable demo mode. Show a prominent non-medical disclaimer and
  avoid diagnosis, treatment, or claims that the tool prevents burnout.
- Provide a visible AI/SI disclosure naming MediaPipe FaceLandmarker and
  TensorFlow.js, explaining what each does and where it runs; cite MediaPipe,
  TensorFlow.js, and GitHub Copilot. Disclose Copilot planning/coding
  assistance separately from the hand-set inference baseline. Session data and
  calibration remain in memory only; no server API or remote AI provider is
  used for webcam measurements or contextual coaching.
- Multi-ROI selection and POS normalization may mitigate visibility and
  common-mode illumination artifacts, but they do not prove equal accuracy
  across skin tones, cameras, or lighting. Design consented and appropriately
  governed validation before making equity claims.
- Trailblazer eligibility requires a novel approach with nationwide impact;
  treat those as claims to substantiate through community need, feasibility,
  and validation evidence—not assumptions. Plan the student-authored written
  proposal as one PDF and a publicly accessible project video no longer than
  four minutes. Keep references and acknowledgements complete.

## 4. Existing file structure and dependencies

Retain the current structure and add files only for verified gaps:

```text
src/app/                  Next.js route, layout, global styles
src/components/           Dashboard, inference/activity panels, HUD, nudges
src/lib/dsp.ts             POS, filtering, pulse/HRV, quality and stabilization
src/lib/vision.ts          Local MediaPipe setup, webcam/landmark metrics
src/lib/neuroModel.ts      TensorFlow.js baseline inference and explanations
src/lib/personalBaseline.ts 30-second sample validation and personal medians
src/lib/breathingRecovery.ts Within-session RMSSD recovery-score formula
src/lib/benchmark.ts       In-memory benchmark summary and CSV serialization
src/lib/alerts.ts          Local break alerts and audio cues
src/lib/sessionAnalytics.ts Local-only aggregate session history
src/workers/rppg.worker.ts Web Worker for RGB samples and signal processing
src/types/neuropulse.ts    Shared telemetry and UI types
src/components/SignalQualityHud.tsx     SNR, luma gate, equity caveat
src/components/ValidationBenchmarkPanel.tsx Local reference-HR benchmark UI
src/lib/__tests__/         DSP, classifier, calibration, benchmark, recovery tests
public/wasm/               Locally served MediaPipe WASM assets
public/models/             Locally served FaceLandmarker task asset
```

Current direct runtime dependencies and declared versions from `package.json`:

- `next@16.5.1`
- `react@^19.3.1`, `react-dom@^19.3.1`
- `@mediapipe/tasks-vision@^1.4.0`
- `@tensorflow/tfjs@^4.22.0`
- `lucide-react@^1.91.0`

Current development dependencies: `typescript@^5`, `@types/node@^20`,
`@types/react@^19`, `@types/react-dom@^19`, `tailwindcss@4.3.3`,
`@tailwindcss/turbopack@4.3.3`, `eslint@^10`, and
`eslint-config-next@16.5.1`. Use `package-lock.json` for resolved versions;
add no Python server, analytics SDK, or extra ML/UI package for the MVP.

No new runtime or development dependencies are required for these upgrades.

## Challenge references

- [2027 Challenge requirements](https://orise.orau.gov/si-challenge/complete-the-challenge/requirements.html)
- [Presidential SI Challenge resources](https://orise.orau.gov/si-challenge/resources/index.html)
