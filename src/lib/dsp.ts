/**
 * Processes in-memory webcam RGB samples into rPPG, beat intervals, and quality
 * telemetry; it has no storage or network access and returns local estimates only.
 */
import type {
  DspTelemetry,
  OcularMetrics,
  RgbSample,
  SignalQualityLevel,
  SpectrumBin,
} from "@/types/neuropulse";

export const TARGET_SAMPLE_RATE_HZ = 30;
export const WINDOW_DURATION_MS = 10_000;
export const POS_WINDOW_SEC = 1.6;
export const BANDPASS_LOW_HZ = 0.75; // 45 BPM
export const BANDPASS_HIGH_HZ = 3.0; // 180 BPM

export interface ResampledSignal {
  timestamps: number[];
  r: number[];
  g: number[];
  b: number[];
}

/**
 * Linearly interpolates unevenly spaced webcam RGB frames onto a uniform 30 Hz grid
 * over the trailing 10-second sliding window.
 */
export function resampleUniform(
  samples: readonly RgbSample[],
  targetFs = TARGET_SAMPLE_RATE_HZ,
  windowDurationMs = WINDOW_DURATION_MS
): ResampledSignal {
  if (samples.length < 2) {
    return { timestamps: [], r: [], g: [], b: [] };
  }

  const endTs = samples[samples.length - 1].timestamp;
  const earliestAvailable = samples[0].timestamp;
  const startTs = Math.max(earliestAvailable, endTs - windowDurationMs);
  const dt = 1000 / targetFs;
  const count = Math.floor((endTs - startTs) / dt) + 1;

  if (count < 2) {
    return { timestamps: [], r: [], g: [], b: [] };
  }

  const timestamps = new Array<number>(count);
  const r = new Array<number>(count);
  const g = new Array<number>(count);
  const b = new Array<number>(count);

  let srcIdx = 0;
  for (let i = 0; i < count; i++) {
    const t = startTs + i * dt;
    timestamps[i] = t;

    while (srcIdx < samples.length - 2 && samples[srcIdx + 1].timestamp < t) {
      srcIdx++;
    }

    const s0 = samples[srcIdx];
    const s1 = samples[Math.min(srcIdx + 1, samples.length - 1)];
    const span = s1.timestamp - s0.timestamp;
    const alpha = span > 1e-6 ? clamp((t - s0.timestamp) / span, 0, 1) : 0;

    r[i] = s0.r + (s1.r - s0.r) * alpha;
    g[i] = s0.g + (s1.g - s0.g) * alpha;
    b[i] = s0.b + (s1.b - s0.b) * alpha;
  }

  return { timestamps, r, g, b };
}

/**
 * Plane-Orthogonal-to-Skin (POS) algorithm (Wang et al., IEEE TBME 2017).
 * Combines normalized color traces to reduce some common-mode illumination
 * variation; it cannot fully remove motion, exposure, or specular artifacts.
 */
export function computePOS(
  r: readonly number[],
  g: readonly number[],
  b: readonly number[],
  fs = TARGET_SAMPLE_RATE_HZ,
  windowSec = POS_WINDOW_SEC
): number[] {
  const n = Math.min(r.length, g.length, b.length);
  const winLen = Math.max(8, Math.round(fs * windowSec));
  if (n === 0) return [];
  if (n < winLen) {
    return new Array<number>(n).fill(0);
  }

  const H = new Float64Array(n);
  const overlapCounts = new Float64Array(n);
  const s1 = new Float64Array(winLen);
  const s2 = new Float64Array(winLen);

  for (let start = 0; start <= n - winLen; start++) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let i = 0; i < winLen; i++) {
      sumR += r[start + i];
      sumG += g[start + i];
      sumB += b[start + i];
    }

    const meanR = sumR / winLen;
    const meanG = sumG / winLen;
    const meanB = sumB / winLen;

    const invR = meanR > 1e-6 ? 1 / meanR : 0;
    const invG = meanG > 1e-6 ? 1 / meanG : 0;
    const invB = meanB > 1e-6 ? 1 / meanB : 0;

    let meanS1 = 0;
    let meanS2 = 0;
    for (let i = 0; i < winLen; i++) {
      const rn = r[start + i] * invR - 1;
      const gn = g[start + i] * invG - 1;
      const bn = b[start + i] * invB - 1;
      const v1 = gn - bn;
      const v2 = gn + bn - 2 * rn;
      s1[i] = v1;
      s2[i] = v2;
      meanS1 += v1;
      meanS2 += v2;
    }
    meanS1 /= winLen;
    meanS2 /= winLen;

    let var1 = 0;
    let var2 = 0;
    for (let i = 0; i < winLen; i++) {
      const d1 = s1[i] - meanS1;
      const d2 = s2[i] - meanS2;
      var1 += d1 * d1;
      var2 += d2 * d2;
    }

    const std1 = Math.sqrt(var1 / winLen);
    const std2 = Math.sqrt(var2 / winLen);
    const alpha = std2 > 1e-9 ? std1 / std2 : 0;

    let hMean = 0;
    for (let i = 0; i < winLen; i++) {
      hMean += s1[i] + alpha * s2[i];
    }
    hMean /= winLen;

    for (let i = 0; i < winLen; i++) {
      const sampleIndex = start + i;
      H[sampleIndex] += s1[i] + alpha * s2[i] - hMean;
      overlapCounts[sampleIndex]++;
    }
  }

  for (let i = 0; i < n; i++) {
    if (overlapCounts[i] > 0) H[i] /= overlapCounts[i];
  }

  // Standardize output to zero mean / unit variance when active
  let mean = 0;
  for (let i = 0; i < n; i++) mean += H[i];
  mean /= n;

  let variance = 0;
  for (let i = 0; i < n; i++) {
    const d = H[i] - mean;
    variance += d * d;
  }
  const std = Math.sqrt(variance / n);

  const out = new Array<number>(n);
  if (std > 1e-9) {
    for (let i = 0; i < n; i++) {
      out[i] = (H[i] - mean) / std;
    }
  } else {
    out.fill(0);
  }
  return out;
}

