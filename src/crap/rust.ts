import { spawnSync, type StdioOptions } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ensureTool } from "../tools.ts";
import type { Result } from "./cli.ts";
import { formatReport, type ScoredUnit } from "./report.ts";
import { parseThreshold } from "./threshold.ts";

const COVERAGE_COMMAND = 'cargo llvm-cov --workspace --lcov --output-path "$LCOV_FILE"';

interface Entry {
  file: string;
  function: string;
  line: number;
  cyclomatic: number;
  /** Percent. It is null when the coverage report does not contain the unit. */
  coverage: number | null;
  crap: number;
}

export function runRustCrap(args: string[]): Result {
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
      threshold: { type: "string" },
      "coverage-command": { type: "string" },
      lcov: { type: "string" },
    },
  });
  return {
    root: realpathSync(values.root),
    threshold: parseThreshold(values.threshold || "6"),
    command: values["coverage-command"] || COVERAGE_COMMAND,
    lcov: values.lcov || "target/crap/lcov.info",
  };
}

function check(args: string[]): Result {
  const { root, threshold, command, lcov } = options(args);
  collectCoverage(root, command, lcov);
  const { entries, warnings } = score(root, lcov);
  if (entries.length === 0) return { code: 1, text: `${warnings}crap: the report is empty` };
  const { text, failed } = formatReport(entries.map(toUnit), threshold);
  return { code: failed > 0 ? 1 : 0, text: `${warnings}${text}` };
}

function collectCoverage(root: string, command: string, lcov: string) {
  const report = resolve(root, lcov);
  // cargo-llvm-cov does not make the directory.
  mkdirSync(dirname(report), { recursive: true });
  const PATH = `${dirname(ensureTool("cargo-llvm-cov"))}:${process.env.PATH}`;
  const env = { ...process.env, PATH, LCOV_FILE: lcov };
  const { status } = run("bash", ["-eo", "pipefail", "-c", command], { cwd: root, env, stdio: "inherit" });
  if (status !== 0) throw new Error(`the coverage command failed with the exit code ${status}`);
  if (!existsSync(report)) throw new Error(`the coverage report ${lcov} is missing`);
  if (!/^SF:[ \t]*\S/m.test(readFileSync(report, "utf8"))) throw new Error(`there are no source files in ${lcov}`);
}

function score(root: string, lcov: string): { entries: Entry[]; warnings: string } {
  const result = run(ensureTool("cargo-crap"), [
    "crap", "--workspace", "--lcov", lcov, "--missing", "pessimistic", "--all-rows", "--format", "json",
  ], { cwd: root });
  const entries = readEntries(result.stdout);
  // The project can set a different limit that makes cargo-crap exit with code 1.
  if (!entries || (result.status !== 0 && result.status !== 1)) {
    throw new Error(`invalid cargo-crap report, exit code ${result.status}\n${result.stderr}`);
  }
  return { entries, warnings: result.stderr };
}

function run(command: string, args: string[], settings: { cwd: string; env?: NodeJS.ProcessEnv; stdio?: StdioOptions }) {
  const result = spawnSync(command, args, { ...settings, encoding: "utf8", maxBuffer: 2 ** 28 });
  if (result.error) throw result.error;
  return result;
}

function readEntries(json: string): Entry[] | undefined {
  try {
    const { entries } = JSON.parse(json) as { entries: Entry[] };
    return entries.every(isValid) ? entries : undefined;
  } catch {
    return undefined;
  }
}

function isValid(entry: Entry): boolean {
  const { cyclomatic, coverage, crap } = entry;
  return hasLocation(entry) && validCoverage(coverage)
    && [cyclomatic, crap].every(Number.isFinite) && cyclomatic > 0 && crap >= 0;
}

function hasLocation({ file, function: name, line }: Entry): boolean {
  return [file, name].every((text) => typeof text === "string" && text.trim() !== "")
    && Number.isSafeInteger(line) && line > 0;
}

function validCoverage(percent: number | null): boolean {
  return percent === null || (Number.isFinite(percent) && percent >= 0 && percent <= 100);
}

function toUnit({ file, function: name, line, cyclomatic, coverage, crap }: Entry): ScoredUnit {
  return { file, name, line, complexity: cyclomatic, coverage: (coverage ?? 0) / 100, score: crap };
}

if (import.meta.main) {
  const result = runRustCrap(process.argv.slice(2));
  console.log(result.text);
  process.exitCode = result.code;
}
