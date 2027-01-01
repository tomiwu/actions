import { existsSync } from "node:fs";

const SELF_USES = /^(\s*(?:-\s+)?uses:\s*["']?)\$\/([^\s"'#]+)/gm;

/**
 * Changes `uses: $/path` to `uses: ./path`, because actionlint 1.7.12 does not know the self-repository syntax.
 * The length of the text stays the same. Thus actionlint reports the correct positions and checks the inputs.
 * actionlint ignores a local action that does not exist. Thus this function checks the path.
 */
export function selfToLocal(text: string, file: string): string {
  return text.replace(SELF_USES, (_, start: string, path: string) => {
    if (![path, `${path}/action.yml`, `${path}/action.yaml`].some(isYamlFile)) {
      throw new Error(`${file}: $/${path} does not exist in this repository`);
    }
    return `${start}./${path}`;
  });
}

function isYamlFile(path: string): boolean {
  return /\.ya?ml$/.test(path) && existsSync(path);
}
