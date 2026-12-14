import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateVagalRecoveryScore } from "../breathingRecovery.ts";

describe("within-session vagal recovery score", () => {
  it("scores relative RMSSD change around a neutral midpoint", () => {
    assert.equal(calculateVagalRecoveryScore(40, 40), 50);
    assert.equal(calculateVagalRecoveryScore(40, 48), 60);
    assert.equal(calculateVagalRecoveryScore(40, 32), 40);
  });

  it("rejects missing baselines and bounds unusually large changes", () => {
    assert.equal(calculateVagalRecoveryScore(0, 40), null);
    assert.equal(calculateVagalRecoveryScore(40, 200), 100);
    assert.equal(calculateVagalRecoveryScore(40, 0), 0);
  });
});
