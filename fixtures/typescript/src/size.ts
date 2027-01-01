// Sample unit with a full test: complexity 3, coverage 1, CRAP 3.
export function size(value: number): string {
  if (value < 10) return "small";
  return value < 100 ? "medium" : "large";
}