/**
 * Computes the CHROM projection (de Haan & Jeanne, IEEE TBME 2013) in the same
 * overlapping normalized-color windows as POS, returning a local pulse candidate.
 */
export function computeCHROM(
  r: readonly number[],
  g: readonly number[],
  b: readonly number[],
  fs = TARGET_SAMPLE_RATE_HZ,
  windowSec = POS_WINDOW_SEC
): number[] {
  const n = Math.min(r.length, g.length, b.length);
  const winLen = Math.max(8, Math.round(fs * windowSec));
  if (n === 0) return [];
  if (n < winLen) return new Array<number>(n).fill(0);

  const accumulated = new Float64Array(n);
  const overlapCounts = new Float64Array(n);
  const x = new Float64Array(winLen);
  const y = new Float64Array(winLen);

  for (let start = 0; start <= n - winLen; start++) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let i = 0; i < winLen; i++) {
      sumR += r[start + i];
      sumG += g[start + i];
      sumB += b[start + i];
    }

    const meanR = sumR / winLen;
    const meanG = sumG / winLen;
    const meanB = sumB / winLen;
    if (meanR <= 1e-6 || meanG <= 1e-6 || meanB <= 1e-6) continue;

    let meanX = 0;
    let meanY = 0;
    for (let i = 0; i < winLen; i++) {
      const rn = r[start + i] / meanR - 1;
      const gn = g[start + i] / meanG - 1;
      const bn = b[start + i] / meanB - 1;
      x[i] = 3 * rn - 2 * gn;
      y[i] = 1.5 * rn + gn - 1.5 * bn;
      meanX += x[i];
      meanY += y[i];
    }
    meanX /= winLen;
    meanY /= winLen;

    let varianceX = 0;
    let varianceY = 0;
    for (let i = 0; i < winLen; i++) {
      varianceX += (x[i] - meanX) ** 2;
      varianceY += (y[i] - meanY) ** 2;
    }
    const stdX = Math.sqrt(varianceX / winLen);
    const stdY = Math.sqrt(varianceY / winLen);
    const alpha = stdY > 1e-9 ? stdX / stdY : 0;
    let projectionMean = 0;
    for (let i = 0; i < winLen; i++) {
      projectionMean += x[i] - alpha * y[i];
    }
    projectionMean /= winLen;

    for (let i = 0; i < winLen; i++) {
      const sampleIndex = start + i;
      accumulated[sampleIndex] += x[i] - alpha * y[i] - projectionMean;
      overlapCounts[sampleIndex]++;
    }
  }

  let mean = 0;
  for (let i = 0; i < n; i++) {
    if (overlapCounts[i] > 0) accumulated[i] /= overlapCounts[i];
    mean += accumulated[i];
  }
  mean /= n;

  let variance = 0;
  for (let i = 0; i < n; i++) {
    variance += (accumulated[i] - mean) ** 2;
  }
  const std = Math.sqrt(variance / n);
  return std > 1e-9
    ? Array.from(accumulated, (value) => (value - mean) / std)
    : new Array<number>(n).fill(0);
}

/**
 * Provides a normalized green-channel candidate for adaptive comparison with
 * chrominance methods; downstream filtering remains the same as other candidates.
 */
