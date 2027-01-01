import { strictEqual } from "node:assert";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const script = join(import.meta.dirname, "crap-rust.sh");
const root = process.argv[2];
const cases = [["", 1], ["6", 1], ["6.01", 0], ["4.01", 1], ["4", 2]] as const;

for (const [limit, failed] of cases) {
  const expected = failed ? 1 : 0;
  console.log(`threshold ${limit || "default"}, expected exit code ${expected}`);
  const { status, stdout } = spawnSync("bash", [script, `--root=${root}`, `--threshold=${limit}`], {
    encoding: "utf8", stdio: ["inherit", "pipe", "inherit"],
  });
  process.stdout.write(stdout);
  strictEqual(status, expected);
  strictEqual(stdout.trimEnd().split("\n").at(-1), `crap: 2 unit(s), ${failed} with a score of ${limit || 6} or more`);
}
