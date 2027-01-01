import { readFileSync } from "node:fs";
import { compositeToWorkflow } from "../src/composite-workflow.ts";
import { gitFiles, runLint } from "../src/lint.ts";
import { ensureTool } from "../src/tools.ts";

process.chdir(process.argv[2] ?? ".");
const actionlint = ensureTool("actionlint");
// Do not run pyflakes. Its version is not pinned.
const options = ["-shellcheck", ensureTool("shellcheck"), "-pyflakes", ""];

const workflows = gitFiles(".github/workflows/*.yml", ".github/workflows/*.yaml");
if (workflows.length && runLint(actionlint, [...options, ...workflows])) process.exitCode = 1;

let composites = 0;
for (const file of gitFiles("action.yml", "action.yaml", "*/action.yml", "*/action.yaml")) {
  const workflow = compositeToWorkflow(readFileSync(file, "utf8"), file);
  if (!workflow) continue;
  composites++;
  if (runLint(actionlint, [...options, "-stdin-filename", file, "-"], workflow)) process.exitCode = 1;
}
console.log(`actionlint: ${workflows.length} workflow(s), ${composites} composite action(s)`);