export function computeGreenChannel(g: readonly number[]): number[] {
  if (g.length === 0) return [];
  const mean = g.reduce((sum, value) => sum + value, 0) / g.length;
  if (mean <= 1e-6) return new Array<number>(g.length).fill(0);
  return g.map((value) => value / mean - 1);
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designButterworthLowpass(fc: number, fs: number): BiquadCoeffs {
  const k = Math.tan((Math.PI * fc) / fs);
  const k2 = k * k;
  const norm = 1 / (1 + Math.SQRT2 * k + k2);
  return {
    b0: k2 * norm,
    b1: 2 * k2 * norm,
    b2: k2 * norm,
    a1: 2 * (k2 - 1) * norm,
    a2: (1 - Math.SQRT2 * k + k2) * norm,
  };
}

function designButterworthHighpass(fc: number, fs: number): BiquadCoeffs {
  const k = Math.tan((Math.PI * fc) / fs);
  const k2 = k * k;
  const norm = 1 / (1 + Math.SQRT2 * k + k2);
  return {
    b0: norm,
    b1: -2 * norm,
    b2: norm,
    a1: 2 * (k2 - 1) * norm,
    a2: (1 - Math.SQRT2 * k + k2) * norm,
  };
}

function applyBiquad(signal: readonly number[], c: BiquadCoeffs): number[] {
  const n = signal.length;
  const out = new Array<number>(n);
  let z1 = 0;
  let z2 = 0;

  // Direct Form II Transposed initialized near steady-state
  const initVal = signal[0] ?? 0;
  z1 = initVal * (c.b1 - c.a1 * c.b0);
  z2 = initVal * (c.b2 - c.a2 * c.b0);

  for (let i = 0; i < n; i++) {
    const x = signal[i];
    const y = c.b0 * x + z1;
    z1 = c.b1 * x - c.a1 * y + z2;
    z2 = c.b2 * x - c.a2 * y;
    out[i] = y;
  }
  return out;
}

/**
 * Zero-phase forward-backward filter (filtfilt) with odd-symmetry reflection padding
 * to eliminate edge transients and phase distortion.
 */
function filtfiltBiquad(signal: readonly number[], c: BiquadCoeffs): number[] {
  const n = signal.length;
  if (n < 6) return [...signal];

  const padLen = Math.min(18, n - 1);
  const padded = new Array<number>(n + 2 * padLen);

  for (let i = 0; i < padLen; i++) {
    padded[i] = 2 * signal[0] - signal[padLen - i];
  }
  for (let i = 0; i < n; i++) {
    padded[padLen + i] = signal[i];
  }
  for (let i = 0; i < padLen; i++) {
    padded[padLen + n + i] = 2 * signal[n - 1] - signal[n - 2 - i];
  }

  const forward = applyBiquad(padded, c);
  forward.reverse();
  const backward = applyBiquad(forward, c);
  backward.reverse();

  return backward.slice(padLen, padLen + n);
}

/**
 * Zero-phase 2nd-order Butterworth bandpass filter (0.75 Hz – 3.0 Hz, i.e., 45–180 BPM).
 */
export function bandpassButterworthZeroPhase(
  signal: readonly number[],
  fs = TARGET_SAMPLE_RATE_HZ,
  lowHz = BANDPASS_LOW_HZ,
  highHz = BANDPASS_HIGH_HZ
): number[] {
  if (signal.length < 8) return [...signal];
  const hp = designButterworthHighpass(lowHz, fs);
  const lp = designButterworthLowpass(highHz, fs);
  const highPassed = filtfiltBiquad(signal, hp);
  return filtfiltBiquad(highPassed, lp);
}

/**
 * Pure TypeScript iterative Radix-2 Cooley-Tukey FFT.
 * Input length must be a power of 2.
 */
export function radix2FFT(real: Float64Array, imag: Float64Array): void {
  const n = real.length;
  if (n <= 1 || (n & (n - 1)) !== 0) {
    throw new Error(`FFT size must be a power of 2, received ${n}`);
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  // Butterfly stages
  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const angleStep = (-2 * Math.PI) / len;
    const wRealStep = Math.cos(angleStep);
    const wImagStep = Math.sin(angleStep);

    for (let i = 0; i < n; i += len) {
      let wReal = 1;
      let wImag = 0;
      for (let k = 0; k < halfLen; k++) {
        const evenIdx = i + k;
        const oddIdx = evenIdx + halfLen;

        const tReal = wReal * real[oddIdx] - wImag * imag[oddIdx];
        const tImag = wReal * imag[oddIdx] + wImag * real[oddIdx];

        real[oddIdx] = real[evenIdx] - tReal;
        imag[oddIdx] = imag[evenIdx] - tImag;
        real[evenIdx] += tReal;
        imag[evenIdx] += tImag;

        const nextWReal = wReal * wRealStep - wImag * wImagStep;
        wImag = wReal * wImagStep + wImag * wRealStep;
        wReal = nextWReal;
      }
    }
  }
}

export interface SpectralAnalysisResult {
  bpm: number;
  peakFreqHz: number;
  sqi: number;
  spectrum: SpectrumBin[];
}

/**
 * Computes Hann-windowed, zero-padded FFT power spectrum over 0.75–3.0 Hz,
 * finds dominant cardiac frequency with parabolic interpolation, and calculates SQI.
 */
export function analyzeSpectrum(
  signal: readonly number[],
  fs = TARGET_SAMPLE_RATE_HZ,
  lowHz = BANDPASS_LOW_HZ,
  highHz = BANDPASS_HIGH_HZ
): SpectralAnalysisResult {
  const n = signal.length;
  if (n < 30) {
    return { bpm: 0, peakFreqHz: 0, sqi: 0, spectrum: [] };
  }

  let fftSize = 1024;
  while (fftSize < n) fftSize <<= 1;

  const real = new Float64Array(fftSize);
  const imag = new Float64Array(fftSize);

  let mean = 0;
  for (let i = 0; i < n; i++) mean += signal[i];
  mean /= n;

  for (let i = 0; i < n; i++) {
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    real[i] = (signal[i] - mean) * hann;
  }

  radix2FFT(real, imag);

  const minBin = Math.max(1, Math.floor((lowHz * fftSize) / fs));
  const maxBin = Math.min(fftSize / 2 - 1, Math.ceil((highHz * fftSize) / fs));
  const maxHarmonicBin = Math.min(
    fftSize / 2 - 1,
    Math.ceil((highHz * 2 * fftSize) / fs)
  );

  const powers = new Float64Array(maxHarmonicBin + 1);
  for (let k = minBin; k <= maxHarmonicBin; k++) {
    powers[k] = real[k] * real[k] + imag[k] * imag[k];
  }

  let totalBandPower = 0;
  let peakBin = minBin;
  let maxPower = -1;
  let bestScore = -1;
  const spectrum: SpectrumBin[] = [];

  for (let k = minBin; k <= maxBin; k++) {
    const p = powers[k];
    totalBandPower += p;
    if (p > maxPower) {
      maxPower = p;
    }

    // Harmonic-reinforced score: true cardiac BVP has 2nd-harmonic energy at 2*f,
    // whereas low-light 1/f sensor noise near 0.75-0.85 Hz (45-51 BPM) does not.
    const harmonic = 2 * k <= maxHarmonicBin ? 0.35 * powers[2 * k] : 0;
    const freqHz = (k * fs) / fftSize;
    const lowFreqGuard = freqHz < 0.85 ? 0.82 : 1.0;
    const score = (p + harmonic) * lowFreqGuard;

    if (score > bestScore) {
      bestScore = score;
      peakBin = k;
    }

    spectrum.push({
      freqHz,
      bpm: freqHz * 60,
      power: p,
    });
  }

  if (totalBandPower <= 1e-12 || maxPower <= 0) {
    return { bpm: 0, peakFreqHz: 0, sqi: 0, spectrum };
  }

  // Parabolic interpolation around peakBin for sub-bin frequency precision
  let delta = 0;
  if (peakBin > minBin && peakBin < maxBin) {
    const pLeft = powers[peakBin - 1];
    const pCenter = powers[peakBin];
    const pRight = powers[peakBin + 1];
    const denom = pLeft - 2 * pCenter + pRight;
    if (Math.abs(denom) > 1e-12) {
      delta = clamp((0.5 * (pLeft - pRight)) / denom, -0.5, 0.5);
    }
  }

  const peakFreqHz = ((peakBin + delta) * fs) / fftSize;
  const bpm = peakFreqHz * 60;

  // Signal Quality Index: ratio of power within +/- 0.22 Hz of dominant peak to total band power
  const halfWidthBins = Math.max(1, Math.round((0.22 * fftSize) / fs));
  let peakBandPower = 0;
  for (
    let k = Math.max(minBin, peakBin - halfWidthBins);
    k <= Math.min(maxBin, peakBin + halfWidthBins);
    k++
  ) {
    peakBandPower += powers[k];
  }

  // Normalize spectrum powers for UI rendering (0-1)
  for (let i = 0; i < spectrum.length; i++) {
    spectrum[i].power = spectrum[i].power / maxPower;
  }

  const sqi = clamp(peakBandPower / totalBandPower, 0, 1);

  return {
    bpm,
    peakFreqHz,
    sqi,
    spectrum,
  };
}

export type RppgMethod = "POS" | "CHROM" | "GREEN";

interface RppgMethodCandidate {
  method: RppgMethod;
  bvp: number[];
  spectral: SpectralAnalysisResult;
  snrDb: number;
  qualityScore: number;
}

const METHOD_AGREEMENT_TOLERANCE_BPM = 6;

function analyzeColorMethods(
  r: readonly number[],
  g: readonly number[],
  b: readonly number[],
  fs: number
): RppgMethodCandidate[] {
  const signals: Array<{ method: RppgMethod; signal: number[] }> = [
    { method: "POS", signal: computePOS(r, g, b, fs) },
    { method: "CHROM", signal: computeCHROM(r, g, b, fs) },
    { method: "GREEN", signal: computeGreenChannel(g) },
  ];

  return signals.map(({ method, signal }) => {
    const bvp = bandpassButterworthZeroPhase(signal, fs);
    const spectral = analyzeSpectrum(bvp, fs);
    const snrDb = estimateSnrDb(spectral.spectrum) ?? -30;
    const snrWeight = clamp((snrDb + 5) / 25, 0.05, 1);
    return {
      method,
      bvp,
      spectral,
      snrDb,
      qualityScore: spectral.sqi * snrWeight,
    };
  });
}

function selectColorMethod(
  candidates: readonly RppgMethodCandidate[]
): { candidate: RppgMethodCandidate; agreement: number } {
  const groups = candidates.map((anchor) => {
    const matching =
      anchor.spectral.bpm > 0
        ? candidates.filter(
            (candidate) =>
              candidate.spectral.bpm > 0 &&
              Math.abs(candidate.spectral.bpm - anchor.spectral.bpm) <=
                METHOD_AGREEMENT_TOLERANCE_BPM
          )
        : [anchor];
    return {
      matching,
      support: matching.reduce(
        (sum, candidate) => sum + candidate.qualityScore,
        0
      ),
    };
  });

  const bestGroup = groups.reduce((best, group) =>
    group.support > best.support ? group : best
  );
  const candidate = [...bestGroup.matching].sort(
    (a, b) => b.qualityScore - a.qualityScore
  )[0];

  return {
    candidate: candidate ?? candidates[0],
    agreement: bestGroup.matching.length / Math.max(1, candidates.length),
  };
}

export interface PeakHrvResult {
  peakIndices: number[];
  ibiList: number[];
  rmssd: number;
  vagalToneScore: number;
}

/**
 * Adaptive systolic peak detector with quadratic sub-sample refinement and
 * physiological outlier rejection for RMSSD HRV computation.
 */
export function extractPeaksAndHrv(
  bvp: readonly number[],
  timestamps: readonly number[],
  estimatedBpm: number
): PeakHrvResult {
  const n = bvp.length;
  if (n < 20 || timestamps.length !== n) {
    return { peakIndices: [], ibiList: [], rmssd: 0, vagalToneScore: 0 };
  }

  let mean = 0;
  for (let i = 0; i < n; i++) mean += bvp[i];
  mean /= n;

  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const d = bvp[i] - mean;
    varSum += d * d;
  }
  const std = Math.sqrt(varSum / n);
  if (std < 1e-7) {
    return { peakIndices: [], ibiList: [], rmssd: 0, vagalToneScore: 0 };
  }

  const expectedPeriodMs =
    estimatedBpm >= 45 && estimatedBpm <= 180 ? 60000 / estimatedBpm : 800;
  const minRefractoryMs = Math.max(290, expectedPeriodMs * 0.56);
  const amplitudeThreshold = mean + 0.28 * std;

  const peakIndices: number[] = [];
  const refinedTimes: number[] = [];

  for (let i = 1; i < n - 1; i++) {
    const prev = bvp[i - 1];
    const curr = bvp[i];
    const next = bvp[i + 1];

    if (curr > prev && curr >= next && curr >= amplitudeThreshold) {
      // Sub-sample quadratic peak interpolation
      const denom = prev - 2 * curr + next;
      const offset =
        Math.abs(denom) > 1e-12 ? clamp((0.5 * (prev - next)) / denom, -0.5, 0.5) : 0;
      const dt =
        offset >= 0
          ? timestamps[i + 1] - timestamps[i]
          : timestamps[i] - timestamps[i - 1];
      const refinedTs = timestamps[i] + offset * dt;

      if (refinedTimes.length === 0) {
        peakIndices.push(i);
        refinedTimes.push(refinedTs);
      } else {
        const lastIdx = peakIndices[peakIndices.length - 1];
        const lastTs = refinedTimes[refinedTimes.length - 1];
        if (refinedTs - lastTs < minRefractoryMs) {
          // Keep whichever peak is taller inside the refractory window
          if (curr > bvp[lastIdx]) {
            peakIndices[peakIndices.length - 1] = i;
            refinedTimes[refinedTimes.length - 1] = refinedTs;
          }
        } else {
          peakIndices.push(i);
          refinedTimes.push(refinedTs);
        }
      }
    }
  }

  const rawIbis: number[] = [];
  for (let i = 1; i < refinedTimes.length; i++) {
    const ibi = refinedTimes[i] - refinedTimes[i - 1];
    if (ibi >= 333 && ibi <= 1333) {
      rawIbis.push(ibi);
    }
  }

  if (rawIbis.length < 2) {
    return { peakIndices, ibiList: rawIbis, rmssd: 0, vagalToneScore: 0 };
  }

  const ibiList = rejectIbiOutliers(rawIbis);

  if (ibiList.length < 2) {
    return { peakIndices, ibiList: rawIbis, rmssd: 0, vagalToneScore: 0 };
  }

  let sqDiffSum = 0;
  for (let i = 0; i < ibiList.length - 1; i++) {
    const diff = ibiList[i + 1] - ibiList[i];
    sqDiffSum += diff * diff;
  }

  const rmssd = clamp(Math.sqrt(sqDiffSum / (ibiList.length - 1)), 4, 160);
  const vagalToneScore = rmssdToVagalScore(rmssd);

  return {
    peakIndices,
    ibiList,
    rmssd,
    vagalToneScore,
  };
}

