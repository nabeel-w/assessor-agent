# tools/spike: platform spike (P0-T5)

Dev tooling, not product code. It checks the items marked "verify" in BUILD-SPEC, Package decisions,
on the six native runners, and the results are recorded in
[docs/decisions/0001-platform-spike.md](../../docs/decisions/0001-platform-spike.md).

**Repo-check scope.** The product-package rules (crypto APIs only in `packages/crypto`,
`bun:sqlite` only in `packages/store`, network only in `packages/llm`) do not apply here: the spike
exists to exercise `Bun.secrets`, `node:crypto` Argon2id and `bun:sqlite` directly. Nothing here is
imported by product code. The spike still makes no network calls, uses only synthetic data, writes
only to a temporary folder that it deletes, and never prints a secret value (`Bun.secrets` is tested
with a random value that is written, compared in memory and deleted).

## Items

| Item | Checks |
|---|---|
| `bun-runtime` | Bun is at least 1.4.4 |
| `bun-secrets` | `Bun.secrets` set, get, overwrite, delete (`persist: "local"` on Windows); headless Linux reports the passphrase fallback |
| `sqlite-fts5` | SQLite version, FTS5 `contentless_delete`, STRICT tables, the spec's pragmas; `AA_SPIKE_CUSTOM_SQLITE` loads another library first (`Database.setCustomSQLite`, macOS only) |
| `argon2id-node-crypto` | `node:crypto` `argon2Sync` against the RFC 9106 test vector, then timed at m = 64 MiB, t = 3, p = 1 |
| `argon2id-bun-password` | `Bun.password` Argon2id at the same cost, timed, for comparison |
| `ink-render` | Ink renders a bordered component with `renderToString` and `render()` to a non-TTY stream |
| `eml-postal-mime` | postal-mime parses a synthetic multipart message (encoded-word subject, Latin-1 body, attachment) |
| `msg-msgreader` | @kenjiuno/msgreader parses a synthetic `.msg` built in memory with its own CFB writer |
| `tesseract-offline-start` | tesseract.js worker and WASM core start with no language and a local language folder |

The `commander` / `@commander-js/extra-typings` version match is a unit test (`test/versions.test.ts`).

## Run

```sh
bun tools/spike/src/main.ts --mode bun [--out results.json] [--only <item>]...
bun tools/spike/src/build.ts [target]...          # cross-compiles to dist/spike/<target>/
dist/spike/bun-linux-x64/spike --mode compiled
bun tools/spike/src/report.ts results/*.json      # Markdown tables
```

Each item prints one JSON line: `{item, platform, arch, mode, status, detail, durationMs}` with
status `pass`, `fail` or `workaround`. A `fail` is a finding and the run still exits 0.

`build.ts` uses the spec's build options plus the workarounds the spike found (ESM output, a
`react-devtools-core` stub, an embedded tesseract.js worker and inlined WASM); see the decision
record. `.github/workflows/spike.yml` runs it on every change under `tools/spike/`.
