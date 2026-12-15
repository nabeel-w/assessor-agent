# Rules for coding agents in this repo
Read docs/BUILD-SPEC.md (the build specification) before any change. One task card = one PR.

Never:
- add, upgrade or swap dependencies (propose in the PR description)
- add network calls outside packages/llm, or any telemetry or hosted service
- write client-derived data to disk unencrypted (temp files, logs, snapshots included)
- use crypto APIs outside packages/crypto, or SQL outside packages/store
- skip, weaken or delete tests or thresholds
- use real client data; use only eval/fixtures
- add native addons, bun:ffi, eval, new Function, computed dynamic imports
- let the model write anything or set an outcome

Always:
- define or reuse schemas in packages/core first; never redefine a type
- return Result<T, AaError> across package boundaries
- add tests (unit, golden, fast-check) with the code
- run `bun run verify` before opening a PR
- keep PRs under ~400 lines of product code
- cite task id and requirement ids in the PR title

If a rule blocks the task, open a draft PR and describe the blocker. Do not work around it.