export function rejectIbiOutliers(
  ibis: readonly number[],
  rollingWindowSize = 5
): number[] {
  const validIbis = ibis.filter(
    (ibi) => Number.isFinite(ibi) && ibi >= 333 && ibi <= 1333
  );
  if (validIbis.length < 3) return validIbis;
  const radius = Math.max(1, Math.floor(rollingWindowSize / 2));
  return validIbis.filter((ibi, index) => {
    const neighborhood = validIbis
      .slice(
        Math.max(0, index - radius),
        Math.min(validIbis.length, index + radius + 1)
      )
      .sort((a, b) => a - b);
    if (neighborhood.length < 3) return true;
    const middle = Math.floor(neighborhood.length / 2);
    const median =
      neighborhood.length % 2 === 0
        ? (neighborhood[middle - 1] + neighborhood[middle]) / 2
        : neighborhood[middle];
    return Math.abs(ibi - median) <= median * 0.25;
  });
}

export function rmssdToVagalScore(rmssd: number): number {
  if (rmssd <= 0) return 0;
  // Log-logistic calibration centered around 38 ms adult resting baseline
  const score =
    100 / (1 + Math.exp(-(Math.log(Math.max(rmssd, 4)) - Math.log(38)) / 0.52));
  return Math.round(clamp(score, 0, 100));
}

