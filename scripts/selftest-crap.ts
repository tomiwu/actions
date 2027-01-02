import { strictEqual } from "node:assert";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// The sample project must have two units, with the scores 4 and 6.
const [script, root, ...options] = process.argv.slice(2);
const interpreter = script!.endsWith(".py") ? "python3" : "bash";
const cases = [["", 1], ["6", 1], ["6.01", 0], ["4.01", 1], ["4", 2]] as const;

for (const [limit, failed] of cases) {
  const expected = failed ? 1 : 0;
  console.log(`threshold ${limit || "default"}, expected exit code ${expected}`);
  const args = [join(import.meta.dirname, script!), `--root=${root}`, `--threshold=${limit}`, ...options];
  const { status, stdout } = spawnSync(interpreter, args, { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] });
  process.stdout.write(stdout);
  strictEqual(status, expected);
  strictEqual(stdout.trimEnd().split("\n").at(-1), `crap: 2 unit(s), ${failed} with a score of ${limit || 6} or more`);
}
