# NeuroPulse: A Private, Adaptive Study and Wellness Companion

**Presidential AI/SI Challenge — Trailblazer Track**  
**Team:** [Add official team name]  
**School:** [Add school]  
**Team members:** [Add names and approved roles]  
**Submission date:** [Add date]

> **Submission note:** This is a project-grounded draft. Replace bracketed team/school details and the Learning Achievements table with verified information. No participant study, clinical validation, real-world MAE, or demographic performance result is present in the project records; do not add one unless the team has collected and analyzed it.

## 1. Summary

NeuroPulse is a browser-based study companion designed to help students notice when they may need a small study reset and get an optional first-step hint when they are stuck. It combines a study timer and wellness tools with an experimental webcam pulse-estimation pipeline and an optional screen-reading tutor. The goal is not to diagnose stress or measure a student’s ability. It is to make supportive study guidance more immediate, understandable, and privacy-conscious.

The challenge matters because students can struggle to recognize when to pause or how to restart a difficult task, while webcam-based physiological tools can be unreliable under changing light, movement, camera conditions, and across skin tones. Research reports demographic underrepresentation in public rPPG datasets and performance differences across studied skin-tone groups [4–6]. NeuroPulse therefore treats signal quality and uncertainty as central design concerns rather than promising a specific accuracy.

The system uses remote photoplethysmography (rPPG) signal processing, facial landmarks, a small TensorFlow.js classifier, and—only if the user opts in—an in-browser WebGPU language model. A student can explicitly share a homework tab for local OCR. When the same screen content persists and a quality-gated high-strain estimate is present, the prototype can offer a Socratic first step, a short breathing guide, or a locally saved flashcard. The student can dismiss every prompt.

The distinctive contribution is the integration of study support, uncertainty-aware physiological cues, local OCR, and optional local AI in one student-controlled workflow—not a claim that NeuroPulse invented rPPG or is the first such product. Its most important lesson is that SI can help organize and explain information, but a model output is not automatically true, fair, or medically meaningful. Testing, disclosure, user control, and honest limits are part of the solution.

## 2. The Objective

### Motivation and opportunity

Students often work through long study sessions without a structured cue to pause, reflect, or approach a difficult question differently. A conventional timer can encourage regular breaks, but it does not respond to the student’s context. A wellness application that relies on physiological signals could be more adaptive, but it also risks producing misleading readings or overconfident labels if it ignores signal quality.

NeuroPulse explores whether a low-cost webcam can provide a tentative pulse-related cue while keeping image processing in the browser. It then connects that cue to non-diagnostic, optional study supports: a focus timer, a breathing or eye-rest exercise, a local rule-based coach, and a screen-aware Socratic hint. The student remains responsible for deciding whether any suggestion is useful.

### Who may benefit

The intended users are students who want help structuring study time, restarting a difficult task, or choosing an optional short reset. Teachers and families may find the project useful as a demonstration of responsible AI/SI design, but the prototype is not a student-monitoring or classroom-surveillance system. It should not be used to grade, discipline, rank, or make decisions about students.

### Evidence for the need

Remote PPG research shows that pulse-related signals can be estimated from ordinary camera video, but the method depends on subtle color changes and is vulnerable to motion, illumination, exposure, and other recording conditions [1–3]. A meta-analysis found that performance differed by skin tone in the datasets it examined, with especially pronounced issues for the darkest studied category [4]. The MMPD dataset was created to include more variation in skin tone, lighting, and motion; it contains recordings from 33 participants and is a resource for evaluation, not proof that any new system is equitable [5]. A 2025 review of 100 rPPG studies also found demographic representation gaps in public datasets [6]. Research specifically examining low illumination and elevated heart rates further supports treating these as challenging conditions [7].

These findings justify a careful, equity-focused prototype and a stronger validation plan. They do **not** establish NeuroPulse’s accuracy or prove that its signal quality is equal across people or environments.

## 3. The Solution

### What the prototype does

