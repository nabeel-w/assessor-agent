# 0005: Repo check hardening (Phase 8)

- **Status:** proposed in the Phase 8 pull request; accepted when the product owner merges it
- **Proposed by:** Phase 8 (epic #167: issues #79, #92, #106)

## Context

`check:deps`, `check:network` and `check:location` read source text, not a syntax tree. Reviews of #73, #83, #99, #104 and #105 found ways past them: JSX text read as code, aliases and computed keys of `Bun`, `process` and `globalThis`, product code importing test code, root `overrides`, a seal writer the store package could re-export, a parse-worker command steerable through writable globals, and release folders reached through links. #79 also asked the owner to decide where child processes may start.

## Options

1. **A TypeScript syntax tree in the checks.** Precise, but needs a parser dependency, against the rule of no new dependencies.
2. **One more token per review round.** Each round finds the next spelling.
3. **A stronger lexer and host tracking, with a rule against hiding a host.** The checks follow each host object (`Bun`, `process`, `globalThis` and its other names) through aliases, `require`, `import()` and destructuring, and refuse any use that hides which property is reached. What text cannot see is recorded below as accepted risk, with the runtime boundary as defence in depth.

## Decision

Option 3:

- **JSX** (`.jsx`, `.tsx`): JSX text and attribute names are blanked like strings; code in braces stays code. A closing tag or `i++ / 2` no longer starts a regex, and a backtick in JSX text no longer opens a template.
- **Hosts** (`tools/checks/src/host-api.ts`): `const B = Bun; B.serve()`, `const { serve } = Bun`, `require("bun").serve()`, `(await import("bun")).serve()`, `export * as B from "bun"`, `global.fetch`, `const { fetch: f } = globalThis` and `const p = process; p.binding()` are reads of the named property. `Object.values(Bun)`, `import("bun").then(…)`, `Bun["plu" + "gin"]`, `Reflect.get(globalThis, "fetch")`, spreads and passing a host on are escapes: `location/host-escape` refuses them in product code (all hosts), and `network/bun-api` refuses an escape of `Bun` in every file outside packages/llm, tests included. Exempt by file: packages/core/src/offline.ts, which pins each refused API by passing `Bun` and `globalThis` to one helper, and the tests that probe it.
- **The Function constructor**: `.constructor` and a `constructor` key are refused in product code (`[].constructor.constructor("…")()`).
- **`typeof fetch`** and a destructured `{ fetch }` parameter, with its uses inside that function, are not network use.
- **Child processes (owner decision asked in #79)**: `node:child_process`, `Bun.spawn`, `Bun.spawnSync`, `Bun.$`, `Bun.openInEditor` and `process.execve` are allowed in product code only in packages/sandbox (`location/spawn`). Tests and tools/ are not product code and may spawn.
- **Product and test code** (#92): a `fixtures/` folder is test code only outside `src/`, and `deps/test-code` refuses a relative or `#src/` import from product code into test code.
- **Seal writer**: in packages/store only src/audit.ts may name `sealWriterOf` (besides its definition in src/store.ts); no other product file may import src/audit.ts or re-export all of src/store.ts (`deps/seal-writer`).
- **`overrides`, `resolutions`, `patchedDependencies`** are refused in every package.json (`approved-deps/resolution`).
- **Parse worker command** (apps/cli/src/wiring.ts): the entry is main.ts beside the module's own `import.meta.dir` (the embedded root in the binary), not `Bun.main`; the executable is `process.execPath` read once at startup (apps/cli/src/startup-exec-path.ts, imported second by main.ts).
- **Release folders**: every delete and write of tools/release goes through `staysInRealDist`, which now also refuses a `dist/` that is itself a link, follows a dangling link to where a write would go, and refuses a path it cannot resolve.

## Accepted risk

- **Computed keys on ordinary objects.** A string key built at run time on an object that is not a host (`Reflect.get(fn, "con" + "structor")`) is not seen. Reaching a refused API that way takes deliberate intent; review is the control, and the parse child refuses the network at run time whatever the source says.
- **What stays reachable in the parse child and the OCR thread** (#106 item 6): `Bun.fetch`, `node:net`, `http`, `https`, `tls`, Bun's built-in undici and a Blob-URL Worker. The checks refuse each by name outside packages/llm; packages/core/src/offline.ts refuses the network APIs in the parse child before anything else loads (main.ts imports it first), and the sandbox starts the child with only its own environment variables. A further runtime boundary for other processes is left for later.
- **Licence texts** (#106 item 8): closed by P7. `licenceTextsToShip` adds the Apache-2.0 text for every shipped package under that licence (the issue named tesseract.js, tesseract.js-core and msgreader), not only for the OCR data, with each package's own notices under third-party/ (tools/release/test/licence-texts.test.ts).

## Consequences

- A new host property to refuse is one name in a pattern's `hostApi`; its aliases, destructuring and module forms come with it.
- Product code names host properties directly (`Bun.file`, `const { argv } = process`); a helper that needs a host object takes the property it uses instead.
- Spawning from a new product package needs a change to this decision.
