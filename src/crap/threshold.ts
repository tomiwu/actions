export function parseThreshold(text: string): number {
  const threshold = Number(text);
  if (!Number.isFinite(threshold) || threshold <= 0) {
    throw new Error(`the threshold must be a finite number above 0, not "${text}"`);
  }
  return threshold;
}

/** Gives the largest number below the threshold. A score above this number is equal to or more than the threshold. */
export function numberBelow(threshold: number): number {
  return threshold * (1 - Number.EPSILON / 2);
}