1. **Estimates and gates a camera pulse signal.** The app uses facial landmarks to define geometric forehead and cheek regions, rather than rejecting pixels based on a fixed skin-color threshold. It compares POS, CHROM, and normalized green-channel signal candidates, filters the signal in an exploratory heart-rate band, and estimates a dominant frequency. It weights available regions using visibility and signal-to-noise measures and pauses or stabilizes updates when motion or signal quality is poor [2, 3].
2. **Communicates uncertainty.** The displayed signal-quality score combines spectral signal-to-noise ratio and a spectral quality measure. It is an uncalibrated engineering score—not the probability that a heart-rate value is correct. The app can pause interpretation when quality checks fail. It does not infer a person’s skin tone.
3. **Uses a tentative personal baseline and local features.** After a resting calibration, local features such as estimated pulse, RMSSD, blink patterns, and gaze variability inform an exploratory TensorFlow.js classifier. The shipped classifier has illustrative, hand-set weights; it was not trained on student data and has not been clinically or demographically validated. The resulting “cognitive strain” value is an experimental index, not a stress diagnosis.
4. **Adds a user-initiated study screen reader.** The student chooses a tab or window through the browser’s screen-share permission picker. Tesseract.js reads a downsampled frame locally every five seconds, and a text-similarity heuristic tracks how long the visible content has remained largely unchanged. Screen sharing captures no audio and can be stopped at any time.
5. **Offers an optional on-device tutor.** If the student chooses to download and load it, WebLLM runs a small Qwen instruction model in the browser using WebGPU. The model is asked for only a first step, not a complete homework answer. If WebGPU or the model is unavailable, the tutor uses a simple local rule-based hint instead. The model weights are fetched from Hugging Face and cached in IndexedDB; OCR text, prompts, and biometrics are not sent to that host.
6. **Keeps study actions voluntary.** The prototype can offer a 60-second paced-breathing overlay after a sustained, quality-gated high-strain estimate, and a hint after the same screen has remained for more than 45 seconds with a high-strain estimate. The current high-strain trigger uses a score of at least 60 plus a stress/fatigue state; that cutoff is an unvalidated product heuristic. A clearly labeled synthetic debug control tests the interaction without representing a measured biometric result. Flashcards store question-and-answer content in localStorage and have individual and clear-all deletion controls.

### Why this approach

A timer alone cannot consider a student’s chosen context. A remote LLM may provide a useful hint but would require sending task text to an external service. A single-channel or single-region rPPG approach can be more vulnerable to local occlusion or lighting. NeuroPulse instead combines familiar study tools with experimental, locally processed cues, optional local tutoring, multiple signal candidates, explicit quality gates, and clear disclosures.

The advantage of SI is not that it can determine a student’s inner state with certainty. Its potential value is to help process a noisy signal, organize screen text, and offer a timely, low-pressure next action. Human judgment stays primary: the student can ignore the estimate, stop capture, dismiss the prompt, or take a break without any biometric reading.

### What is creative—and what is not claimed

The creative element is a closed-loop study workflow: screen content that appears unchanged can be combined with a cautious, quality-gated cue to offer a small Socratic prompt or reset, all inside a browser-centered design. POS, CHROM, FFT signal analysis, OCR, and WebGPU inference are established techniques or tools. NeuroPulse does not claim a new biomedical algorithm, a trained student model, a medical device, or a validated improvement in study performance.

## 4. Safety

Safety and data handling are addressed in both the interface and implementation:

- Webcam and screen capture require a user action and browser permission. Screen capture has a visible stop control; audio is not requested.
- Face frames and screen frames are processed in the browser. OCR worker, WASM, and English language assets are served from the application’s own origin. Screen text is cleared when capture stops.
- The optional model is not loaded automatically. Its files are downloaded only after the user opts in. Prompts and generation remain in the browser; the model host receives model-file requests, not user content.
- Generated flashcards are the only new persistent study content. They remain in localStorage until deleted; “Clear session data” removes them and stops screen capture. The model cache has a separate deletion control.
- The interface describes measurements as estimates, labels low-quality readings, and avoids presenting the classifier as a diagnosis. No alert forces a break or claims to determine stress, anxiety, fatigue, or a medical condition.
- The synthetic test control is labeled as synthetic. It must not be used as evidence of biometric performance.
- Screen sharing can expose private material. The student should select only the homework tab/window they intend to share and inspect the OCR preview.

In a local browser smoke test, the initial page load made no cross-origin requests. OCR assets were verified as same-origin. Opting into WebLLM intentionally downloads model binaries from Hugging Face, so the prototype is **not fully offline during model setup**; users requiring zero external requests should leave the model unloaded and use the rule-based fallback. A full deployment-specific network audit remains necessary before release.

The team should follow school competition rules and obtain appropriate adult, school, and human-subjects review before collecting participant data. Participation must be voluntary, with informed consent and age-appropriate assent where required. Do not collect identifiable health or video data without a reviewed protocol.

## 5. Research Supporting the Novel Approach

The scientific basis supports cautious experimentation, not a performance claim:

