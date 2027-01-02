import type { Lines } from "./line-counts.ts";
import { main, runLizardCrap, type Language } from "./lizard-check.ts";
import { readSwiftReports } from "./swift-coverage.ts";

// `build` is the usual output directory of xcodebuild, but a module can have the same name.
const NOT_MAIN = /^build\/|(^|\/)(\.[^/]+|DerivedData|Pods|Carthage|[^/]*Tests)\/|(^|\/)Package(@swift-[^/]*)?\.swift$/;

const SWIFT: Language = {
  name: "Swift",
  coverageCommand: "swift test --enable-code-coverage",
  extension: "swift",
  sources: "**/*.swift",
  isMainCode: (file) => !NOT_MAIN.test(file),
  readCoverage,
};

export const runSwiftCrap = (args: string[]) => runLizardCrap(SWIFT, args);

function readCoverage(root: string, files: readonly string[], patterns: readonly string[]): Map<string, Lines> {
  const coverage = readSwiftReports(root, patterns);
  if (!files.some((file) => coverage.has(file))) throw new Error("no Swift file agrees with a source file in the coverage report");
  return coverage;
}

if (import.meta.main) main(runSwiftCrap);
