---
name: Task card
about: One task from docs/BUILD-SPEC.md. One task card = one pull request.
title: "[P?-T?] <task name>"
labels: ["task"]
---

Parent: #<phase epic>

## Task
<copied from the Phases section of docs/BUILD-SPEC.md>

| Field | Value |
|---|---|
| Task id | P?-T? |
| Package(s) | |
| Needs (must be merged first) | |
| Requirements | FR-/SR- ids from docs/PRD.md |
| Review gate | see "Review gates" in docs/BUILD-SPEC.md |

## Acceptance criteria
- [ ] <copied from the task card>

## Definition of done
- [ ] `bun run verify` green; CI green on all required platforms
- [ ] Tests added (unit, golden files, fast-check where it applies); none weakened or skipped
- [ ] PR titled `<type>(<package>): <summary> [<task id>]`, PR template filled in, targets `staging`

## Security checklist
- [ ] No new dependency
- [ ] No new network access outside `packages/llm`
- [ ] No plaintext client data on disk
- [ ] Crypto only in `packages/crypto`, SQL only in `packages/store`
- [ ] Only synthetic fixtures; no real client data
