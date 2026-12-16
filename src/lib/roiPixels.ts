/**
 * Summarizes RGB pixels inside geometric facial ROIs; chroma-mask coverage is
 * diagnostic only and never filters or weights the pulse-channel averages.
 */
export interface RoiPixelSummary {
  pixelCount: number;
  r: number;
  g: number;
  b: number;
  luma: number;
  chromaMaskCoverage: number;
}

export function summarizeRoiPixels(
  framePixels: ArrayLike<number>,
  maskPixels: ArrayLike<number>
): RoiPixelSummary | null {
  const pixelCountAvailable = Math.min(
    Math.floor(framePixels.length / 4),
    Math.floor(maskPixels.length / 4)
  );
  let pixelCount = 0;
  let chromaMaskPixelCount = 0;
  let redTotal = 0;
  let greenTotal = 0;
  let blueTotal = 0;
  let lumaTotal = 0;

  for (let pixel = 0; pixel < pixelCountAvailable; pixel++) {
    const offset = pixel * 4;
    if (maskPixels[offset + 3] < 128) continue;

    const red = framePixels[offset];
    const green = framePixels[offset + 1];
    const blue = framePixels[offset + 2];
    const luma = 0.299 * red + 0.587 * green + 0.114 * blue;
    const cb = 128 - 0.168736 * red - 0.331264 * green + 0.5 * blue;
    const cr = 128 + 0.5 * red - 0.418688 * green - 0.081312 * blue;

    pixelCount++;
    redTotal += red;
    greenTotal += green;
    blueTotal += blue;
    lumaTotal += luma;
    if (luma > 10 && cb >= 66 && cb <= 142 && cr >= 124 && cr <= 180) {
      chromaMaskPixelCount++;
    }
  }

  if (pixelCount === 0) return null;

  return {
    pixelCount,
    r: redTotal / pixelCount,
    g: greenTotal / pixelCount,
    b: blueTotal / pixelCount,
    luma: lumaTotal / pixelCount,
    chromaMaskCoverage: chromaMaskPixelCount / pixelCount,
  };
}
