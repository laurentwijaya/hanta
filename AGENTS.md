# AGENTS.md

## Conventions

- **Prefer minimal code changes**: touch only what the task requires. No drive-by refactors, reformatting, renames, or "improvements" to unrelated code — the delta should be reviewable as exactly the task.
- **Merge gate (manual)**: private repo on free plan — no enforceable branch protection. Never merge a PR before its `pr` workflow run is green; a red check is blocking, not advisory.
- **Delegate broad exploration**: for multi-file searches or "how does X work across the repo" questions, dispatch the `explore` subagent instead of searching inline — its tool traffic stays out of this transcript. Keep direct `grep`/`read` for single known targets.

## Commit & PR Workflow

- **Commit as you go**: one commit per task/subtask (plan tasks, review fix passes) — not one big end-of-run dump.
- **Before pushing**: run `ruff check .` and `python -m pytest tests/ -q` — the `pr` workflow runs exactly these on every push; a red check is blocking, so catch it locally first.
- **Pushing, merging, and creating PRs stay manual**: only on explicit request.
- **At the end of a run**: suggest a PR title and description for the change, and suggest `/compact` if the run was tool-heavy — the next session resumes at summary size instead of re-reading the full transcript at full price.

## Documentation Context

* Plans and specs (superpowers workflow artifacts) are untracked scratch: never commit them, and delete them once the feature ships — git history is the archive (`git log`/`git show` recovers any past decision).
* Do not read old plans/specs to infer current state: they describe what was *intended at the time*. Prefer current source code, README, and the `docs/` runbooks as authoritative.
* Ownership map: README.md = what the project is + user-facing behavior; `docs/data-collection-runbook.md` = fetch/quota rules + the Lightsail machine; `docs/deploy-runbook.md` = deploy, CI, access & session ops; folder `AGENTS.md` files (`app/`, `strategies/`) = in-folder conventions.
* **Docs follow behavior**: a change that alters anything a doc states as fact — a command, schedule, cost, quota rule, or cross-reference — updates that doc line in the same commit. This is part of the change, not a drive-by edit under the minimal-change rule.
