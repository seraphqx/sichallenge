import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  derivePersonalBaseline,
  PERSONAL_CALIBRATION_MIN_SAMPLES,
} from "../personalBaseline.ts";

describe("personal baseline calibration", () => {
  it("uses robust medians for valid resting samples", () => {
    const samples = Array.from(
      { length: PERSONAL_CALIBRATION_MIN_SAMPLES },
      (_, index) => ({
        bpm: index === 0 ? 160 : 72,
        rmssd: index === 0 ? 280 : 42,
        blinkRate: index === 0 ? 85 : 16,
      })
    );

    assert.deepEqual(derivePersonalBaseline(samples), {
      bpm: 72,
      rmssd: 42,
      blinkRate: 16,
    });
  });

  it("requires enough valid samples and rejects implausible readings", () => {
    const samples = Array.from(
      { length: PERSONAL_CALIBRATION_MIN_SAMPLES - 1 },
      () => ({ bpm: 72, rmssd: 42, blinkRate: 16 })
    );

    assert.equal(derivePersonalBaseline(samples), null);
    assert.equal(
      derivePersonalBaseline([
        ...samples,
        { bpm: 260, rmssd: 42, blinkRate: 16 },
      ]),
      null
    );
  });
});
