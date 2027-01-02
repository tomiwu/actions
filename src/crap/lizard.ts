import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { ensureTool } from "../tools.ts";

export interface LizardUnit {
  file: string;
  /** It is empty for a function without a name. */
  name: string;
  line: number;
  end: number;
  complexity: number;
}

const SCRIPT = join(import.meta.dirname, "lizard-units.py");

/** Gives the functions in the files. The paths are relative to the root. */
export function findLizardUnits(root: string, files: readonly string[]): LizardUnit[] {
  const PYTHONPATH = ["lizard", "pygments"].map(ensureTool).join(":");
  const { error, status, stdout, stderr } = spawnSync("python3", ["-B", SCRIPT], {
    cwd: root, encoding: "utf8", env: { ...process.env, PYTHONPATH }, input: JSON.stringify(files), maxBuffer: 2 ** 28,
  });
  // Lizard only prints a message when it cannot read a file.
  if (error || status !== 0 || /^Error/m.test(stderr)) {
    // When Python stops before it reads the input, the error is only EPIPE. The cause is in stderr.
    const details = [error?.message, stderr].filter(Boolean).join("\n");
    throw new Error(`Lizard failed with the exit code ${status}\n${details}`);
  }
  return JSON.parse(stdout) as LizardUnit[];
}
