/**
 * Discloses NeuroPulse's local processing, model limits, and wellness framing;
 * it contains no telemetry and presents the disclosure in a client-side drawer.
 */
"use client";

import React from "react";
import { X, BookOpen, Cpu, Eye, HeartPulse, ShieldCheck } from "lucide-react";

interface MethodologyDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function MethodologyDrawer({ open, onClose }: MethodologyDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="relative h-full w-full max-w-xl overflow-y-auto border-l border-slate-800 bg-[#0b1120] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-semibold text-slate-100">
              NeuroPulse Scientific Methodology & Architecture
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close methodology drawer"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-xs leading-relaxed text-slate-300">
          <section className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              Local Video Privacy & Wellness Notice
            </div>
            <p className="mt-1.5 text-slate-300">
              Webcam frames, facial landmarks, POS signal processing, and
              TensorFlow.js inference run locally in browser memory. Video and
              facial geometry are never stored or transmitted. The contextual
              coach also uses local rules; no biometrics are sent to any AI
              provider. Session summaries, calibration values, and research
              rows are held in page memory only unless the user explicitly
              downloads an export. Loading this application can still request
              its same-origin JavaScript, WASM, and model assets. This is an
              educational/general wellness prototype, not a medical diagnostic
              device.
            </p>
          </section>

          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-sky-300">
              <HeartPulse className="h-4 w-4" />
              1. POS Remote Photoplethysmography (rPPG) Optics
            </div>
            <p>
              Subtle arterial blood volume pulses alter hemoglobin light absorption
              in facial capillaries—strongest in the green spectrum (~540 nm),
              weaker in blue and red. Using MediaPipe&apos;s 478-landmark mesh, we
              define geometric masks over the upper forehead and left/right
              malar cheeks. All pixels within those facial masks contribute to
              RGB pulse averages; fixed YCbCr thresholds are retained only as a
              diagnostic and never reject or down-weight pixels.
            </p>
            <div className="rounded-lg border border-slate-800 bg-[#060911] p-3 font-mono text-[11px] text-slate-300">
              Cₙ(t) = C(t)/μ(C) − 1 &nbsp;(l = 1.6s window)
              <br />
              S₁ = Gₙ − Bₙ &nbsp;|&nbsp; S₂ = Gₙ + Bₙ − 2Rₙ
              <br />
              P(t) = S₁ + (σ(S₁)/σ(S₂)) · S₂
            </div>
            <p className="text-slate-400">
              The POS projection (Wang et al., <em>IEEE TBME</em> 2017) combines
              normalized color traces to reduce some common-mode illumination
              variation under its assumptions; it cannot fully remove motion,
              auto-exposure, or specular artifacts. A zero-phase 2nd-order
              Butterworth bandpass filter (0.75–3.0 Hz, 45–180 BPM)
              isolates the BVP waveform before a 1024-point Hann-windowed FFT
              extracts dominant BPM and Spectral Quality Index (SQI).
            </p>
            <p className="text-slate-400">
              Each rolling window now compares POS with the CHROM projection
              (de Haan &amp; Jeanne, <em>IEEE TBME</em> 2013) and a normalized
              green-channel baseline. It selects a candidate with spectral
              support from the other methods when available; facial ROI signals
              are grouped by pulse-rate agreement and only same-method,
              rate-agreeing traces are fused. The 6 BPM agreement tolerance is
              a prototype heuristic near one 10-second Fourier bin, not a
              validated cutoff. Method/ROI agreement is shown separately and
              does not artificially raise the signal-quality score. Different
              algorithms can still share camera artifacts and none guarantees
              accuracy for an individual.
            </p>
            <p className="text-slate-400">
              <strong>Signal-quality score:</strong> Within the 0.75–3.0 Hz band,
              the dominant spectral peak is compared with the median non-neighbor
              power floor to estimate SNR in dB. The displayed 0–100 score maps
              SNR from 3 to 30 dB and combines it with SQI:
              <code> 100 × (0.75 × clamp((SNR−3)/27) + 0.25 × SQI)</code>.
              This uncalibrated score can be a stricter blocker than the 3 dB
              minimum (for example, 10.3 dB SNR and 50% SQI produce about 33%).
              When core signal checks pass, the app may show a tentative raw
              estimate and collect baseline samples below 60%; it flags them
              and pauses model interpretation. The score is not a probability
              that BPM is correct.
            </p>
            <p className="text-slate-400">
              An adaptive tracker runs locally in the signal-processing worker.
              It checks signal quality and agreement between spectral BPM and
              beat-to-beat intervals, weights each facial ROI using visibility
              and spectral SNR, and waits for a new quality lock after sudden
              landmark motion. Its session estimate stays in memory; low-quality
              windows do not replace it.
            </p>
          </section>

          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <HeartPulse className="h-4 w-4" />
              2. Polyvagal HRV (RMSSD) & 0.1 Hz Resonance Breathing
            </div>
            <p>
              Adaptive systolic peak detection with parabolic sub-sample timing
              refinement extracts beat-to-beat Inter-Beat Intervals (IBIs) and
              rejects isolated intervals more than 25% from their rolling local
              median. Root Mean Square of
              Successive Differences (<strong>RMSSD</strong>) isolates rapid
              parasympathetic-related variability and is used here only as a
              rough, non-diagnostic wellness proxy. The breathing exercise
              compares a 10-second pre-break median with a post-break median
              only while the signal gate passes. Its 0–100 score is a descriptive
              within-session change, not proof that stress was reduced or that
              vagal recovery occurred.
            </p>
          </section>

          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-amber-300">
              <Eye className="h-4 w-4" />
              3. Ocular Cognitive Load & PERCLOS Fatigue Thresholds
            </div>
            <p>
              MediaPipe <code>eyeBlinkLeft</code> / <code>eyeBlinkRight</code>{" "}
              blendshapes and 3D facial transformation matrices track:
            </p>
            <ul className="list-disc space-y-1 pl-5 text-slate-300">
              <li>
                <strong>PERCLOS:</strong> Percentage of a rolling 30-second
                window where eyelids are estimated to be &gt;80% closed. The
                prototype does not treat an industry threshold as a validated
                fatigue or drowsiness decision boundary.
              </li>
              <li>
                <strong>Blink Rate &amp; Duration:</strong> Blink patterns can
                vary with task, environment, and individual differences; this
                prototype treats them as exploratory features rather than
                specific indicators of stress or fatigue.
              </li>
              <li>
                <strong>Gaze / Head Pose Variance:</strong> Rolling pitch/yaw and
                ocular drift instability.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-purple-300">
              <Cpu className="h-4 w-4" />
              4. TensorFlow.js Neuro-Cognitive Classifier & Literature Citations
            </div>
            <p>
              A sequential <code>tf.layers</code> MLP (<code>[6] → 12 ReLU → 3
              Softmax</code>) classifies{" "}
              <code>[BPM, RMSSD, SQI, BlinkRate, PERCLOS, GazeVariance]</code>{" "}
              into exploratory <em>focused</em>, <em>load</em>, or{" "}
              <em>fatigue-like</em> states, with real-time perturbation
              sensitivity estimates.
            </p>
            <p className="text-slate-400">
              The shipped network has hand-set illustrative weights; it was not
              trained on student data and has not been clinically or
              demographically validated. A 30-second resting calibration
              re-centers HR, RMSSD, and blink-rate inputs using local medians.
              The Cognitive Strain Index is 100 × (stress + fatigue
              probabilities), not a diagnosis. UBFC-Phys and DROZY informed
              feature/method exploration only; they are not loaded or used to
              train this runtime model.
            </p>
            <p className="text-slate-400">
              <strong>Validation &amp; signal equity:</strong> The benchmark
              panel compares a user-entered reference pulse rate with the live
              estimate, reports gate-qualified MAE by lighting band, accepts an
              optional self-reported Fitzpatrick category, and exports only after
              an explicit local CSV download. Skin-tone tags remain in page
              memory/export and are not sent to the coach. Spectral SNR
              and the luma/SQI gates are prototype measures, not validated
              thresholds. Frame-corner luminance is separated from facial ROI
              reflectance so naturally lower reflected light is not by itself
              treated as poor room lighting. Multi-ROI selection and POS
              normalization can reduce some artifacts; neither establishes
              equal accuracy across skin tones or camera conditions.
              Benchmark rows remain in page memory until the page closes;
              explicit CSV downloads create a separate local copy.
            </p>
            <p className="text-slate-400">
              <strong>Evidence informing equity changes:</strong>{" "}
              <a
                href="https://openaccess.thecvf.com/content_CVPRW_2020/html/w19/Nowara_A_Meta-Analysis_of_the_Impact_of_Skin_Tone_and_Gender_CVPRW_2020_paper.html"
                target="_blank"
                rel="noreferrer"
                className="text-sky-300 underline"
              >
                Nowara et al., CVPR Workshops 2020
              </a>{" "}
              evaluated 73 people across more than 400 videos and reported
              substantially worse rPPG performance for the darkest studied
              skin category. The{" "}
              <a
                href="https://ieeexplore.ieee.org/document/10340857"
                target="_blank"
                rel="noreferrer"
                className="text-sky-300 underline"
              >
                MMPD dataset (Tang et al., IEEE EMBC 2023)
              </a>{" "}
              includes 33 participants with Fitzpatrick types III–VI across
              varied lighting and motion. These sources informed pixel-selection
              and validation design; neither dataset is bundled, transmitted, or
              used to train this browser runtime. This prototype has not been
              independently validated on MMPD or established as equally accurate
              across skin tones.{" "}
              <a
                href="https://www.nature.com/articles/s41746-025-01973-9"
                target="_blank"
                rel="noreferrer"
                className="text-sky-300 underline"
              >
                Bondarenko et al., npj Digital Medicine 2025
              </a>{" "}
              further documents demographic underrepresentation across public
              rPPG datasets.{" "}
              <a
                href="https://doi.org/10.1038/s41746-025-02192-y"
                target="_blank"
                rel="noreferrer"
                className="text-sky-300 underline"
              >
                Acharya et al., npj Digital Medicine 2025
              </a>{" "}
              evaluated 45 participants under bright/dim conditions and across
              54–141 BPM; results varied by method and rate, so those findings
              do not establish this prototype&apos;s accuracy.{" "}
              <a
                href="https://doi.org/10.1109/TBME.2013.2266196"
                target="_blank"
                rel="noreferrer"
                className="text-sky-300 underline"
              >
                de Haan &amp; Jeanne, IEEE TBME 2013
              </a>{" "}
              introduced the CHROM rPPG method; its published performance does
              not validate this implementation or its adaptive selection.
              {" "}
              <a
                href="https://doi.org/10.3758/s13428-024-02398-0"
                target="_blank"
                rel="noreferrer"
                className="text-sky-300 underline"
              >
                Di Lernia et al., Behavior Research Methods 2024
              </a>{" "}
              studied uncontrolled webcam recordings and noted that available
              demographic diversity did not support robust skin-tone subgroup
              conclusions.
            </p>
            <p className="text-slate-400">
              <strong>AI/SI disclosure:</strong> MediaPipe FaceLandmarker
              performs browser-side face landmarking; TensorFlow.js runs the
              small classifier on-device; GitHub Copilot was used for planning
              and coding assistance, with project changes reviewed and tested.
              The contextual coach is a deterministic, browser-side rule-based
              explanation. No remote AI provider is configured, and no
              physiological data is sent to a server.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sky-300">
              <li>
                <a
                  href="https://developers.google.com/mediapipe/solutions/vision/face_landmarker/web_js"
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  MediaPipe Face Landmarker for Web
                </a>
              </li>
              <li>
                <a
                  href="https://www.tensorflow.org/js"
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  TensorFlow.js
                </a>
              </li>
              <li>
                <a
                  href="https://docs.github.com/en/copilot/about-github-copilot/what-is-github-copilot"
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  GitHub Copilot
                </a>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
