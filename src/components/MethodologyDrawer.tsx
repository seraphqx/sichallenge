/**
 * Discloses NeuroPulse's local processing, model limits, and wellness framing;
 * it contains no telemetry and presents the disclosure in a client-side drawer.
 */
"use client";

import React, { useEffect } from "react";
import { X, BookOpen, Cpu, Eye, HeartPulse, ShieldCheck } from "lucide-react";

interface MethodologyDrawerProps {
  open: boolean;
  onClose: () => void;
  children?: React.ReactNode;
}

export function MethodologyDrawer({
  open,
  onClose,
  children,
}: MethodologyDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="np-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="science-modal-title"
        className="np-modal relative w-full max-w-6xl rounded-2xl p-5 sm:p-8"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-5 w-5 text-sky-400" />
            <h2 id="science-modal-title" className="text-xl font-semibold text-slate-100">
              Science, on-device AI &amp; privacy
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

        <div className="mt-5 space-y-5 text-sm leading-relaxed text-slate-300">
          <section className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              Local Video Privacy & Wellness Notice
            </div>
            <p className="mt-1.5 text-slate-300">
              Webcam frames, facial landmarks, POS signal processing, and
              TensorFlow.js inference run locally in browser memory. Video and
              facial geometry are never stored or transmitted. Screen sharing
              is separately initiated by the user; screen frames and OCR text
              are processed locally and held in page memory only, then cleared
              when sharing stops. If the optional WebGPU tutor is enabled,
              prompts are evaluated by a downloaded in-browser model. Model
              files are downloaded from the model host and cached in IndexedDB
              only after the user chooses to load it; screen text, prompts, and
              biometrics are not uploaded. Manually written and generated
              flashcards, including their review schedule, are saved in
              localStorage until the user deletes them. Study goals and
              checklists remain in page memory. Use &ldquo;Clear session
              data&rdquo; to stop capture and clear current readings, screen
              text, and saved tutor cards. The optional model cache can be
              deleted separately from the tutor panel. Downloaded reports are
              files you manage separately. This is an educational/general
              wellness prototype, not a medical diagnostic device.
            </p>
          </section>

          {children && <div className="space-y-5">{children}</div>}

          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-sky-300">
              <HeartPulse className="h-4 w-4" />
              1. POS Remote Photoplethysmography (rPPG) Optics
            </div>
            <p>
              Subtle arterial blood volume pulses alter hemoglobin light absorption
              in facial capillaries—often strongest in the green channel under
              the conditions studied by Verkruysse et al. [1]. Using MediaPipe&apos;s 478-landmark mesh, we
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
              The POS projection (Wang et al., <em>IEEE TBME</em> 2017 [2]) combines
              normalized color traces to reduce some common-mode illumination
              variation under its assumptions; it cannot fully remove motion,
              auto-exposure, or specular artifacts. A zero-phase 2nd-order
              Butterworth bandpass filter (0.75–3.0 Hz, 45–180 BPM)
              isolates the BVP waveform before a 1024-point Hann-windowed FFT
              extracts dominant BPM and Spectral Quality Index (SQI).
            </p>
            <p className="text-slate-400">
              Each rolling window now compares POS with the CHROM projection
              (de Haan &amp; Jeanne, <em>IEEE TBME</em> 2013 [3]) and a normalized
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
              that BPM is correct. The 0.75–3.0 Hz band, filter order, SNR-to-
              score mapping, and 60% interpretation gate are implementation
              heuristics, not cutoffs validated by the cited studies.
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
              2. Beat-to-Beat Variability (RMSSD) & Recovery Exercise
            </div>
            <p>
              Adaptive systolic peak detection with parabolic sub-sample timing
              refinement extracts beat-to-beat Inter-Beat Intervals (IBIs) and
              rejects isolated intervals more than 25% from their rolling local
              median. Root Mean Square of
              Successive Differences (<strong>RMSSD</strong>) isolates               rapid beat-to-beat variability; standard measurement guidance
              describes RMSSD but does not make it a standalone measure of
              stress or a diagnosis [4]. The breathing exercise
              compares a 10-second pre-break median with a post-break median
              only while the signal gate passes. Its 0–100 score is a descriptive
              within-session change, not proof that stress was reduced or that
              vagal recovery               occurred. The 30-second personal baseline is a product choice,
              not a validated short-term clinical HRV protocol.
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
                window where eyelids are estimated to be &gt;80% closed. PERCLOS
                is a research measure of prolonged eyelid closure [5]; this
                webcam approximation and its 80%/30-second settings are not
                independently validated. The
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
              probabilities), not a diagnosis. The published UBFC-Phys [6] and
              DROZY [7] datasets informed feature/method exploration only;
              they are not bundled, loaded, or used to train this runtime
              model.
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
                Nowara et al., CVPR Workshops 2020 [9]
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
                MMPD dataset (Tang et al., IEEE EMBC 2023 [8])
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
                Bondarenko et al., npj Digital Medicine 2025 [10]
              </a>{" "}
              further documents demographic underrepresentation across public
              rPPG datasets.{" "}
              <a
                href="https://doi.org/10.1038/s41746-025-02192-y"
                target="_blank"
                rel="noreferrer"
                className="text-sky-300 underline"
              >
                Acharya et al., npj Digital Medicine 2025 [11]
              </a>{" "}
              studied low illumination and elevated heart rates; the
              condition-specific results do not establish this
              prototype&apos;s accuracy.{" "}
              <a
                href="https://doi.org/10.1109/TBME.2013.2266196"
                target="_blank"
                rel="noreferrer"
                className="text-sky-300 underline"
              >
                de Haan &amp; Jeanne, IEEE TBME 2013 [3]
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
                Di Lernia et al., Behavior Research Methods 2024 [12]
              </a>{" "}
              studied webcam recordings in online settings; that work does not
              validate this implementation or establish its subgroup accuracy.
            </p>
            <p className="text-slate-400">
              <strong>AI/SI disclosure:</strong> MediaPipe FaceLandmarker [13]
              performs browser-side face landmarking; TensorFlow.js [14] runs
              the small classifier on-device; GitHub Copilot [15] was used for
              planning and coding assistance, with project changes reviewed and
              tested. The contextual coach is a deterministic, browser-side
              rule-based explanation. No remote AI inference provider is
              configured, and no physiological data is sent to a server.
            </p>
            <p className="text-slate-400">
              <strong>Screen study tutor:</strong> Tesseract.js OCR [16] runs
              with worker, WASM, and English language assets served from this
              application&apos;s own origin. Screen capture requires a user
              gesture and can be stopped at any time. The optional WebLLM
              browser runtime [17] downloads model files only after the user
              opts in; local prompts are evaluated in WebGPU and never
              transmitted. Only model files are downloaded from the Hugging
              Face model repository. OCR text is not retained after capture
              stops.
              Flashcards contain generated question-and-answer content only,
              persist locally in localStorage, and have individual and
              clear-all deletion controls. The adaptive tutor trigger requires
              a gate-passed live estimate in a stress/fatigue state with a
              strain index of at least 60; that cutoff is an unvalidated
              prototype rule, not a clinical threshold.
            </p>
          </section>

          <section aria-labelledby="science-references" className="space-y-3">
            <h3
              id="science-references"
              className="text-sm font-semibold text-slate-100"
            >
              References &amp; implementation provenance
            </h3>
            <p className="text-xs text-slate-400">
              Bracketed numbers above link claims to the sources below. Papers
              informed method selection and limitations; they do not validate
              this app or its custom thresholds. Items 13–17 document software
              and tool provenance, not biomedical evidence.
            </p>
            <ol className="list-decimal space-y-2 pl-5 text-xs text-slate-400">
              <li>
                Verkruysse W, Svaasand LO, Nelson JS. Remote plethysmographic
                imaging using ambient light. <em>Optics Express</em>.
                2008;16(26):21434–21445.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.1364/OE.16.021434" target="_blank" rel="noreferrer">
                  doi:10.1364/OE.16.021434
                </a>
                .
              </li>
              <li>
                Wang W, den Brinker AC, Stuijk S, de Haan G. Algorithmic
                principles of remote-PPG. <em>IEEE Transactions on Biomedical
                Engineering</em>. 2017;64(7):1479–1491.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.1109/TBME.2016.2609282" target="_blank" rel="noreferrer">
                  doi:10.1109/TBME.2016.2609282
                </a>
                .
              </li>
              <li>
                de Haan G, Jeanne V. Robust pulse rate from chrominance-based
                rPPG. <em>IEEE Transactions on Biomedical Engineering</em>.
                2013;60(10):2878–2886.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.1109/TBME.2013.2266196" target="_blank" rel="noreferrer">
                  doi:10.1109/TBME.2013.2266196
                </a>
                .
              </li>
              <li>
                Malik M, Bigger JT, Camm AJ, et al. Heart rate variability:
                standards of measurement, physiological interpretation, and
                clinical use. <em>European Heart Journal</em>. 1996;17(3):354–381.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.1093/oxfordjournals.eurheartj.a014868" target="_blank" rel="noreferrer">
                  doi:10.1093/oxfordjournals.eurheartj.a014868
                </a>
                .
              </li>
              <li>
                Dinges DF, Grace R. PERCLOS, a valid psychophysiological
                measure of alertness as assessed by psychomotor vigilance.
                U.S. Department of Transportation report, 1998.{" "}
                <a className="text-sky-300 underline" href="https://rosap.ntl.bts.gov/view/dot/113" target="_blank" rel="noreferrer">
                  Report record
                </a>
                .
              </li>
              <li>
                Sabour RM, Benezeth Y, de Oliveira P, Chappé J, Yang F.
                UBFC-Phys: A multimodal database for psychophysiological studies
                of social stress. <em>IEEE Transactions on Affective Computing</em>.
                2021;14(1):622–636.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.1109/TAFFC.2021.3056960" target="_blank" rel="noreferrer">
                  doi:10.1109/TAFFC.2021.3056960
                </a>
                .
              </li>
              <li>
                Massoz Q, Langohr T, François C, Verly JG. The ULg multimodality
                drowsiness database (called DROZY) and examples of use. In:
                <em> IEEE Winter Conference on Applications of Computer Vision</em>.
                2016.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.1109/WACV.2016.7477715" target="_blank" rel="noreferrer">
                  doi:10.1109/WACV.2016.7477715
                </a>
                .
              </li>
              <li>
                Tang J, Chen K, Wang Y, et al. MMPD: Multi-Domain Mobile Video
                Physiology Dataset. In: <em>IEEE Engineering in Medicine and
                Biology Conference</em>. 2023.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.1109/EMBC40787.2023.10340857" target="_blank" rel="noreferrer">
                  doi:10.1109/EMBC40787.2023.10340857
                </a>
                .
              </li>
              <li>
                Nowara EM, McDuff D, Veeraraghavan A. A meta-analysis of the
                impact of skin tone and gender on non-contact photoplethysmography
                measurements. In: <em>IEEE/CVF Conference on Computer Vision
                and Pattern Recognition Workshops</em>. 2020:1148–1155.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.1109/CVPRW50498.2020.00150" target="_blank" rel="noreferrer">
                  doi:10.1109/CVPRW50498.2020.00150
                </a>
                .
              </li>
              <li>
                Bondarenko M, Menon C, Elgendi M. Demographic bias in public
                remote photoplethysmography datasets. <em>npj Digital Medicine</em>.
                2025.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.1038/s41746-025-01973-9" target="_blank" rel="noreferrer">
                  doi:10.1038/s41746-025-01973-9
                </a>
                .
              </li>
              <li>
                Acharya B, Saakyan W, Hammer B, Drimalla H. The reliability of
                remote photoplethysmography under low illumination and elevated
                heart rates. <em>npj Digital Medicine</em>. 2025.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.1038/s41746-025-02192-y" target="_blank" rel="noreferrer">
                  doi:10.1038/s41746-025-02192-y
                </a>
                .
              </li>
              <li>
                Di Lernia D, et al. Remote photoplethysmography (rPPG) in the
                wild: Remote heart rate imaging via online webcams.
                <em> Behavior Research Methods</em>. 2024;56:6904–6914.{" "}
                <a className="text-sky-300 underline" href="https://doi.org/10.3758/s13428-024-02398-0" target="_blank" rel="noreferrer">
                  doi:10.3758/s13428-024-02398-0
                </a>
                .
              </li>
              <li>
                Google AI Edge. MediaPipe Face Landmarker for Web.{" "}
                <a className="text-sky-300 underline" href="https://developers.google.com/mediapipe/solutions/vision/face_landmarker/web_js" target="_blank" rel="noreferrer">
                  Documentation
                </a>
                .
              </li>
              <li>
                TensorFlow.js.{" "}
                <a className="text-sky-300 underline" href="https://www.tensorflow.org/js" target="_blank" rel="noreferrer">
                  Project documentation
                </a>
                .
              </li>
              <li>
                GitHub. About GitHub Copilot.{" "}
                <a className="text-sky-300 underline" href="https://docs.github.com/en/copilot/about-github-copilot/what-is-github-copilot" target="_blank" rel="noreferrer">
                  Documentation
                </a>
                .
              </li>
              <li>
                Tesseract.js. JavaScript OCR library and WebAssembly engine.
                Project documentation.{" "}
                <a className="text-sky-300 underline" href="https://github.com/naptha/tesseract.js" target="_blank" rel="noreferrer">
                  github.com/naptha/tesseract.js
                </a>
                .
              </li>
              <li>
                MLC. WebLLM: high-performance in-browser LLM inference engine.
                Project documentation.{" "}
                <a className="text-sky-300 underline" href="https://github.com/mlc-ai/web-llm" target="_blank" rel="noreferrer">
                  github.com/mlc-ai/web-llm
                </a>
                .
              </li>
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
