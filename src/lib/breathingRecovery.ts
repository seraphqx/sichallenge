export function calculateVagalRecoveryScore(
  baselineRmssd: number,
  finalRmssd: number
): number | null {
  if (
    !Number.isFinite(baselineRmssd) ||
    !Number.isFinite(finalRmssd) ||
    baselineRmssd <= 0 ||
    finalRmssd < 0
  ) {
    return null;
  }

  const relativeChange = (finalRmssd - baselineRmssd) / baselineRmssd;
  return Math.round(Math.min(100, Math.max(0, 50 + relativeChange * 50)));
}