export function classifySignalQuality(
  sqi: number,
  bufferFillRatio: number,
  ibiCount: number
): SignalQualityLevel {
  if (bufferFillRatio < 0.45) return "CALIBRATING";
  if (sqi < 0.32 || ibiCount < 3) return "POOR";
  if (sqi < 0.46 || bufferFillRatio < 0.72) return "CALIBRATING";
  return "LOCKED";
}

export function smoothDspTelemetry(
  prev: DspTelemetry | null,
  next: DspTelemetry
): DspTelemetry {
  if (!prev || prev.bpm <= 0 || next.bpm <= 0) {
    return next;
  }

  // Allow fast snap when switching presets or recovering from poor lock
  const bpmDiff = Math.abs(next.bpm - prev.bpm);
  const alphaBpm =
    bpmDiff > 24 && next.sqi > 0.55
      ? 0.65
      : clamp(0.14 + 0.34 * next.sqi, 0.12, 0.48);

  const smoothedBpm = prev.bpm + alphaBpm * (next.bpm - prev.bpm);

  let smoothedRmssd = next.rmssd;
  if (prev.rmssd > 0 && next.rmssd > 0) {
    const alphaHrv = clamp(0.16 + 0.3 * next.sqi, 0.14, 0.45);
    smoothedRmssd = prev.rmssd + alphaHrv * (next.rmssd - prev.rmssd);
  }

  const vagalToneScore =
    smoothedRmssd > 0 ? rmssdToVagalScore(smoothedRmssd) : next.vagalToneScore;

  return {
    ...next,
    bpm: Number(smoothedBpm.toFixed(1)),
    rmssd: Number(smoothedRmssd.toFixed(1)),
    vagalToneScore,
  };
}

export class AdaptiveBpmTracker {
  private estimate: number | null = null;
  private challengerReadings: number[] = [];

  reset(): void {
    this.estimate = null;
    this.challengerReadings = [];
  }

  update(telemetry: DspTelemetry): DspTelemetry {
    const bpm = telemetry.bpm;
    const validBpm = Number.isFinite(bpm) && bpm >= 45 && bpm <= 180;
    const validWindow =
      telemetry.sqi >= 0.32 && telemetry.bufferFillRatio >= 0.45;
    const sortedIbis = telemetry.ibiList
      .filter((ibi) => Number.isFinite(ibi) && ibi >= 333 && ibi <= 1333)
      .sort((a, b) => a - b);
    const medianIbi =
      sortedIbis.length > 0
        ? sortedIbis[Math.floor(sortedIbis.length / 2)]
        : 0;
    const ibiBpm = medianIbi > 0 ? 60000 / medianIbi : 0;
    const hasIbiConsensus =
      sortedIbis.length >= 4 && Math.abs(ibiBpm - bpm) <= 12;
    const ibiDisagrees =
      sortedIbis.length >= 4 && Math.abs(ibiBpm - bpm) > 12;

    if (
      !validBpm ||
      !validWindow ||
      telemetry.signalQuality === "POOR" ||
      ibiDisagrees
    ) {
      this.challengerReadings = [];
      return {
        ...telemetry,
        bpm: this.estimate ?? 0,
        signalQuality:
          this.estimate === null
            ? "CALIBRATING"
            : telemetry.signalQuality === "POOR" || !validBpm
              ? "POOR"
              : "CALIBRATING",
      };
    }

    if (this.estimate === null) {
      const lastReading =
        this.challengerReadings[this.challengerReadings.length - 1];
      if (lastReading === undefined || Math.abs(lastReading - bpm) > 6) {
        this.challengerReadings = [];
      }
      this.challengerReadings.push(bpm);
      if (this.challengerReadings.length < 3) {
        return {
          ...telemetry,
          bpm: 0,
          signalQuality: "CALIBRATING",
        };
      }

      const sortedReadings = [...this.challengerReadings].sort((a, b) => a - b);
      this.estimate = sortedReadings[Math.floor(sortedReadings.length / 2)];
      this.challengerReadings = [];
      return {
        ...telemetry,
        bpm: Number(this.estimate.toFixed(1)),
      };
    }

    const difference = Math.abs(bpm - this.estimate);
    if (difference > 20 && !hasIbiConsensus) {
      const lastChallenger =
        this.challengerReadings[this.challengerReadings.length - 1];
      if (
        lastChallenger === undefined ||
        Math.abs(lastChallenger - bpm) > 6
      ) {
        this.challengerReadings = [];
      }
      this.challengerReadings.push(bpm);
      if (this.challengerReadings.length < 3) {
        return {
          ...telemetry,
          bpm: Number(this.estimate.toFixed(1)),
          signalQuality: "CALIBRATING",
        };
      }
      this.challengerReadings = [];
    } else {
      this.challengerReadings = [];
    }

    const confidence = clamp((telemetry.sqi - 0.32) / 0.55, 0, 1);
    const alpha = hasIbiConsensus
      ? Math.max(0.3, 0.12 + confidence * 0.28)
      : 0.12 + confidence * 0.28;
    this.estimate += alpha * (bpm - this.estimate);

    return {
      ...telemetry,
      bpm: Number(this.estimate.toFixed(1)),
    };
  }
}

