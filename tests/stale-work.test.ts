import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { staleWork } from "../src/stale-work/stale-work.ts";
import { makeRepo, repoRoot, run, runScript } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const now = Date.parse("2027-01-10T12:00:00Z");
const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
const bot = { login: "github-actions[bot]" };
const person = { login: "sample-user" };
const options = {
  repository: "owner/sample", staleHours: 24, alertTitle: "Sandcastle stale work", label: "Sandcastle", dryRun: false,
};

const issue = (number: number, changes: object = {}) => ({
  number, title: `Task ${number}`, user: person as { login: string } | null, labels: [{ name: "Sandcastle" }],
  updated_at: hoursAgo(25), ...changes,
});
const pull = (number: number, changes: object = {}) => ({
  number, title: `Change ${number}`, updated_at: hoursAgo(25), head: { sha: `sha${number}` }, ...changes,
});
const alertFooter = `The stale-work check updates this issue. It closes this issue when no stale work remains.
It does not restart, merge, close or label other issues or pull requests.`;
const alert = (number: number, changes: object = {}) =>
  issue(number, { title: options.alertTitle, user: bot, labels: [], body: alertFooter, ...changes });
const check = (conclusion: string | null, status = "completed") => ({ status, conclusion });

interface Fake {
  issues?: object[];
  pulls?: object[];
  checks?: Record<string, object[]>;
}

function fakeGh({ issues = [], pulls = [], checks = {} }: Fake) {
  const reads: string[] = [];
  const writes: string[][] = [];
  const gh = (...args: string[]) => {
    if (args.includes("--method")) {
      writes.push(args);
      return JSON.stringify({ number: Number(/\/issues\/(\d+)$/.exec(args[3]!)?.[1] ?? 99) });
    }
    expect(args).toEqual(["api", "--paginate", "--slurp", expect.any(String)]);
    const path = args[3]!;
    reads.push(path);
    const sha = /\/commits\/(\w+)\/check-runs\?per_page=100$/.exec(path)?.[1];
    if (sha) return JSON.stringify((checks[sha] ?? []).map((run) => ({ check_runs: [run] })));
    expect(path).toMatch(/^repos\/owner\/sample\/(issues|pulls)\?state=open&per_page=100$/);
    return JSON.stringify((path.includes("/pulls?") ? pulls : issues).map((item) => [item]));
  };
  return { gh, reads, writes };
}

function runCheck(fake: Fake, changes: object = {}) {
  const { gh, reads, writes } = fakeGh(fake);
  const message = staleWork({ ...options, ...changes }, gh, now);
  const body = writes[0]?.find((arg) => arg.startsWith("body="))?.slice(5) ?? "";
  return { message, reads, writes, body };
}

const openCommand = [
  "api", "--method", "POST", "repos/owner/sample/issues",
  "-f", "title=Sandcastle stale work", "-f", expect.stringMatching(/^body=/),
];
const updateCommand = (number: number) =>
  ["api", "--method", "PATCH", `repos/owner/sample/issues/${number}`, "-f", expect.stringMatching(/^body=/)];
const closeCommand = (number: number) =>
  ["api", "--method", "PATCH", `repos/owner/sample/issues/${number}`, "-f", "state=closed", "-f", "state_reason=completed"];

test("a stale issue opens one alert issue", () => {
  const { message, writes, body } = runCheck({ issues: [issue(1), issue(2, { updated_at: hoursAgo(50) })] });
  expect(writes).toEqual([openCommand]);
  expect(body).toContain("issues/1)");
  expect(body).toContain("`Task 1`");
  expect(body).toContain(hoursAgo(25));
  expect(body.indexOf("issues/2)")).toBeLessThan(body.indexOf("issues/1)"));
  expect(message).toBe("2 stale item(s): #2, #1. The alert issue #99 is open.");
});

