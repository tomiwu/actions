import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseThreshold } from "./threshold.ts";

interface Program {
  repo: string;
  /** Default commit. The variable `<NAME>_VERSION` selects a different commit. */
  commit: string;
}

const programs = {
  crap4blood: { repo: "tomiwu/crap4blood", commit: "c4b6c0ea047f877968b6de689155883ca68d2a56" },
  bloodwork: { repo: "gothammm/bloodwork", commit: "64d0f8ae65b8fe1141298f7d316a8340973706ba" },
} satisfies Record<string, Program>;

/** Gives 0 when all scores are below the limit, 1 when a score is not below the limit and 2 when the check cannot run. */
export function runBloodCrap(args: string[]): number {
  try {
    return check(args);
  } catch (error) {
    console.error(`crap: ${(error as Error).message}`);
    return 2;
  }
}

function options(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      root: { type: "string", default: "." },
      threshold: { type: "string" },
      lcov: { type: "string" },
    },
  });
  return {
    root: realpathSync(values.root),
    threshold: parseThreshold(values.threshold || "6"),
    lcov: values.lcov ? ["--lcov", values.lcov] : [],
  };
}

function check(args: string[]): number {
  const { root, threshold, lcov } = options(args);
  const crap4blood = ensureProgram("crap4blood");
  // crap4blood runs bloodwork only when there is no LCOV report.
  const path = lcov.length > 0 ? [] : [dirname(ensureProgram("bloodwork"))];
  const PATH = [...path, process.env.PATH].join(delimiter);
  const { status, error } = spawnSync(crap4blood, [".", "--threshold", String(threshold), ...lcov], {
    cwd: root, env: { ...process.env, PATH }, stdio: ["ignore", "inherit", "inherit"],
  });
  if (error) throw error;
  return status === 0 || status === 1 ? status : 2;
}

function selectCommit(name: keyof typeof programs): string {
  const variable = `${name.toUpperCase()}_VERSION`;
  const commit = process.env[variable] || programs[name].commit;
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`${variable} must be a full commit SHA, not "${commit}"`);
  return commit;
}

function ensureProgram(name: keyof typeof programs): string {
  const commit = selectCommit(name);
  // The source can pin a different toolchain. `local` selects the installed toolchain.
  const env = { ...process.env, BLOOD_TOOLCHAIN: process.env.BLOOD_TOOLCHAIN || "local" };
  const compiler = execFileSync("blood", ["--version"], { env, encoding: "utf8" });
  const key = createHash("sha256").update(`${process.platform}-${process.arch} ${compiler}`).digest("hex").slice(0, 12);
  const tools = process.env.TOOLS_DIR || resolve(import.meta.dirname, "../../.tools");
  const target = resolve(tools, `${name}-${commit}-${key}`);
  if (!existsSync(join(target, name))) build(name, commit, target, env);
  return join(target, name);
}

function build(name: keyof typeof programs, commit: string, target: string, env: NodeJS.ProcessEnv) {
  mkdirSync(dirname(target), { recursive: true });
  const work = mkdtempSync(join(dirname(target), "build-"));
  const run = (command: string, ...args: string[]) =>
    // stdout is only for the report.
    execFileSync(command, args, { cwd: join(work, "source"), env, stdio: ["ignore", 2, "inherit"] });
  try {
    for (const directory of ["source", "out"]) mkdirSync(join(work, directory));
    run("git", "init", "-q");
    // Git checks that the content agrees with the commit SHA.
    run("git", "fetch", "-q", "--depth", "1", `https://github.com/${programs[name].repo}`, commit);
    run("git", "checkout", "-q", "--detach", "FETCH_HEAD");
    run("blood", "build", `${name}.main`, "--release", "-o", join(work, "out", name));
    renameSync(join(work, "out"), target);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) process.exitCode = runBloodCrap(process.argv.slice(2));