/**
 * Full end-to-end DSP pipeline executed on a rolling window of RGB samples.
 */
export function processRppgWindow(
  samples: readonly RgbSample[],
  targetFs = TARGET_SAMPLE_RATE_HZ,
  windowDurationMs = WINDOW_DURATION_MS
): DspTelemetry {
  if (samples.length < 2) {
    return {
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
      sampleRateHz: targetFs,
    };
  }

  const spanMs = samples[samples.length - 1].timestamp - samples[0].timestamp;
  const bufferFillRatio = clamp(spanMs / windowDurationMs, 0, 1);

  const uniform = resampleUniform(samples, targetFs, windowDurationMs);
  if (uniform.timestamps.length < Math.round(targetFs * 2.0)) {
    return {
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
      bufferFillRatio,
      sampleRateHz: targetFs,
    };
  }

  const { candidate, agreement } = selectColorMethod(
    analyzeColorMethods(uniform.r, uniform.g, uniform.b, targetFs)
  );
  const bvpWaveform = candidate.bvp;
  const spectral = candidate.spectral;
  const peakHrv = extractPeaksAndHrv(
    bvpWaveform,
    uniform.timestamps,
    spectral.bpm
  );

  // Blend spectral BPM with median IBI BPM when peaks are crisp for higher stability
  let finalBpm = spectral.bpm;
  if (peakHrv.ibiList.length >= 4) {
    const meanIbi =
      peakHrv.ibiList.reduce((acc, v) => acc + v, 0) / peakHrv.ibiList.length;
    const ibiBpm = 60000 / meanIbi;
    if (Math.abs(ibiBpm - spectral.bpm) < 12) {
      finalBpm = 0.65 * spectral.bpm + 0.35 * ibiBpm;
    }
  }

  const signalQuality = classifySignalQuality(
    spectral.sqi,
    bufferFillRatio,
    peakHrv.ibiList.length
  );

  return {
    bpm: Number(finalBpm.toFixed(1)),
    rmssd: Number(peakHrv.rmssd.toFixed(1)),
    vagalToneScore: peakHrv.vagalToneScore,
    sqi: Number(spectral.sqi.toFixed(3)),
    signalQuality,
    bvpWaveform,
    bvpTimestamps: uniform.timestamps,
    peakIndices: peakHrv.peakIndices,
    ibiList: peakHrv.ibiList,
    spectrum: spectral.spectrum,
    bufferFillRatio: Number(bufferFillRatio.toFixed(2)),
    sampleRateHz: targetFs,
    selectedMethod: candidate.method,
    methodAgreement: Number(agreement.toFixed(2)),
  };
}

interface RoiCandidate {
  key: "forehead" | "leftCheek" | "rightCheek" | "aggregate";
  method: RppgMethod;
  bvp: number[];
  bpm: number;
  sqi: number;
  snrDb: number;
  score: number;
}

/**
 * Angle-invariant multi-ROI rPPG processor:
 * Runs independent POS + bandpass + SQI scoring on Forehead, Left Cheek, and Right Cheek
 * so foreshortened or occluded far-side cheeks are automatically rejected when the head turns,
 * and remaining camera-facing ROIs fuse constructively.
 */
