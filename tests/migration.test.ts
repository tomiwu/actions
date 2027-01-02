import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { makeRepo, repoRoot, runScript } from "./helpers.ts";

const path = "docs/migration/README.md";
const read = (file: string) => readFileSync(join(repoRoot, file), "utf8");
const guide = read(path);

function block(language: string, text: string) {
  const blocks = Array.from(guide.matchAll(/```(\w+)\n([\s\S]*?)```/g));
  return blocks.find(([, tag, code]) => tag === language && code!.includes(text))![2]!;
}

function anchors(file: string) {
  return Array.from(read(file).matchAll(/^#+ (.+)$/gm), ([, title]) =>
    title!.toLowerCase().replace(/[^\w\- ]/g, "").replaceAll(" ", "-"));
}

const { ci } = parse(block("yaml", "uses:")).jobs;
const local = block("bash", "git clone");

test("the guide has the steps in the safe sequence", () => {
  expect(Array.from(guide.matchAll(/^## Step \d: (.+)$/gm), ([, title]) => title)).toEqual([
    "Record the current state",
    "Write the caller workflow",
    "Add the gate job",
    "Add Dependabot",
    "Change the branch protection",
    "Check the result",
    "Roll back if necessary",
  ]);
});

test("the guide has the six waves", () => {
  expect(Array.from(guide.matchAll(/^\| (\d) \|/gm), ([, wave]) => wave)).toEqual(["1", "2", "3", "4", "5", "6"]);
});

test("the guide has the rules, the pull request owner and the GATE=local section of the issue", () => {
  expect(anchors(path)).toEqual(expect.arrayContaining(["rules", "waves", "who-makes-the-pull-request", "gatelocal"]));
  for (const rule of [
    "A migration keeps the behaviour.",
    "A new CRAP gate or a threshold change is a separate pull request.",
    "Forks and inactive repositories are not migrated.",
    "They use GATE=local and the shared scripts at the same tag.",
    "| Has an active owner bot | Write a full migration issue in the caller.",
    "| Has no active owner bot | The bot of this project makes the pull request. |",
    "runs the shared scripts from `tomiwu/actions` at the **same tag**",
  ]) expect(guide, rule).toContain(rule);
});

test("README links to the guide", () => {
  expect(read("README.md")).toContain(`(${path})`);
});

test("each relative link goes to a file and a heading that exist", () => {
  const links = Array.from(guide.matchAll(/\]\((?!https:)([^)#]*)(?:#([^)]+))?\)/g));
  expect(links.length).toBeGreaterThan(0);
  for (const [, file, anchor] of links) {
    const target = file ? join(dirname(path), file) : path;
    expect(existsSync(join(repoRoot, target)), target).toBe(true);
    if (anchor) expect(anchors(target), target).toContain(anchor);
  }
});

test("the guide names no other repository of the owner", () => {
  const names = Array.from(guide.matchAll(/tomiwu\/([\w-]+)/g), ([, name]) => name);
  expect(new Set(names)).toEqual(new Set(["actions"]));
});

test("the sample caller uses inputs that exist and adds no CRAP gate", () => {
  const [, workflow] = /^tomiwu\/actions\/(.+)@v1$/.exec(ci.uses)!;
  const { inputs } = parse(read(workflow!)).on.workflow_call;
  for (const key of Object.keys(ci.with)) expect(inputs).toHaveProperty(key);
  expect(ci.with["run-crap"]).toBe(false);
});

test("the sample Dependabot configuration updates the actions", () => {
  expect(parse(block("yaml", "package-ecosystem"))).toMatchObject({
    version: 2,
    updates: [{ "package-ecosystem": "github-actions", directory: "/", schedule: { interval: "weekly" } }],
  });
});

test("the local gate passes shellcheck and runs a shared script at the tag of the workflow", () => {
  const result = runScript("check-shellcheck.sh", [makeRepo({ "gate.sh": `#!/usr/bin/env bash\n${local}` })]);
  expect(result.status, result.output).toBe(0);
  expect(local).toContain(`tag=${ci.uses.split("@")[1]}\n`);
  const scripts = Array.from(local.matchAll(/\$actions\/(scripts\/[\w.-]+)/g), ([, script]) => script!);
  expect(scripts.length).toBeGreaterThan(0);
  for (const script of scripts) expect(existsSync(join(repoRoot, script)), script).toBe(true);
});
