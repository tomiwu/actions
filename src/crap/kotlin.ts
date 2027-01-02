import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { coverageFinder, readReports, sourceKey } from "./jacoco.ts";
import type { Lines } from "./line-counts.ts";
import { main, runLizardCrap, type Language } from "./lizard-check.ts";

// The groups are the module directory and the name of the source set.
const SOURCE_SET = /^(.*?\/)??src\/([^/]+)\/(?:kotlin|java)\//;
const NOT_MODULE = /(^|\/)(build|buildSrc|node_modules|\.[^/]+)\//;
const TEST_SET = /^test|Test$/;

const KOTLIN: Language = {
  name: "Kotlin",
  coverageCommand: "./gradlew test jacocoTestReport",
  extension: "kt",
  sources: "**/src/*/{kotlin,java}/**/*.kt",
  isMainCode,
  readCoverage,
};

export const runKotlinCrap = (args: string[]) => runLizardCrap(KOTLIN, args);

function isMainCode(file: string): boolean {
  const [, module = "", set = ""] = SOURCE_SET.exec(file) ?? [];
  return !NOT_MODULE.test(module) && !TEST_SET.test(set);
}

function readCoverage(root: string, files: readonly string[], patterns: readonly string[]): Map<string, Lines> {
  const find = coverageFinder(readReports(root, patterns));
  const coverage = new Map<string, Lines>();
  for (const file of files) {
    const lines = find(file, sourceKey(packageDirectory(readFileSync(join(root, file), "utf8")), basename(file)));
    if (lines) coverage.set(file, lines);
  }
  if (coverage.size === 0) throw new Error("no Kotlin file agrees with a source file in the JaCoCo report");
  return coverage;
}

// A Kotlin file can be in a directory that is different from its package. JaCoCo shows only the package.
function packageDirectory(text: string): string {
  const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, " ");
  const name = /^[ \t]*package[ \t]+([^\s;]+)/m.exec(code)?.[1] ?? "";
  return name.replaceAll("`", "").replaceAll(".", "/");
}

if (import.meta.main) main(runKotlinCrap);