export function processMultiRoiRppgWindow(
  samples: readonly RgbSample[],
  targetFs = TARGET_SAMPLE_RATE_HZ,
  windowDurationMs = WINDOW_DURATION_MS
): DspTelemetry {
  const baseTelemetry = processRppgWindow(samples, targetFs, windowDurationMs);
  if (
    samples.length < 60 ||
    baseTelemetry.bvpWaveform.length < Math.round(targetFs * 2.0)
  ) {
    return baseTelemetry;
  }

  const endTs = samples[samples.length - 1].timestamp;
  const startTs = Math.max(samples[0].timestamp, endTs - windowDurationMs);
  const windowSpan = Math.max(1, endTs - startTs);
  const targetLen = baseTelemetry.bvpWaveform.length;

  const roiKeys = ["forehead", "leftCheek", "rightCheek"] as const;
  const candidates: RoiCandidate[] = [];

  for (const key of roiKeys) {
    const roiSamples: RgbSample[] = [];
    let weightSum = 0;

    for (const s of samples) {
      if (s.timestamp < startTs) continue;
      const patch = s.rois?.[key];
      if (patch && patch.weight > 0.15) {
        roiSamples.push({
          timestamp: s.timestamp,
          r: patch.r,
          g: patch.g,
          b: patch.b,
        });
        weightSum += patch.weight;
      }
    }

    if (roiSamples.length < Math.round(targetFs * 2.5)) continue;
    const roiSpan =
      roiSamples[roiSamples.length - 1].timestamp - roiSamples[0].timestamp;
    if (roiSpan < windowSpan * 0.6) continue;

    // Resample ROI directly onto the exact baseTelemetry.bvpTimestamps grid
    const grid = baseTelemetry.bvpTimestamps;
    const alignedR = new Array<number>(targetLen);
    const alignedG = new Array<number>(targetLen);
    const alignedB = new Array<number>(targetLen);

    let srcIdx = 0;
    for (let i = 0; i < targetLen; i++) {
      const t = grid[i];
      while (srcIdx < roiSamples.length - 2 && roiSamples[srcIdx + 1].timestamp < t) {
        srcIdx++;
      }
      const s0 = roiSamples[srcIdx];
      const s1 = roiSamples[Math.min(srcIdx + 1, roiSamples.length - 1)];
      const span = s1.timestamp - s0.timestamp;
      const alpha = span > 1e-6 ? clamp((t - s0.timestamp) / span, 0, 1) : 0;
      alignedR[i] = s0.r + (s1.r - s0.r) * alpha;
      alignedG[i] = s0.g + (s1.g - s0.g) * alpha;
      alignedB[i] = s0.b + (s1.b - s0.b) * alpha;
    }

    const pos = computePOS(alignedR, alignedG, alignedB, targetFs);
    const bvp = bandpassButterworthZeroPhase(pos, targetFs);
    const spec = analyzeSpectrum(bvp, targetFs);
    const meanWeight = weightSum / roiSamples.length;
    const snrDb = estimateSnrDb(spec.spectrum) ?? -30;
    const snrWeight = clamp((snrDb + 5) / 25, 0.05, 1);

    candidates.push({
      key,
      method: "POS",
      bvp,
      bpm: spec.bpm,
      sqi: spec.sqi,
      snrDb,
      score: spec.sqi * snrWeight * (0.25 + 0.75 * meanWeight),
    });
  }

  if (candidates.length === 0) {
    return baseTelemetry;
  }

  // Include the best aggregate color method as another candidate.
  const aggregateSnrDb = estimateSnrDb(baseTelemetry.spectrum) ?? -30;
  const aggregateSnrWeight = clamp((aggregateSnrDb + 5) / 25, 0.05, 1);
  candidates.push({
    key: "aggregate",
    method: baseTelemetry.selectedMethod ?? "POS",
    bvp: baseTelemetry.bvpWaveform,
    bpm: baseTelemetry.bpm,
    sqi: baseTelemetry.sqi,
    snrDb: aggregateSnrDb,
    score: baseTelemetry.sqi * aggregateSnrWeight * 0.85,
  });

  const candidateGroups = candidates.map((anchor) => {
    const matching = candidates.filter(
      (candidate) =>
        Math.abs(candidate.bpm - anchor.bpm) <=
        METHOD_AGREEMENT_TOLERANCE_BPM
    );
    return {
      matching,
      support: matching.reduce((sum, candidate) => sum + candidate.score, 0),
    };
  });
  const bestGroup = candidateGroups.reduce((best, group) =>
    group.support > best.support ? group : best
  );
  const ref = [...bestGroup.matching].sort((a, b) => b.score - a.score)[0];
  if (!ref) return baseTelemetry;

  const minAcceptedSqi = Math.max(0.28, ref.sqi * 0.62);
  const active = bestGroup.matching.filter(
    (candidate) =>
      candidate.sqi >= minAcceptedSqi &&
      candidate.snrDb >= ref.snrDb - 12
  );
  const sameMethod = active.filter(
    (candidate) => candidate.method === ref.method
  );
  const selected = sameMethod.length > 0 ? sameMethod : [ref];

  // Fuse only rate-agreeing waveforms produced by the same extraction method.
  const fused = new Array<number>(targetLen).fill(0);
  let totalW = 0;
  let totalRoiW = 0;
  const roiWeights = {
    forehead: 0,
    leftCheek: 0,
    rightCheek: 0,
  };

  for (const cand of selected) {
    let dot = 0;
    for (let i = 0; i < targetLen; i++) {
      dot += cand.bvp[i] * ref.bvp[i];
    }
    const sign = dot >= 0 ? 1 : -1;
    const w = Math.max(0.001, cand.score * cand.score);
    totalW += w;
    if (cand.key !== "aggregate") {
      roiWeights[cand.key] += w;
      totalRoiW += w;
    }
    for (let i = 0; i < targetLen; i++) {
      fused[i] += sign * w * cand.bvp[i];
    }
  }

  if (totalW > 0) {
    for (let i = 0; i < targetLen; i++) {
      fused[i] /= totalW;
    }
  }
  if (totalRoiW > 0) {
    roiWeights.forehead /= totalRoiW;
    roiWeights.leftCheek /= totalRoiW;
    roiWeights.rightCheek /= totalRoiW;
  }

  const fusedSpec = analyzeSpectrum(fused, targetFs);
  const fusedHrv = extractPeaksAndHrv(
    fused,
    baseTelemetry.bvpTimestamps,
    fusedSpec.bpm
  );

  let finalBpm = fusedSpec.bpm;
  if (fusedHrv.ibiList.length >= 4) {
    const meanIbi =
      fusedHrv.ibiList.reduce((acc, v) => acc + v, 0) / fusedHrv.ibiList.length;
    const ibiBpm = 60000 / meanIbi;
    if (Math.abs(ibiBpm - fusedSpec.bpm) < 12) {
      finalBpm = 0.65 * fusedSpec.bpm + 0.35 * ibiBpm;
    }
  }

  const signalQuality = classifySignalQuality(
    fusedSpec.sqi,
    baseTelemetry.bufferFillRatio,
    fusedHrv.ibiList.length
  );
  const distinctMethods = new Set(
    bestGroup.matching.map((candidate) => candidate.method)
  ).size;
  const aggregateAgrees = bestGroup.matching.some(
    (candidate) => candidate.key === "aggregate"
  );
  const methodAgreement = aggregateAgrees
    ? Math.max(baseTelemetry.methodAgreement ?? 0, distinctMethods / 3)
    : distinctMethods / 3;

  return {
    bpm: Number(finalBpm.toFixed(1)),
    rmssd: Number(fusedHrv.rmssd.toFixed(1)),
    vagalToneScore: fusedHrv.vagalToneScore,
    sqi: Number(fusedSpec.sqi.toFixed(3)),
    signalQuality,
    bvpWaveform: fused,
    bvpTimestamps: baseTelemetry.bvpTimestamps,
    peakIndices: fusedHrv.peakIndices,
    ibiList: fusedHrv.ibiList,
    spectrum: fusedSpec.spectrum,
    bufferFillRatio: baseTelemetry.bufferFillRatio,
    sampleRateHz: targetFs,
    selectedMethod: ref.method,
    methodAgreement: Number(methodAgreement.toFixed(2)),
    roiAgreement: Number(
      (
        new Set(
          bestGroup.matching
            .filter((candidate) => candidate.key !== "aggregate")
            .map((candidate) => candidate.key)
        ).size / roiKeys.length
      ).toFixed(2)
    ),
    roiContributionWeights: {
      forehead: Number(roiWeights.forehead.toFixed(3)),
      leftCheek: Number(roiWeights.leftCheek.toFixed(3)),
      rightCheek: Number(roiWeights.rightCheek.toFixed(3)),
    },
  };
}

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export const MIN_GATE_SNR_DB = 3;

