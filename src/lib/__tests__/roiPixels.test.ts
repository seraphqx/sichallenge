/**
 * Ensures geometric ROI color averages use all masked pixels independently
 * of the diagnostic chroma-mask coverage used to inspect sampling conditions.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { summarizeRoiPixels } from "../roiPixels.ts";

describe("geometric ROI pixel sampling", () => {
  it("uses dim pixels in RGB means even when they fail the legacy chroma mask", () => {
    const pixels = new Uint8ClampedArray([
      30, 20, 70, 255,
      118, 82, 62, 255,
    ]);
    const mask = new Uint8ClampedArray([
      0, 0, 0, 255,
      0, 0, 0, 255,
    ]);
    const summary = summarizeRoiPixels(pixels, mask);

    assert.ok(summary);
    assert.equal(summary.pixelCount, 2);
    assert.equal(summary.r, 74);
    assert.equal(summary.g, 51);
    assert.equal(summary.b, 66);
    assert.equal(summary.chromaMaskCoverage, 0.5);
  });

  it("ignores pixels outside the geometric face mask", () => {
    const summary = summarizeRoiPixels(
      new Uint8ClampedArray([80, 60, 40, 255, 255, 255, 255, 255]),
      new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0])
    );

    assert.ok(summary);
    assert.equal(summary.pixelCount, 1);
    assert.equal(summary.r, 80);
  });
});
