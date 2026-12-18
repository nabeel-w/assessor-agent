# When CI runs

CI skips runs that have nothing to check, so a change to documentation alone, or a night with no
new commit, starts no builds or tests. Each workflow's first job, `scope`, runs the shared
[`.github/actions/scope`](../.github/actions/scope/action.yml) action and the jobs after it run
only when it says `run=true`. A skipped job reports as skipped, which GitHub counts as passing.

## What counts as documentation only

[`tools/checks/src/ci-scope.ts`](../tools/checks/src/ci-scope.ts) holds the list, with tests:

- everything under `docs/`, `changelog/` and `.github/ISSUE_TEMPLATE/`
- Markdown files at the repo root, such as `AGENTS.md` and `CONTRIBUTING.md`
- `.github/pull_request_template.md` and `.github/CODEOWNERS`

Except the documents that code or tests read, which always run CI: `README.md`,
`docs/providers.md`, `docs/offline-install.md`, `docs/model-setup.md` and
`docs/pilot-support.md`. When code starts reading another document, add it to
`DOCS_READ_BY_CODE` in the same pull request. Markdown inside `packages/`, `apps/` and `tools/`
is measured by the repo checks, so it always runs CI too.

## Workflows

| Workflow | Runs on | Skips |
|---|---|---|
| CI (`ci.yml`) | Pull requests into `staging` and `main`, pushes to `staging`, nightly, by hand | A pull request into `staging` or a push to `staging` whose changes are all documentation. A pull request into `main` always runs in full: it is a release, carries a version bump, and its checks are required by `main`'s ruleset. Merges into `main` start no run, because the release pull request was checked on the same tree. |
| Release (`release.yml`) | `v*` tags, pull requests that touch release tooling, nightly, by hand | Tag, pull request and manual runs never skip. |
| LLM contract (`llm-contract.yml`) | Pushes to `staging` and pull requests that touch `packages/llm`, `packages/core`, `bun.lock` or the workflow; nightly; by hand | Path filters on the triggers: other changes start no run. |
| Evaluation, GPU tuning, platform spike | By hand, or the weekly evaluation | Unchanged. |

**Nightly runs.** CI, Release and LLM contract run nightly on `main`, which changes only when a
release merges. A nightly run whose commit already passed a nightly run of the same workflow in
the last 7 days is skipped, so an unchanged `main` is still checked once a week. When the earlier
runs cannot be read, the run goes ahead.

**Manual runs** never skip.
