import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { onTestFinished } from "vitest";

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Makes a temporary git repository with the given files. Removes it after the test. */
export function makeRepo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "actions-test-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  spawnSync("git", ["init", "-q", root]);
  for (const [name, text] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { mode: 0o755 });
  }
  return root;
}

/** Runs a script of this repository outside Actions, in the same way as the local gate. */
export function runScript(name: string, args: string[] = [], env: Record<string, string> = {}) {
  // A nested vitest process must not read the worker variables of this process.
  const inherited = Object.entries(process.env).filter(([key]) => !/^(VITEST|NODE_ENV|CRAP_)/.test(key));
  const result = spawnSync("bash", [join(repoRoot, "scripts", name), ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...Object.fromEntries(inherited), ...env },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}
