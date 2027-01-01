# CLAUDE.md

Only rules that a check cannot enforce are here.

- Language: English, ASD-STE100 Simplified Technical English, in code comments, commits, issues and documents.
- This repository is public. Do not write personal data. Do not write names of private repositories.
- Secrets only through masked fields or gitignored files. Never print a secret.
- Read `docs/PRD.md` before you start an issue. Follow the decisions there.
- Keep each caller interface parameterized. Do not hard-code a value that a caller can need to change.
- Run `bash scripts/precommit.sh` before each commit, when the script exists.
- Edit `.github/` only when the issue tells you to.