test.each([
  ["success", [check("success")]],
  ["success, neutral and skipped", [check("success"), check("neutral"), check("skipped")]],
])("a stale pull request with the checks %s is in the alert", (_name, runs) => {
  const { writes, body } = runCheck({ pulls: [pull(3)], checks: { sha3: runs } });
  expect(writes).toEqual([openCommand]);
  expect(body).toContain("issues/3)");
});

test.each([
  ["no checks", []],
  ["a failed check on a later page", [check("success"), check("failure")]],
  ["a cancelled check", [check("cancelled")]],
  ["a check that runs", [check("success"), check(null, "in_progress")]],
  ["an unfinished check with an old result", [check("success", "queued")]],
])("a stale pull request with %s is ignored", (_name, runs) => {
  expect(runCheck({ pulls: [pull(3)], checks: { sha3: runs } }).writes).toEqual([]);
});

test("recent items are ignored, and the limit is more than stale-hours", () => {
  const items = {
    issues: [issue(1, { updated_at: hoursAgo(1) }), issue(2, { updated_at: hoursAgo(24) })],
    pulls: [pull(3, { updated_at: hoursAgo(24) })],
    checks: { sha3: [check("success")] },
  };
  const { message, reads, writes } = runCheck(items);
  expect(writes).toEqual([]);
  expect(message).toBe("There is no stale work.");
  expect(reads.join()).not.toContain("check-runs");
  expect(runCheck(items, { staleHours: 23.5 }).message).toContain("#2, #3");
});

test("an issue without the label and a pull request in the issue list are ignored", () => {
  const issues = [issue(1, { labels: [{ name: "bug" }] }), issue(3, { pull_request: {} })];
  expect(runCheck({ issues }).writes).toEqual([]);
});

test("the caller sets the label, and the label has no case", () => {
  const issues = [issue(1), issue(2, { labels: [{ name: "bug" }, { name: "Agent" }] })];
  expect(runCheck({ issues }, { label: "agent" }).message).toContain(": #2.");
});

test("an open alert issue is updated, not duplicated", () => {
  const { body: original } = runCheck({ issues: [issue(2)] });
  const existing = alert(5, { body: original.replaceAll("\n", "\r\n") + "\r\n" });
  const { message, writes, body } = runCheck({ issues: [existing, issue(1)] });
  expect(writes).toEqual([updateCommand(5)]);
  expect(body).toContain("issues/1)");
  expect(body).not.toContain("issues/2)");
  expect(message).toContain("The alert issue #5 is open.");
});

test("no stale work closes the alert issue", () => {
  const { message, writes } = runCheck({ issues: [issue(1, { updated_at: hoursAgo(1) }), alert(5)] });
  expect(writes).toEqual([closeCommand(5)]);
  expect(message).toBe("There is no stale work. The alert issue #5 is closed.");
});

test("the alert issue is not stale work, also when it has the label", () => {
  expect(runCheck({ issues: [alert(5, { labels: [{ name: "Sandcastle" }] })] }).writes).toEqual([closeCommand(5)]);
});

test("GitHub removes the spaces around a title, so the script does the same", () => {
  const alertTitle = `  ${options.alertTitle}\n`;
  expect(runCheck({ issues: [issue(1)] }, { alertTitle }).writes).toEqual([openCommand]);
  expect(runCheck({ issues: [issue(1), alert(5)] }, { alertTitle }).writes).toEqual([updateCommand(5)]);
});

test.each([
  ["a person", { user: person }],
  ["a deleted user", { user: null }],
  ["another workflow", { body: "Report from a different workflow." }],
  ["a workflow that quotes the alert", { body: `Report:\n${alertFooter}\nEnd of report.` }],
  ["a workflow with no issue text", { body: null }],
])("no write to an issue with the alert title from %s", (_name, changes) => {
  const other = alert(4, changes);
  expect(runCheck({ issues: [other] }).writes).toEqual([]);
  expect(runCheck({ issues: [other, issue(1)] }).writes).toEqual([openCommand]);
  expect(runCheck({ issues: [other, alert(5)] }).writes).toEqual([closeCommand(5)]);
});

