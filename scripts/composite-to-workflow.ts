// Reads a composite action from stdin and writes a workflow for actionlint to stdout.
import { readFileSync } from "node:fs";
import { compositeToWorkflow } from "../src/composite-workflow.ts";

process.stdout.write(compositeToWorkflow(readFileSync(0, "utf8")));
