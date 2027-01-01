import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "vitest";
import { repoRoot } from "./helpers.ts";

// Each fake value is built from parts, so that a secret scanner does not flag this file.
const fakeCharacters = "0123456789abcdefghijABCDEFGHIJ";
const fakePat = ["github", "pat", fakeCharacters, fakeCharacters].join("_");
const fakeClassicToken = ["ghp", fakeCharacters].join("_");
// These two values have no token shape. Only the variable name or the header can identify them.
const fakeActionsPat = ["fake", "actions", "value"].join("-");
const fakeBearer = ["fake", "bearer", "value"].join("-");

const secretLines: [name: string, before: string, secret: string, after: string][] = [
  ["fine-grained PAT", "remote: login with ", fakePat, " was accepted"],
  ["ghp_ token", "push with ", fakeClassicToken, " to the branch main"],
  ["GH_PAT_ACTIONS value", "the container has the value ", fakeActionsPat, " in its environment"],
  ["Authorization header", 'curl -H "Authorization: Bearer ', fakeBearer, '" https://example.invalid/hook'],
];

const normalLines = [
  "==> test",
  "HEAD is now at 0123456789abcdef0123456789abcdef01234567 Add the release workflow",
  "Set GH_PAT_ACTIONS in .sandcastle/.env. A fine-grained PAT starts with github_pat_ and a classic token with ghp_.",
  "The Authorization header is not set.",
  "",
  "precommit: all checks passed",
];

/** Sends the log through the filter that the loop uses. Only the given variables are in its environment. */
function redactLog(lines: string[]): string[] {
  const result = spawnSync(process.execPath, [join(repoRoot, ".sandcastle/redact-stream.mts")], {
    input: `${lines.join("\n")}\n`,
    encoding: "utf8",
    env: { GH_PAT_ACTIONS: fakeActionsPat },
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.split("\n").slice(0, -1);
}

test.each(secretLines)("the redaction removes only the secret from a log line: %s", (_name, before, secret, after) => {
  const [line, ...rest] = redactLog([`${before}${secret}${after}`]);
  expect(rest).toEqual([]);
  expect(line).not.toContain(secret);
  expect(line).toContain(before);
  expect(line).toContain("[REDACTED]");
  expect(line?.endsWith(after)).toBe(true);
});

test("a sample log keeps its normal lines and shows no secret", () => {
  const sample = [...normalLines, ...secretLines.map(([, before, secret, after]) => `${before}${secret}${after}`)];
  const output = redactLog(sample);
  expect(output).toHaveLength(sample.length);
  expect(output.slice(0, normalLines.length)).toEqual(normalLines);
  for (const [, , secret] of secretLines) expect(output.join("\n")).not.toContain(secret);
});