test("the alert makes no reference and no mention, because these change other issues", () => {
  const title = "See #7, owner/other#8 and `@sample-user`";
  const { body } = runCheck({ issues: [issue(1, { title })] });
  const text = body.replaceAll(/`[^`\n]*`/g, "");
  expect(body).toContain("`See #7, owner/other#8 and '@sample-user'`");
  expect(text).not.toMatch(/@|owner\/other|(?<!\[)#\d/);
  expect(text).toContain("https://redirect.github.com/owner/sample/issues/1");
  expect(text).not.toContain("//github.com");
});

test("a long list stays below the size limit of an issue", () => {
  const issues = Array.from({ length: 300 }, (_, index) => issue(index + 1, { title: "x".repeat(256) }));
  const { body, message } = runCheck({ issues });
  expect(body.length).toBeLessThan(65_536);
  expect(body).toContain("200 more");
  expect(message).toContain("300 stale item(s)");
});

test("a dry run finds stale work and writes nothing", () => {
  const { message, writes } = runCheck({ issues: [issue(1), alert(5)] }, { dryRun: true });
  expect(writes).toEqual([]);
  expect(message).toBe("dry run: 1 stale item(s): #1. No issue is changed.");
  expect(runCheck({ issues: [alert(5)] }, { dryRun: true }).writes).toEqual([]);
});

test.each([
  ["stale-hours", { staleHours: 0 }],
  ["stale-hours", { staleHours: -1 }],
  ["stale-hours", { staleHours: NaN }],
  ["stale-hours", { staleHours: Infinity }],
  ["alert-title", { alertTitle: " " }],
  ["label", { label: " " }],
])("an incorrect %s is an error before the first request", (name, changes) => {
  const { gh, reads, writes } = fakeGh({ issues: [issue(1), alert(5)] });
  expect(() => staleWork({ ...options, ...changes }, gh, now)).toThrow(name);
  expect([...reads, ...writes]).toEqual([]);
});

test("the alert issue stays open when GitHub gives an error", () => {
  const { gh, writes } = fakeGh({ issues: [alert(5)], pulls: [pull(3)] });
  const failing = (...args: string[]) => {
    if (args.at(-1)!.includes("check-runs")) throw new Error("HTTP 403");
    return gh(...args);
  };
  expect(() => staleWork(options, failing, now)).toThrow("HTTP 403");
  expect(writes).toEqual([]);
});

test("an invalid time of the last change does not close the alert", () => {
  const { gh, writes } = fakeGh({ issues: [alert(5), issue(1, { updated_at: "invalid" })] });
  expect(() => staleWork(options, gh, now)).toThrow("updated_at");
  expect(writes).toEqual([]);
});

function runMain(issues: object[], env: Record<string, string> = {}) {
  const gh = `#!/bin/sh
echo "$*" >> "$LOG"
case "$*" in
  *--method*) echo '{"number":99}'; exit "\${WRITE_STATUS:-0}" ;;
  */issues\\?*) cat "$ISSUES" ;;
  *) echo '[[]]' ;;
esac
`;
  const root = makeRepo({ gh, log: "", "issues.json": JSON.stringify([issues]) });
  const result = run("node", [join(repoRoot, "src/stale-work/stale-work.ts")], {
    PATH: `${root}:${process.env.PATH}`, LOG: join(root, "log"), ISSUES: join(root, "issues.json"),
    GITHUB_REPOSITORY: "owner/sample", STALE_HOURS: "24", ALERT_TITLE: "Old work", LABEL: "Sandcastle", DRY_RUN: "false",
    ...env,
  });
  return { ...result, log: readFileSync(join(root, "log"), "utf8") };
}

test("a failed write does not print the alert text in the log", () => {
  const old = issue(1, { updated_at: "2020-01-01T00:00:00Z", title: "sample title" });
  const { status, output } = runMain([old], { WRITE_STATUS: "1" });
  expect(status).toBe(1);
  expect(output).toContain("::error::");
  expect(output).not.toContain(old.title);
});

test("the script runs outside Actions with the values of the environment", () => {
  // An API reply with large bodies is larger than the default output limit of a child process.
  const old = issue(1, { updated_at: "2020-01-01T00:00:00Z", body: "x".repeat(2_000_000) });
  const opened = runMain([old]);
  expect(opened).toMatchObject({ status: 0, output: expect.stringContaining("::notice::1 stale item(s): #1.") });
  expect(opened.log).toContain("--method POST repos/owner/sample/issues -f title=Old work");
  expect(runMain([old], { DRY_RUN: "true" }).log).not.toContain("--method");
  expect(runMain([old], { STALE_HOURS: "one" })).toMatchObject({
    status: 1, output: expect.stringContaining("::error::"), log: "",
  });
});

const workflow = parse(read(".github/workflows/sandcastle-stale-work.yml"));
const action = parse(read("stale-work/action.yml"));
const permissions = { issues: "write", "pull-requests": "read", checks: "read", contents: "read" };

test("the workflow has the specified inputs and permissions, and passes the inputs to the action", () => {
  expect(Object.keys(workflow.on)).toEqual(["workflow_call"]);
  const { inputs } = workflow.on.workflow_call;
  const defaults = Object.fromEntries(Object.entries<any>(inputs).map(([name, input]) => [name, input.default]));
  const shared = { "stale-hours": 24, "alert-title": "Sandcastle stale work", label: "Sandcastle", "dry-run": false };
  expect(defaults).toEqual({ ...shared, "runs-on": "ubuntu-24.04", "timeout-minutes": 10 });
  expect(workflow.permissions).toEqual({});
  const job = workflow.jobs["stale-work"];
  expect(job.permissions).toEqual(permissions);
  expect(job.steps[0].uses).toBe("$/stale-work");
  expect(job.steps[0].with).toEqual(
    Object.fromEntries(Object.keys(shared).map((name) => [name, `\${{ inputs.${name} }}`])),
  );
  for (const [name, value] of Object.entries(shared)) expect(action.inputs[name].default).toBe(`${value}`);
  expect(action.runs.steps.at(-1).env).toEqual({
    GH_TOKEN: "${{ github.token }}",
    STALE_HOURS: "${{ inputs.stale-hours }}",
    ALERT_TITLE: "${{ inputs.alert-title }}",
    LABEL: "${{ inputs.label }}",
    DRY_RUN: "${{ inputs.dry-run }}",
  });
});

const scheduled = parse(read(".github/workflows/stale-work.yml"));
const selfTest = parse(read(".github/workflows/selftest-stale-work.yml"));
const sampleText = /```yaml\n([\s\S]*?)```/.exec(read("docs/stale-work.md"))![1]!;
const sample = parse(sampleText);

test.each([["the sample caller", sample], ["the caller of this repository", scheduled]])("%s runs each day", (_name, caller) => {
  expect(caller.on.schedule).toEqual([{ cron: expect.stringMatching(/^\d+ \d+ \* \* \*$/) }]);
  expect(caller.concurrency).toBeTruthy();
});

test("the self-test for a pull request makes only dry runs", () => {
  for (const job of Object.values<any>(selfTest.jobs)) expect(job.with["dry-run"]).toBe(true);
});

test.each([["the sample caller", sample], ["the caller of this repository", scheduled], ["the self-test", selfTest]])(
  "%s gives the permissions and uses known inputs",
  (_name, caller) => {
    for (const job of Object.values<any>(caller.jobs)) {
      expect(job.uses).toContain("/.github/workflows/sandcastle-stale-work.yml");
      expect(job.permissions).toEqual(permissions);
      for (const name of Object.keys(job.with ?? {})) expect(workflow.on.workflow_call.inputs).toHaveProperty(name);
    }
  },
);

test("the sample caller passes actionlint", () => {
  const result = runScript("check-actionlint.sh", [makeRepo({ ".github/workflows/stale-work.yml": sampleText })]);
  expect(result).toMatchObject({ status: 0 });
});
