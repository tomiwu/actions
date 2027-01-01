import { execFileSync } from "node:child_process";

// The author of each issue that a workflow opens with GITHUB_TOKEN.
const BOT = "github-actions[bot]";
const GREEN = ["success", "neutral", "skipped"];
// GitHub permits 65536 characters in an issue and 256 in a title.
const MAX_LINES = 100;

interface Item {
  number: number;
  title: string;
  updated_at: string;
}

interface Issue extends Item {
  user: { login: string } | null;
  labels: { name: string }[];
  pull_request?: object;
}

interface PullRequest extends Item {
  head: { sha: string };
}

interface CheckRuns {
  check_runs: { status: string; conclusion: string | null }[];
}

interface Options {
  repository: string;
  staleHours: number;
  alertTitle: string;
  label: string;
  dryRun: boolean;
}

type Gh = (...args: string[]) => string;

export function staleWork(input: Options, gh: Gh, now = Date.now()): string {
  const options = checkOptions(input);
  const issues = readPages<Issue[]>(`repos/${options.repository}/issues?state=open&per_page=100`, gh)
    .flat()
    .filter((issue) => !issue.pull_request);
  // Another person can open an issue with the same title. Do not change that issue.
  const alert = issues.find((issue) => issue.title === options.alertTitle && issue.user?.login === BOT);
  const items = findStale(issues.filter((issue) => issue !== alert), options, now, gh);
  const numbers = items.map((item) => `#${item.number}`).join(", ");
  const summary = items.length ? `${items.length} stale item(s): ${numbers}.` : "There is no stale work.";
  if (options.dryRun) return `dry run: ${summary} No issue is changed.`;
  return `${summary}${writeAlert(options, alert, items, gh)}`;
}

function checkOptions(options: Options): Options {
  // GitHub removes the spaces around a title. The script must find the same title on the next day.
  const alertTitle = options.alertTitle.trim();
  const label = options.label.trim();
  if (!(options.staleHours > 0)) throw new Error("Set stale-hours to a number that is more than 0.");
  if (!alertTitle) throw new Error("Set alert-title to a text that is not empty.");
  if (!label) throw new Error("Set label to a text that is not empty.");
  return { ...options, alertTitle, label };
}

function readPages<T>(path: string, gh: Gh): T[] {
  return JSON.parse(gh("api", "--paginate", "--slurp", path));
}

function findStale(issues: Issue[], { repository, staleHours, label }: Options, now: number, gh: Gh): Item[] {
  const limit = now - staleHours * 3_600_000;
  const isStale = (item: Item) => Date.parse(item.updated_at) < limit;
  const pulls = readPages<PullRequest[]>(`repos/${repository}/pulls?state=open&per_page=100`, gh).flat();
  return [
    ...issues.filter((issue) => isStale(issue) && hasLabel(issue, label)),
    ...pulls.filter((pull) => isStale(pull) && isGreen(repository, pull.head.sha, gh)),
  ].sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at));
}

function hasLabel(issue: Issue, label: string): boolean {
  return issue.labels.some(({ name }) => name.toLowerCase() === label.toLowerCase());
}

function isGreen(repository: string, sha: string, gh: Gh): boolean {
  const pages = readPages<CheckRuns>(`repos/${repository}/commits/${sha}/check-runs?per_page=100`, gh);
  const runs = pages.flatMap((page) => page.check_runs);
  // The conclusion is null until the check is completed.
  return runs.length > 0 && runs.every((run) => GREEN.includes(run.conclusion ?? ""));
}

function writeAlert(options: Options, alert: Issue | undefined, items: Item[], gh: Gh): string {
  const path = `repos/${options.repository}/issues`;
  if (items.length > 0) {
    const body = `body=${alertBody(options, items)}`;
    const reply = alert
      ? gh("api", "--method", "PATCH", `${path}/${alert.number}`, "-f", body)
      : gh("api", "--method", "POST", path, "-f", `title=${options.alertTitle}`, "-f", body);
    return ` The alert issue #${JSON.parse(reply).number} is open.`;
  }
  if (!alert) return "";
  gh("api", "--method", "PATCH", `${path}/${alert.number}`, "-f", "state=closed", "-f", "state_reason=completed");
  return ` The alert issue #${alert.number} is closed.`;
}

function alertBody({ repository, staleHours, label }: Options, items: Item[]): string {
  // A usual link adds an event to the other issue and changes its time. Then the item is not stale on the next day.
  const lines = items.slice(0, MAX_LINES).map(({ number, title, updated_at }) =>
    `- [#${number}](https://redirect.github.com/${repository}/issues/${number}) ${code(title)}, last change ${updated_at}`);
  if (items.length > MAX_LINES) lines.push(`- ${items.length - MAX_LINES} more`);
  return [
    `These open issues with the label ${code(label)} and green pull requests have no change for more than ${staleHours} hours:`,
    "",
    ...lines,
    "",
    "The stale-work check updates this issue. It closes this issue when no stale work remains.",
    "It does not restart, merge, close or label other issues or pull requests.",
  ].join("\n");
}

/** GitHub does not read references and mentions in a code span. */
function code(text: string): string {
  return `\`${text.replaceAll("`", "'")}\``;
}

if (import.meta.main) {
  const env = process.env;
  try {
    const result = staleWork({
      repository: env.GITHUB_REPOSITORY!,
      staleHours: Number(env.STALE_HOURS),
      alertTitle: env.ALERT_TITLE!,
      label: env.LABEL!,
      // An incorrect value must not write to GitHub.
      dryRun: env.DRY_RUN !== "false",
    }, (...args) => execFileSync("gh", args, {
      encoding: "utf8", maxBuffer: Infinity, stdio: ["ignore", "pipe", "inherit"],
    }));
    console.log(`::notice::${result}`);
  } catch (error) {
    console.log(`::error::${(error as Error).message}`);
    process.exitCode = 1;
  }
}
