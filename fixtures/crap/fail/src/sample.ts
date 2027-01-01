// Sample unit without a test: complexity 2, coverage 0, CRAP 2^2 * 1 + 2 = 6.
export function atLimit(value: number): string {
  return value > 0 ? "positive" : "other";
}

export function covered(): number {
  return 1;
}
