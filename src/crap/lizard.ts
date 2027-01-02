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
  const result = spawnSync("python3", ["-B", SCRIPT], {
    cwd: root, encoding: "utf8", env: { ...process.env, PYTHONPATH }, input: JSON.stringify(files), maxBuffer: 2 ** 28,
  });
  if (result.error) throw result.error;
  // Lizard only prints a message when it cannot read a file.
  if (result.status !== 0 || /^Error/m.test(result.stderr)) {
    throw new Error(`Lizard failed with the exit code ${result.status}\n${result.stderr}`);
  }
  return JSON.parse(result.stdout) as LizardUnit[];
}
