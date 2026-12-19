# 0007: OS limits on the parse worker, and the bun:ffi exception

- **Status:** proposed in the Phase 9 pull request. #85 asks the security owner to approve the FFI exception; the product owner asked for #85 with FFI on 2026-12-18. Accepted when the product owner merges it.
- **Proposed by:** Phase 9 (epic #168: issues #85, #86)

## Context

The parse worker's memory was limited only by the parent's watchdog, which samples the child's resident memory every 100 ms. A fast allocation can overshoot between samples, and a grandchild's memory is not sampled. On Windows nothing killed the worker's children. #85 asked for an OS limit that holds without sampling: `RLIMIT_DATA` on Linux and macOS, and a Job Object on Windows, which needs native calls the repo did not allow (no `bun:ffi`).

## Options

1. **Keep the watchdog only.** No native code, but the overshoot and the grandchild gap stay.
2. **A native helper binary per platform.** Breaks cross-compiling from one machine and adds a build per target.
3. **`ulimit` through `/bin/sh` on POSIX, and `bun:ffi` to `kernel32.dll` on Windows in one file.** No new dependency and no build change.

## Decision

Option 3:

- **Linux:** the worker starts as `/bin/sh -c 'ulimit -d <KiB> || exit 125; shift; exec /usr/bin/env -i …'`, so `RLIMIT_DATA` (16 GiB, soft and hard) is set before the worker runs any code and is inherited by every process it starts. `env -i` keeps the environment to `AA_PARSE=1`, and the pid stays the same, so the process group is unchanged (`packages/sandbox/src/os-limits.ts`). The limit counts address space, and Bun sizes its own reservations from it: about 60% of the limit at start, up to about 6 GiB. Measured in CI with Bun 1.4 on the OCR golden run from source: 0.7 s with no limit, 5.9 s at 2 GiB, 0.8 s at 4 GiB, a crash after 40 s at 8 GiB, and 0.7 s at 16 and 64 GiB. So the figure is 16 GiB, above Bun's cap, leaving about 10 GiB to allocate.
- **Windows:** right after spawn, before the worker is sent any input, it is put in a Job Object with `KILL_ON_JOB_CLOSE`, `DIE_ON_UNHANDLED_EXCEPTION` and a job memory limit of 2 GiB, which counts committed memory only. Closing the job kills the whole tree (`packages/sandbox/src/job-object.ts`). That file is the only one `check:location` lets use `bun:ffi`; AGENTS.md and BUILD-SPEC note the exception.
- **macOS:** no OS limit. Its shell refuses `ulimit -d`, and its kernel does not apply `RLIMIT_DATA` to `mmap`, where Bun allocates. The worker starts directly, and the watchdog and the process group stay the limit.
- **Fail closed:** where the limit cannot be set (the shell exits 125, or the job cannot be made), the parse is refused with `containment_unavailable`, and `aa doctor` reports it.
- **#86:** a stuck `ps` or `tasklist` is killed after 2 seconds and a sample over 2.5 seconds fails; the reply buffer reserves without committing; a signal to the parent cancels running parses.

## Accepted risk

- **macOS** relies on the watchdog for memory, with its overshoot between samples and no limit on a grandchild.
- **Linux** limits each process, not the tree, and at a high figure because of what Bun reserves (a backstop against runaway allocation, not a tight cap): a tree of grandchildren can each use up to the limit until the time limit ends the parse.
- **A grandchild that calls `setsid`** on Linux or macOS leaves the process group and escapes the kill, though not the Linux data limit.
- **Native calls** in one file: a mistake there runs with the parent's rights. The file is short, covered by tests on Windows in CI (the `sandbox` job), and loads `kernel32.dll` only on Windows.

## Consequences

- CI runs `packages/sandbox` tests on macOS and Windows as well as Linux.
- Any other use of `bun:ffi` still needs its own decision.
