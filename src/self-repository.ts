import { existsSync } from "node:fs";
import { isScalar, parseDocument, visit, type Scalar } from "yaml";

// Change only the prefix so that actionlint reports the original line and column.
export function selfToLocal(text: string, file: string): string {
  if (!text.includes("$/")) return text;
  const result = text.split("");
  visit(parseDocument(text), {
    Pair(_, { key, value }) {
      if (String(key) !== "uses" || !isScalar(value)) return;
      if (!String(value).startsWith("$/")) return;
      result[prefixIndex(text, file, value)] = ".";
    },
  });
  return result.join("");
}

function prefixIndex(text: string, file: string, value: Scalar): number {
  const ref = String(value);
  const [start, end] = value.range!;
  const offset = text.slice(start, end).indexOf("$/");
  if (offset < 0 || !hasTarget(ref.slice(2))) throw new Error(`${file}: ${ref} is not an action or a workflow`);
  return start + offset;
}

/** Gives each path of a workflow or an action of this repository that the text names and that does not exist. */
export function missingTargets(text: string): string[] {
  const names = text.matchAll(/(?<!github\.com\/)(?:tomiwu\/actions\/|(?=\.github\/workflows\/\w))([\w./-]*\w)/g);
  return [...new Set(Array.from(names, ([, path]) => path!))].filter((path) => !hasTarget(path));
}

function hasTarget(path: string): boolean {
  if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(path)) return existsSync(path);
  return existsSync(`${path}/action.yml`) || existsSync(`${path}/action.yaml`);
}
