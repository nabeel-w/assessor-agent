# 0006: Phase 9 data hardening

- **Status:** proposed in the Phase 9 pull request; accepted when the product owner merges it
- **Proposed by:** Phase 9 (epic #168: issues #91, #100, #102, #103)

## Context

Reviews of Phases 3 to 8 left four questions about the data at rest that needed a decision, not just a fix:

- **#91:** the search-token normal form lowercases but does not case-fold, so `ß` and `ss`, or a Greek final sigma and `σ`, blind to different values.
- **#102:** the hash chain covers only `audit_log`. A sealed row of another table copied back from an older copy of the database still authenticates under DK.
- **#100:** putting back an older database together with its matching older `audit/seal.json` passes every check made inside the data folder.
- **#103:** nothing stopped two `aa` processes from writing one engagement at once.

## Options

1. **Case folding (#91).** Fold case in `normaliseToken`, which means re-indexing every engagement written since v0.1.0; or keep lowercasing and record the gap.
2. **Rows (#102).** Put every table in the hash chain (an entry per row write, a large change to every writer), or record a digest of each table at each lock and check it at the next unlock.
3. **Rollback (#100).** Nothing inside the folder can tell an old copy from a new one, so the anchor has to live outside it: in the OS keychain (written on every append, so it breaks a copied folder on a second machine), or in a record the assessor keeps.
4. **One writer (#103).** A lock file with the process id (stale after a crash), or an OS lock that the OS drops when the process ends.

## Decision

- **#91:** keep lowercasing without case folding. Every index written since v0.1.0 stays valid; a search for `strasse` does not find `Straße`. Recorded in `packages/core/src/search-index.ts`.
- **#102:** each lock writes, in its `engagement.locked` entry, the row count and a SHA-256 over every stored row (every column as stored, sealed ones included) of each table the engagement keeps rows in. The search indexes are left out, being rebuilt from the chunks. The next unlock checks the stored rows against the last such entry; any difference is `SECURITY_TAMPER_DETECTED` (`packages/audit/src/rows.ts`).
- **#100:** `aa audit verify` prints a `record` line, `<entries>:<head>`, for the assessor to keep outside the data folder, and `--expect-head` checks it later. Fewer entries, or a different hash at that entry, is `rolled_back` (exit 2). `aa seal` writes the same pair into the signed manifest.
- **#103:** opening an engagement takes an OS lock on `<data root>/locks/<engagement id>.lock` through SQLite's exclusive locking mode (`fcntl` or `LockFileEx`) and holds it until the session locks. A second process is refused with `USER_CONFLICT` (`packages/store/src/instance-lock.ts`).

## Accepted risk

- **Rows after a crash.** A session that ends with no lock (a crash or a kill) writes no digest, so a change made after it and before the next clean lock is not found.
- **The rollback anchor works only if kept.** An assessor who does not keep the `record` line, or keeps it inside the data folder, has no rollback check.
- **The instance lock covers `aa` only.** Another program writing the database directly is not stopped; it is outside the threat model (section 4).
- **Case.** Searches are case-insensitive for ordinary letters only, not for every Unicode case pair.

## Consequences

- A new table that holds engagement rows goes into `DIGESTED_TABLES`, or the digest misses it.
- Changing the token normal form later needs a migration that re-indexes every engagement.
