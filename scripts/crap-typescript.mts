// Entry point of the CRAP check. See src/crap/cli.ts for the options and the exit codes.
import { runCrap } from "../src/crap/cli.ts";

const result = runCrap(process.argv.slice(2));
if (result.text) console.log(result.text);
process.exitCode = result.code;
