/**
 * Verifies local baseline validation and that calibration waits for enough
 * quality-qualified samples before completing or timing out.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  derivePersonalBaseline,
  getPersonalCalibrationPhase,
  PERSONAL_CALIBRATION_DURATION_MS,
  PERSONAL_CALIBRATION_MAX_DURATION_MS,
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

  it("requires both 30 seconds and enough good samples before becoming ready", () => {
    assert.equal(
      getPersonalCalibrationPhase(
        PERSONAL_CALIBRATION_MIN_SAMPLES,
        PERSONAL_CALIBRATION_DURATION_MS - 1
      ),
      "collecting"
    );
    assert.equal(
      getPersonalCalibrationPhase(
        PERSONAL_CALIBRATION_MIN_SAMPLES,
        PERSONAL_CALIBRATION_DURATION_MS
      ),
      "ready"
    );
    assert.equal(
      getPersonalCalibrationPhase(
        PERSONAL_CALIBRATION_MIN_SAMPLES - 1,
        PERSONAL_CALIBRATION_DURATION_MS
      ),
      "collecting"
    );
    assert.equal(
      getPersonalCalibrationPhase(
        PERSONAL_CALIBRATION_MIN_SAMPLES - 1,
        PERSONAL_CALIBRATION_MAX_DURATION_MS
      ),
      "timed-out"
    );
  });
});
