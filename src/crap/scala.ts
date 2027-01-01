// The CRAP check for Scala. It runs crap4s on the data of `scripts/run-scala.sh coverage`.
import { spawnSync } from "node:child_process";
import { globSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ensureTool } from "../tools.ts";
import type { Result } from "./cli.ts";
import { numberBelow, parseThreshold } from "./threshold.ts";

interface Classes {
  pattern: string;
  exclude: RegExp;
}

// Directories with the TASTy files of the main code. The build definition and the tests are not main code.
const CLASSES = new Map<string, Classes>([
  ["scala-cli", { pattern: "target/crap/classes", exclude: /^$/ }],
  ["sbt", { pattern: "**/target/**/classes", exclude: /^project\/|\/classes\// }],
  ["mill", { pattern: "out/**/compile.dest/classes", exclude: /\/(test|mill-build|classes)\// }],
]);

export function runScalaCrap(args: string[]): Result {
  try {
    return check(args);
  } catch (error) {
    return { code: 2, text: `crap: ${(error as Error).message}` };
  }
}

function options(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      root: { type: "string", default: "." },
      "build-tool": { type: "string" },
      threshold: { type: "string" },
      tasty: { type: "string", multiple: true, default: [] },
      coverage: { type: "string", multiple: true, default: [] },
      "classpath-file": { type: "string" },
    },
  });
  const { root } = values;
  return {
    root,
    threshold: parseThreshold(values.threshold || "6"),
    tasty: orDefault(values.tasty, () => findClasses(root, values["build-tool"] || "scala-cli")),
    coverage: orDefault(values.coverage, () => ["target/crap/coverage"]),
    classpath: values["classpath-file"] || "target/crap/classpath.txt",
  };
}

function orDefault(lists: string[], find: () => string[]): string[] {
  const values = lists.flatMap((list) => list.split(/\s+/)).filter(Boolean);
  return values.length > 0 ? values : find();
}

function findClasses(root: string, buildTool: string): string[] {
  const classes = CLASSES.get(buildTool);
  if (!classes) throw new Error(`unknown build tool: ${buildTool}`);
  const directories = globSync(classes.pattern, { cwd: root })
    .filter((directory) => !classes.exclude.test(directory))
    .filter((directory) => globSync("**/*.tasty", { cwd: join(root, directory) }).length > 0);
  if (directories.length === 0) {
    throw new Error(`there are no TASTy files in ${classes.pattern}. Run the coverage command first, or use --tasty.`);
  }
  return directories.sort();
}

function check(args: string[]): Result {
  const { root, threshold, tasty, coverage, classpath } = options(args);
  const result = spawnSync(ensureTool("crap4s"), [
    ...tasty.flatMap((directory) => ["--tasty", directory]),
    ...coverage.flatMap((directory) => ["--coverage", directory]),
    "--classpath-file", classpath,
    // crap4s fails only when a score is above its threshold.
    "--threshold", String(numberBelow(threshold)),
    "--all",
  ], { cwd: root, encoding: "utf8", maxBuffer: 2 ** 28 });
  if (result.error) throw result.error;
  const { code, text } = evaluate(result.stdout, result.status, threshold);
  return { code, text: `${result.stderr}${result.stdout}${text}` };
}

function evaluate(output: string, status: number | null, threshold: number): Result {
  const { units, failed, code } = readSummary(output);
  if (status !== code) return { code: 2, text: `crap: crap4s stopped with the exit code ${status}` };
  if (units === 0) return { code: 1, text: "crap: TASTy files exist, but the report is empty" };
  return { code, text: `crap: ${units} unit(s), ${failed} with a score of ${threshold} or more` };
}

/** Reads the last line of crap4s: `PASS <units> max=<score>` or `FAIL <failed>/<units> max=<score>`. */
function readSummary(output: string): { units: number; failed: number; code?: 0 | 1 } {
  const match = /^(?:PASS |FAIL (\d+)\/)(\d+) max=.*\n$/m.exec(output);
  // Without a summary there is no expected exit code. Then each exit code is an error.
  if (!match) return { units: 0, failed: 0 };
  const failed = Number(match[1] ?? 0);
  return { units: Number(match[2]), failed, code: failed > 0 ? 1 : 0 };
}

if (import.meta.main) {
  const result = runScalaCrap(process.argv.slice(2));
  console.log(result.text);
  process.exitCode = result.code;
}
