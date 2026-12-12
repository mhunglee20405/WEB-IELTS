export function estimateBandFromPercent(percent: number): number {
  if (percent >= 90) return 8.5;
  if (percent >= 82) return 8.0;
  if (percent >= 75) return 7.5;
  if (percent >= 68) return 7.0;
  if (percent >= 60) return 6.5;
  if (percent >= 52) return 6.0;
  if (percent >= 42) return 5.5;
  return 5.0;
}
