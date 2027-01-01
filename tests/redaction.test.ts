import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "vitest";
import { repoRoot } from "./helpers.ts";

const fakeCharacters = "0123456789abcdefghijABCDEFGHIJ";
const fakePat = ["github", "pat", fakeCharacters, fakeCharacters].join("_");
const fakeClassicToken = ["ghp", fakeCharacters].join("_");
// Only the variable name or the header can identify these two values.
const fakeActionsPat = ["fake", "actions", "value"].join("-");
const fakeBearer = ["fake", "bearer", "value"].join("-");

const secretLines = [
  ["remote: login with ", fakePat, " was accepted"],
  ["push with ", fakeClassicToken, " to the branch main"],
  ["the container has the value ", fakeActionsPat, " in its environment"],
  ['curl -H "Authorization: Bearer ', fakeBearer, '" https://example.invalid/hook'],
] as const;

const normalLines = [
  "==> test",
  "HEAD is now at 0123456789abcdef0123456789abcdef01234567 Add the release workflow",
  "Set GH_PAT_ACTIONS in .sandcastle/.env. A fine-grained PAT starts with github_pat_ and a classic token with ghp_.",
  "The Authorization header is not set.",
  "",
  "precommit: all checks passed",
];

function redactLog(lines: string[]) {
  const result = spawnSync(process.execPath, [join(repoRoot, ".sandcastle/redact-stream.mts")], {
    input: lines.join("\n"),
    encoding: "utf8",
    env: { GH_PAT_ACTIONS: fakeActionsPat },
  });
  expect(result.status, result.stderr).toBe(0);
  return result;
}

test("the loop removes all four fake secrets and keeps the normal text", () => {
  const sample = secretLines.map((parts) => parts.join(""));
  const { stdout, stderr } = redactLog([...sample, ...normalLines, ""]);
  const lines = stdout.split("\n");

  for (const [index, [before, secret, after]] of secretLines.entries()) {
    expect(stdout.includes(secret), `Secret in stdout on input line ${index + 1}`).toBe(false);
    expect(stderr.includes(secret), `Secret in stderr on input line ${index + 1}`).toBe(false);
    expect(lines[index]?.startsWith(before)).toBe(true);
    expect(lines[index]?.endsWith(`[REDACTED]${after}`)).toBe(true);
  }
  expect(lines.slice(sample.length)).toEqual([...normalLines, ""]);
});