export function estimateSnrDb(spectrum: readonly SpectrumBin[]): number | null {
  const bins = spectrum.filter(
    (bin) =>
      Number.isFinite(bin.freqHz) &&
      bin.freqHz >= BANDPASS_LOW_HZ &&
      bin.freqHz <= BANDPASS_HIGH_HZ &&
      Number.isFinite(bin.power) &&
      bin.power >= 0
  );
  if (bins.length < 5) return null;

  let peakIndex = 0;
  for (let i = 1; i < bins.length; i++) {
    if (bins[i].power > bins[peakIndex].power) peakIndex = i;
  }
  const peakPower = bins[peakIndex].power;
  if (peakPower <= 0) return null;

  const noise = bins
    .filter((_, index) => Math.abs(index - peakIndex) > 1)
    .map((bin) => bin.power)
    .sort((a, b) => a - b);
  if (noise.length === 0) return null;
  const middle = Math.floor(noise.length / 2);
  const noiseFloor =
    noise.length % 2 === 0
      ? (noise[middle - 1] + noise[middle]) / 2
      : noise[middle];
  const snrDb = 10 * Math.log10(peakPower / Math.max(noiseFloor, 1e-6));

  return Number(clamp(snrDb, -30, 60).toFixed(1));
}

export function getLightingCondition(
  ambientLuma: number
): "dim" | "typical" | "bright" {
  if (ambientLuma < 58) return "dim";
  if (ambientLuma > 180) return "bright";
  return "typical";
}

export interface SignalGateResult {
  signalUsable: boolean;
  passed: boolean;
  reason: string;
  snrDb: number | null;
  signalQualityPercent: number;
  lightingCondition: "dim" | "typical" | "bright";
}

export function assessSignalGate(
  telemetry: Pick<
    DspTelemetry,
    "signalQuality" | "spectrum" | "stabilizing" | "sqi"
  >,
  ocular: Pick<
    OcularMetrics,
    | "faceDetected"
    | "ambientLuma"
    | "motionArtifact"
    | "cameraFrameAgeMs"
    | "cameraFrameRateHz"
  >
): SignalGateResult {
  const snrDb = estimateSnrDb(telemetry.spectrum);
  const lightingCondition = getLightingCondition(ocular.ambientLuma);
  const snrConfidence =
    snrDb === null ? 0 : clamp((snrDb - MIN_GATE_SNR_DB) / 27, 0, 1);
  const signalQualityPercent = Math.round(
    clamp(0.75 * snrConfidence + 0.25 * clamp(telemetry.sqi, 0, 1), 0, 1) *
      100
  );
  let reason = "Signal and spectral gates passed";
  let signalUsable = true;

  if (telemetry.stabilizing || ocular.motionArtifact) {
    reason = "Hold still — stabilizing after head movement";
    signalUsable = false;
  } else if (
    ocular.cameraFrameAgeMs !== undefined &&
    ocular.cameraFrameAgeMs > 1500
  ) {
    reason = Number.isFinite(ocular.cameraFrameAgeMs)
      ? `No new camera frame for ${(ocular.cameraFrameAgeMs / 1000).toFixed(1)} seconds`
      : "No camera frame has arrived";
    signalUsable = false;
  } else if (
    ocular.cameraFrameRateHz !== undefined &&
    ocular.cameraFrameRateHz > 0 &&
    ocular.cameraFrameRateHz < 12
  ) {
    reason = `Camera frame rate is too low (${ocular.cameraFrameRateHz.toFixed(1)} fps; need at least 12 fps)`;
    signalUsable = false;
  } else if (!ocular.faceDetected) {
    reason = "No face detected";
    signalUsable = false;
  } else if (telemetry.signalQuality !== "LOCKED") {
    reason = `DSP quality is ${telemetry.signalQuality.toLowerCase()}`;
    signalUsable = false;
  } else if (snrDb === null) {
    reason = "Spectral SNR unavailable";
    signalUsable = false;
  } else if (snrDb < MIN_GATE_SNR_DB) {
    reason = `Spectral SNR below ${MIN_GATE_SNR_DB} dB`;
    signalUsable = false;
  } else if (signalQualityPercent < 60) {
    reason = "Signal checks pass; low signal-quality score — interpretation paused";
  } else if (lightingCondition === "dim") {
    reason = "Signal quality passed; frame-corner light is dim";
  } else if (lightingCondition === "bright") {
    reason = "Signal quality passed; frame corners are bright";
  }

  return {
    signalUsable,
    passed: signalUsable && signalQualityPercent >= 60,
    reason,
    snrDb,
    signalQualityPercent,
    lightingCondition,
  };
}
