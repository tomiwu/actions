import { execFileSync, spawnSync } from "node:child_process";
import { statSync } from "node:fs";

export function gitFiles(...patterns: string[]): string[] {
  const files = execFileSync("git", [
    "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate", "--", ...patterns,
  ], { encoding: "utf8" });
  // Git can list deleted files until the index changes.
  return files.split("\0").filter((file) => statSync(file, { throwIfNoEntry: false })?.isFile());
}

export function runLint(tool: string, args: string[], input?: string): number {
  const result = spawnSync(tool, args, { input, stdio: ["pipe", "inherit", "inherit"] });
  if (result.error) throw result.error;
  return result.status ?? 1;
}