- **rPPG feasibility and algorithm design:** Ambient-light imaging established the feasibility of remote pulse-related measurements [1]. POS uses a projection plane orthogonal to the skin-tone direction in normalized color space [2]; CHROM is a chrominance-based pulse extraction method [3]. Published methods explain design choices but do not validate NeuroPulse’s implementation or thresholds.
- **Equity:** Nowara et al. analyzed three datasets covering 73 people and more than 400 videos and reported performance differences by skin type, with the largest degradation for the darkest group represented in that analysis [4]. Bondarenko et al. reviewed 100 rPPG studies and documented demographic underrepresentation in public datasets [6]. These findings motivate geometric ROI selection, avoiding skin-tone rejection thresholds, and reporting subgroup performance rather than assuming fairness.
- **Evaluation resources:** MMPD includes 33 participants with Fitzpatrick categories III–VI and varied lighting and motion [5]. It is a useful candidate for a future benchmark, subject to license, protocol, and access review. It is not bundled into the app and has not been used to train or evaluate the shipped model.
- **Real-world recording conditions:** Di Lernia et al. studied webcam rPPG in online settings [8]. Acharya et al. examined low illumination and elevated heart rates [7]. These papers reinforce that camera access alone does not guarantee reliable measurements, and neither paper establishes NeuroPulse’s accuracy.

### Originality statement

The project’s originality is in the **student-centered combination and implementation choices**: local rPPG quality gating, an optional screen-share OCR workflow, a privacy-preserving local tutor, voluntary study resets, user-visible uncertainty, and deletion controls. Existing publications establish the underlying rPPG, OCR, and local-inference methods. We have not completed a market or patent search and therefore do not claim that NeuroPulse is the first product to combine these capabilities.

## 6. Learning Achievements

### What the team learned and how it tested

The project demonstrates that SI outputs require evidence and limits, not just a working interface. The team learned to separate physiological signal processing from AI classification; to distinguish model files from user prompts in privacy disclosures; and to treat a signal-quality indicator as a gate or diagnostic aid rather than a calibrated probability. The work also showed why an algorithm that does not explicitly reject darker pixels still requires demographic validation.

The repository includes **40 passing automated tests** at the latest recorded verification. Tests exercise calibration gates, signal processing on synthetic pulse fixtures, outlier rejection, multi-ROI behavior, benchmark calculations, and local tutor text/fallback parsing. Synthetic fixtures include known target pulse rates; passing them verifies specific code paths, not real-person accuracy.

**Accuracy status:** No reference-device trial dataset, participant sample, real-world MAE, calibration success rate, false-alert rate, or demographic subgroup result is recorded in the project. The benchmark panel can calculate MAE from manually entered, quality-qualified reference comparisons, but that feature is not itself evidence that a study was conducted. The local language model’s hint quality has not been systematically scored by educators or students. The team must not report a real-world accuracy percentage until it has collected and analyzed appropriate reference data.

### Member responsibilities and individual learning

The repository does not identify the team roster or document individual assignments. Complete this table with the actual team members; do not leave generic role descriptions in the final submission.

| Team member | Verified role and contribution | What this member learned | Challenge faced and how it was addressed |
|---|---|---|---|
| [Team Leader name] | [Planning, coordination, research, integration, or other verified work] | [Specific learning] | [Specific challenge and response] |
| [Member name] | [Verified technical or research contribution] | [Specific learning] | [Specific challenge and response] |
| [Member name] | [Verified design, testing, accessibility, or documentation contribution] | [Specific learning] | [Specific challenge and response] |

Describe the Team Leader’s actual support—for example, how tasks were divided, how design decisions were reviewed, and how disagreements or blockers were handled. Add or remove rows to match the real team.

## 7. Next Steps

### Three-week plan

**Week 1 — Study protocol and preparation:** Define the evaluation questions before collecting data. Obtain school/adult/human-subjects approval as required. Select a reference device with an appropriate measurement protocol, document camera and browser conditions, predefine inclusion/failure criteria, and prepare consent and data-deletion procedures. Review access and licensing for MMPD and other candidate datasets.

**Week 2 — Controlled pilot and robustness checks:** With informed consent, test across planned lighting levels, movement conditions, camera classes, and a sufficiently diverse participant group. Do not infer or assign skin tone from video; if subgroup analysis is approved, use an appropriate voluntary self-report protocol and protect that information. Record only the minimum needed. Include reference pulse measurements synchronized with video-derived estimates; separately track unavailable/low-quality readings rather than excluding them silently.

**Week 3 — Analysis, safety review, and presentation:** Report MAE and RMSE with uncertainty intervals, Bland–Altman agreement, signal availability, acquisition time, stabilization/recovery after signal loss, and false-trigger rates. Where sample size supports it, report subgroup performance separately and avoid conclusions from underpowered groups. Review screen-share consent, local-storage deletion, model-download disclosure, browser compatibility, accessibility, and network behavior. Update the paper with actual results and limitations.

### Regional competition and deployment

For a regional presentation, prepare a short, reproducible demo that separates synthetic UI testing from live readings. Explain the signal gate and show what the app does when the signal is poor. Do not use a polished demonstration as proof of accuracy.

