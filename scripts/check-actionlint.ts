import { readFileSync } from "node:fs";
import { compositeToWorkflow } from "../src/composite-workflow.ts";
import { gitFiles, runLint } from "../src/lint.ts";
import { selfToLocal } from "../src/self-repository.ts";
import { ensureTool } from "../src/tools.ts";

process.chdir(process.argv[2] ?? ".");
const actionlint = ensureTool("actionlint");
// Do not run pyflakes. Its version is not pinned.
const options = ["-shellcheck", ensureTool("shellcheck"), "-pyflakes", ""];

let status = 0;
function lint(file: string, text: string) {
  status |= runLint(actionlint, [...options, "-stdin-filename", file, "-"], selfToLocal(text, file));
}

const workflows = gitFiles(".github/workflows/*.yml", ".github/workflows/*.yaml");
for (const file of workflows) lint(file, readFileSync(file, "utf8"));

let composites = 0;
for (const file of gitFiles("action.yml", "action.yaml", "*/action.yml", "*/action.yaml")) {
  const workflow = compositeToWorkflow(readFileSync(file, "utf8"), file);
  if (!workflow) continue;
  composites++;
  lint(file, workflow);
}
console.log(`actionlint: ${workflows.length} workflow(s), ${composites} composite action(s)`);
process.exitCode = status;