A deployable version needs broader browser/device testing, accessible controls, memory and battery profiling, error handling for camera/share permissions, model-size and GPU-compatibility documentation, dependency/security review, and a versioned privacy/network audit. If a future deployment promises **zero external requests**, the optional WebLLM model artifacts must be packaged or provided through an approved offline distribution; the current opt-in flow downloads them from Hugging Face. Any bundled model also requires license, storage, integrity, and update review.

Demonstrating viability requires independent testing against a suitable reference device or ECG/PPG ground truth, preregistered evaluation criteria, adequate and diverse samples, calibration/failure statistics, user-centered usability research, and evidence that hints and break prompts are helpful rather than distracting. Until then, NeuroPulse should remain an educational prototype, not a wellness or medical product claim.

## 8. References and Acknowledgements

### Peer-reviewed research

1. Verkruysse W, Svaasand LO, Nelson JS. Remote plethysmographic imaging using ambient light. *Optics Express*. 2008;16(26):21434–21445. [doi:10.1364/OE.16.021434](https://doi.org/10.1364/OE.16.021434).
2. Wang W, den Brinker AC, Stuijk S, de Haan G. Algorithmic principles of remote-PPG. *IEEE Transactions on Biomedical Engineering*. 2017;64(7):1479–1491. [doi:10.1109/TBME.2016.2609282](https://doi.org/10.1109/TBME.2016.2609282).
3. de Haan G, Jeanne V. Robust pulse rate from chrominance-based rPPG. *IEEE Transactions on Biomedical Engineering*. 2013;60(10):2878–2886. [doi:10.1109/TBME.2013.2266196](https://doi.org/10.1109/TBME.2013.2266196).
4. Nowara EM, McDuff D, Veeraraghavan A. A meta-analysis of the impact of skin tone and gender on non-contact photoplethysmography measurements. *IEEE/CVF Conference on Computer Vision and Pattern Recognition Workshops*. 2020:1148–1155. [doi:10.1109/CVPRW50498.2020.00150](https://doi.org/10.1109/CVPRW50498.2020.00150).
5. Tang J, Chen K, Wang Y, et al. MMPD: Multi-Domain Mobile Video Physiology Dataset. *IEEE Engineering in Medicine and Biology Conference*. 2023. [doi:10.1109/EMBC40787.2023.10340857](https://doi.org/10.1109/EMBC40787.2023.10340857).
6. Bondarenko M, Menon C, Elgendi M. Demographic bias in public remote photoplethysmography datasets. *npj Digital Medicine*. 2025. [doi:10.1038/s41746-025-01973-9](https://doi.org/10.1038/s41746-025-01973-9).
7. Acharya B, Saakyan W, Hammer B, Drimalla H. The reliability of remote photoplethysmography under low illumination and elevated heart rates. *npj Digital Medicine*. 2025. [doi:10.1038/s41746-025-02192-y](https://doi.org/10.1038/s41746-025-02192-y).
8. Di Lernia D, et al. Remote photoplethysmography (rPPG) in the wild: Remote heart rate imaging via online webcams. *Behavior Research Methods*. 2024;56:6904–6914. [doi:10.3758/s13428-024-02398-0](https://doi.org/10.3758/s13428-024-02398-0).
9. Sabour RM, Benezeth Y, de Oliveira P, Chappé J, Yang F. UBFC-Phys: A multimodal database for psychophysiological studies of social stress. *IEEE Transactions on Affective Computing*. 2021;14(1):622–636. [doi:10.1109/TAFFC.2021.3056960](https://doi.org/10.1109/TAFFC.2021.3056960).
10. Massoz Q, Langohr T, François C, Verly JG. The ULg multimodality drowsiness database (DROZY) and examples of use. *IEEE Winter Conference on Applications of Computer Vision*. 2016. [doi:10.1109/WACV.2016.7477715](https://doi.org/10.1109/WACV.2016.7477715).

### Implementation resources

- Google AI Edge. [MediaPipe Face Landmarker for Web](https://developers.google.com/mediapipe/solutions/vision/face_landmarker/web_js).
- TensorFlow.js. [Project documentation](https://www.tensorflow.org/js).
- Tesseract.js. [Browser OCR library and documentation](https://github.com/naptha/tesseract.js).
- MLC. [WebLLM project and documentation](https://github.com/mlc-ai/web-llm).
- The application acknowledges GitHub Copilot as a planning and coding-assistance tool. [GitHub Copilot documentation](https://docs.github.com/en/copilot/about-github-copilot/what-is-github-copilot).

These papers informed method selection and risk framing. The datasets above are not bundled into the application or used to train its runtime model. The implementation resources document software dependencies, not biomedical evidence.

### Acknowledgements

We thank [name mentor/teacher/other contributor, role, and permission to acknowledge] for [specific guidance]. Add only people who actually contributed and have agreed to be named.
