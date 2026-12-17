# Release pipeline

Task P7-T1. The pipeline builds every target twice from clean runners, proves the two builds are
byte for byte identical, writes a CycloneDX SBOM, a licence report and `SHA256SUMS`, signs what
the owner has given it keys for, and leaves a **draft release as a workflow artefact**. It never
publishes anything: creating the GitHub release is a manual step for the owner.

- Workflows: [`.github/workflows/release.yml`](../.github/workflows/release.yml), which calls
  [`.github/workflows/release-sign.yml`](../.github/workflows/release-sign.yml) for the macOS and
  Windows signing jobs
- Tool: [`tools/release`](../tools/release) (`bun run release <command>`)

## When it runs

| Trigger | What happens |
|---|---|
| Push of a tag `v*` (for example `v0.1.0`) | The only run that signs. The tag must equal `v` + the version in `apps/cli/package.json`, and the tagged commit must be reachable from `main`, or the run fails before anything is signed. The signing jobs then wait for a reviewer of the `release` environment. |
| Manual run (Actions, Release, Run workflow) | Unsigned dry run on whatever ref it is started on: build twice, compare, hardened-runtime check, unsigned draft artefact (the offline bundle) and its offline install check on six platforms. |
| Nightly (02:23 UTC, on `main`) | Unsigned: build twice, compare and run the hardened-runtime check, so a product change that breaks reproducibility shows up the next day, not at tag time. No draft artefact. |
| Pull request to `staging` or `main` that changes `tools/release`, `tools/build`, `tools/checks`, `bun.lock` or the workflow | Unsigned dry run, as for a manual run. |

What stops an unreviewed commit from being signed:

- **The tag ruleset** (Owner setup, step 2) limits who can create a `v*` tag at all.
- **The `release` environment** (step 3) holds every signing secret, admits only `v*` tags, and
  makes a second person approve each signing job. That reviewer checks that the run's commit is
  on `main` (Cutting a release, step 3). These two are the gates.
- **The workflow** signs only on a pushed `v*` tag (`SIGNING_EVENT`), and the signing jobs repeat
  that test.
- **The `verify` job's main check** fails when the tagged commit is not reachable from `main`.
  This is defence in depth, not a gate: it runs from the tagged commit's own workflow, so a tag
  on an unreviewed commit could carry a workflow without it, and "on `main`" only means
  "reviewed" while the `main` ruleset (step 1) blocks direct and force pushes.

## Jobs

1. **verify**: `bun run verify`, then the tag and version check, then (on a tag) the check that
   the tagged commit is reachable from `main` (defence in depth, see above).
2. **build (a) and build (b)**: two clean builds on separate fresh `ubuntu-24.04` runners, with no
   cache (`setup-bun` runs with `no-cache: true` in every release job, so not even the Bun
   executable comes from the Actions cache). Each sets `SOURCE_DATE_EPOCH` to the commit time, runs the BUILD-SPEC build (`tools/build`'s
   `Bun.build` options, in a child process with that environment) for all eight targets
   (`bun run release build`), writes `sbom.cdx.json`, `LICENCES.md` and
   `SHA256SUMS`. The build environment also fixes `TZ=UTC` and `LC_ALL=C`; every list the tool
   writes is sorted by code unit, never by locale.
3. **reproducible**: checks every file against its `SHA256SUMS`, then fails unless the two
   `SHA256SUMS` list the same files with the same SHA-256 (`bun run release compare`). This is the
   P7-T1 acceptance criterion "two clean builds produce identical hashes".
4. **hardened-runtime** (`macos-15` for arm64, `macos-15-intel` for x64; every run, no secrets):
   signs each darwin binary ad hoc with the hardened runtime and
   `tools/release/macos/entitlements.plist`, then runs `aa --version` and `aa doctor --offline`.
   It fails unless the JIT is on (a DFG-compile probe). A notice records how the binary behaves
   with no entitlements at all. macOS does not withhold the JIT from an ad-hoc signature, so the
   real entitlement check is **signed-macos** on a tag run (see Decisions).
5. **sign-macos** (`macos-15`, tag only, `release` environment, in `release-sign.yml`):
   codesigns both darwin binaries with the hardened runtime and the entitlements file, then
   notarises them. Each part runs only when its secrets exist, and otherwise prints a notice and
   passes the binaries on unsigned. **signed-macos** (no secrets) then checks each binary on its
   own architecture: `codesign -dvv` must show `Authority=Developer ID Application` and the
   `runtime` flag, then `aa --version`, `aa doctor --offline` and the JIT probe must pass. It runs
   only when sign-macos signed with the certificate, so Bun's own ad-hoc signature, which does
   not apply the JIT restriction, can never pass as the proof.
6. **sign-windows** (in `release-sign.yml`) (`windows-2025`, tag only, `release` environment): Authenticode-signs both
   Windows binaries with an RFC 3161 time stamp, when its secrets exist; otherwise a notice.
7. **draft** (no secrets): assembles the release folder, keeps the unsigned build's checksums as
   `SHA256SUMS.reproducible`, adds the offline bundle's guides (`bun run release bundle`, which
   fails unless every target's binary, the SBOM and the licence report are there), writes the
   final `SHA256SUMS`, and uploads everything as the artefact `assessor-agent-<version>-draft`
   (kept 30 days). The draft is the offline bundle (P7-T2). Outside a tag run the macOS and
   Windows binaries in it are unsigned; the darwin-x64 one still carries Bun's own signature,
   which no longer matches, so re-sign it ad hoc (`codesign --force --sign -`) before it uses
   the keychain (#77 item 4).
8. **bundle-check** (every run that makes a draft, no secrets, six native runners): follows the
   bundle's `INSTALL.md` on each platform. It checks that platform's files against `SHA256SUMS`
   with the platform's own tools (`sha256sum`, `shasum`, PowerShell `Get-FileHash`), then runs
   `aa --version` and `aa doctor --offline` with networking blocked (`sudo unshare --net` on
   Linux, a `pf` rule on macOS that drops all traffic from the user running `aa`, an outbound firewall rule for
   the binary on Windows). The `bundle`, `sandbox` and `ocr` checks must be `ok`. This is the
   P7-T2 acceptance criterion "installs and verifies on all six platforms with networking off".
9. **sign-sums** (tag only, `release` environment, after bundle-check): downloads minisign
   (pinned by SHA-256), signs `SHA256SUMS` and replaces the draft artefact with the signed one. No checkout and no Bun run
   in this job; only the signing step sees the key, which is removed by a trap set before it is
   written.

### Contents of the draft artefact

| File | What it is |
|---|---|
| `bun-<target>/aa` or `aa.exe`, `aa.map` | The binary and its linked source map, for each of the eight targets |
| `sbom.cdx.json` | CycloneDX 1.6 SBOM: the embedded Bun runtime (`required`, version from `.bun-version`), and every package in `bun.lock`, `scope: required` for the run-time closure of the shipped workspaces, `excluded` for build and test tooling; licence and SHA-512 from the lockfile; a `dependencies` graph from the product to the runtime and its direct packages and from each package to what it requires |
| `INSTALL.md` | The offline install guide ([`docs/offline-install.md`](offline-install.md)): checking the bundle, installing on each platform, verifying with `aa doctor --offline` |
| `MODEL-SETUP.md` | The model server guide ([`docs/model-setup.md`](model-setup.md)): llama.cpp `llama-server` (default) and Ollama, set up offline |
| `LICENCES.md` | Licence report: the runtime, totals and every package, with the verdict of the licence gate of `tools/checks` (a package that is missing but not platform-specific fails, as in the gate); then the embedded data, the licence texts shipped and each shipped package's notice files |
| `LICENCE-Apache-2.0.txt` | Full text of each licence in `LICENCE_TEXTS` that the embedded data is under (the OCR pack's `eng` data is Apache-2.0, though its npm package declares MIT) or that a shipped package names (tesseract.js, tesseract.js-core, msgreader, openai and others are Apache-2.0); listed in `LICENCES.md` under Licence texts |
| `third-party/<name>@<version>/` | Each shipped package's own `LICENSE`, `LICENCE`, `COPYING` and `NOTICE` files, copied unchanged, so their copyright lines ship; `LICENCES.md` names the packages that carry none |
| `SHA256SUMS.reproducible` | Checksums of the unsigned, reproducible build |
| `SHA256SUMS` | Checksums of every file in the draft, signed binaries included |
| `SHA256SUMS.minisig` | minisign signature of `SHA256SUMS` (only when the key is set) |

GitHub artefacts do not keep the executable bit: run `chmod +x` on the Linux and macOS binaries
after download.

## Decisions

- **SBOM from `bun.lock`, not syft.** The BUILD-SPEC names syft. The SBOM is instead generated by
  `tools/release` from `bun.lock` and the installed package manifests, with the same parser and
  licence data as the repo's licence gate. Proposed in
  [decision 0003](decisions/0003-sbom-from-lockfile.md), which needs the owner's sign-off.
- **The Bun runtime is in the SBOM by hand.** `bun build --compile` embeds the runtime of the Bun
  that builds, which is not in `bun.lock`. `bun run release sbom` and `licences` fail unless the
  running Bun is the version in `.bun-version`, so the component names what CI ships. Bun is MIT
  licensed but statically links JavaScriptCore and WebKit, which are LGPL-2 (Bun's licence page);
  the SBOM and licence report say so. Whether that needs a notice or relinking offer in the
  release is an owner decision.
- **macOS entitlements: `allow-jit` only.** The BUILD-SPEC requires the JIT entitlement. Bun's
  codesign guide (bun-types docs, `guides/runtime/codesign-macos-executable`) lists four more as
  "optional, but recommended", with no reason: `allow-unsigned-executable-memory`,
  `disable-executable-page-protection` (the broadest exemption, which also covers the previous
  one), `allow-dyld-environment-variables` and `disable-library-validation`. Each weakens the
  hardened runtime, and the guide's own `codesign` command does not turn the hardened runtime on,
  so the list says nothing about what a hardened binary needs. Only `allow-jit` is granted.
  - Evidence so far (PR #97 CI, both architectures): signed ad hoc with the hardened runtime and
    this file, `aa --version`, `aa doctor --offline` and the JIT probe pass (`DFG compiles: 1`).
    Signed ad hoc with the hardened runtime and **no** entitlements, they also run with the JIT
    on, so macOS does not apply the JIT restriction to an ad-hoc signature, and the ad-hoc job
    cannot show that `allow-jit` is enough.
  - The proof is the **signed-macos** job of the first tag run: it runs the JIT probe on the
    Developer-ID-signed arm64 and x64 binaries before anything is published. If it fails, add
    `allow-unsigned-executable-memory` first, then `disable-executable-page-protection` only if
    still needed, and record the failing run here.
  - The JIT probe ([`tools/release/macos/jit-probe.cjs`](../tools/release/macos/jit-probe.cjs)) runs through the binary's embedded Bun
    (`BUN_BE_BUN=1`) and fails unless JavaScriptCore's DFG JIT compiles a hot function; without
    JIT memory JavaScriptCore silently falls back to its interpreter, so "it runs" is not enough.

## Owner setup

Never commit a key or certificate.

Do steps 1 to 3 **before the first `v*` tag is pushed**.

1. **`main` ruleset.** Settings, Rules, Rulesets, New branch ruleset: target the default branch
   (`main`), enforcement Active, rules "Restrict deletions", "Block force pushes", "Require a
   pull request before merging" with at least one required approval ("Dismiss stale pull request
   approvals when new commits are pushed" and "Require approval of the most recent reviewable
   push" ticked), and "Require status checks to pass" with the CI checks. Leave the bypass list
   empty. Without it, "the tagged commit is on `main`" says nothing about review.
2. **Tag ruleset.** New tag ruleset: target tags matching `v*`, enforcement Active, rules
   "Restrict creations", "Restrict updates" and "Restrict deletions". On a repository owned by a
   user account, not an organisation, the bypass list takes roles, GitHub Apps and deploy keys,
   not individual people: add only the **Repository admin** role, and give admin permission only
   to the people who may cut a release. Agents and other contributors then cannot push a `v*` tag.
3. **`release` environment.** Settings, Environments, New environment `release`. Create it before
   the first tag: when a run names an environment that does not exist, GitHub creates it with no
   protection rules, and those jobs run with no reviewer.
   - Deployment branches and tags: "Selected branches and tags", add only the tag rule `v*`.
   - Required reviewers: at least one person who did not write the release (the BUILD-SPEC's two
     humans for release scripts); tick "Prevent self-review".
   - Untick "Allow administrators to bypass configured protection rules". Otherwise the owner, as
     an admin, can approve their own deployment and skip the second person.
   - Put **every signing secret below in this environment's secrets**, not in repository
     secrets, and the variables in its variables. A job without `environment: release` (every
     job a pull request or branch can run) then cannot read them. Delete any copy of them from
     the repository secrets: a job in the environment also sees repository secrets, and every
     other job would too.
4. Add the secrets below to the environment. Each signing step is skipped, with a notice in the
   run, until its secrets exist, so they can be added one at a time.

On a tag run the reviewer gets two approval prompts: `sign-macos` and `sign-windows` together,
then `sign-sums` after `draft`. Approve only after the checks in Cutting a release, step 3.

### minisign (signature over `SHA256SUMS`)

1. On a trusted machine: `minisign -G -p minisign.pub -s minisign.key` (choose a password), or
   `minisign -G -W ...` for a key without a password.
2. Secret `MINISIGN_SECRET_KEY`: the whole content of `minisign.key`.
3. Secret `MINISIGN_PASSWORD`: its password (leave unset for a `-W` key).
4. Environment variable (not secret) `MINISIGN_PUBLIC_KEY`: the public key line from `minisign.pub` (the second
   line, starting `RW`). The workflow verifies the new signature with it.
5. Publish the public key where users will find it (for example `SECURITY.md`) in a separate pull
   request, and keep `minisign.key` offline.

The workflow passes the password on standard input. This path has not run yet, because no key
exists; if the first signed run fails at the password prompt, use a `-W` key.

### macOS code signing and notarisation

Needs an Apple Developer Program membership.

| Name | Kind | Value |
|---|---|---|
| `MACOS_CERTIFICATE_P12` | secret | Base64 of the "Developer ID Application" certificate and private key exported as `.p12` (`base64 -i cert.p12`) |
| `MACOS_CERTIFICATE_PASSWORD` | secret | The `.p12` export password |
| `MACOS_SIGNING_IDENTITY` | secret | The identity name, for example `Developer ID Application: Example Pty Ltd (TEAMID1234)` |
| `APPLE_ID` | secret | Apple ID email used for notarisation |
| `APPLE_TEAM_ID` | secret | The ten-character team id |
| `APPLE_APP_PASSWORD` | secret | An app-specific password for that Apple ID (appleid.apple.com) |

Signing needs the first three; notarisation needs all six. A standalone binary cannot be stapled,
so macOS checks the notarisation ticket online the first time it runs; on a machine with no
network, users clear the quarantine attribute instead ([`docs/offline-install.md`](offline-install.md), macOS).

### Windows Authenticode

| Name | Kind | Value |
|---|---|---|
| `WINDOWS_CERTIFICATE_PFX` | secret | Base64 of the code-signing certificate and key as `.pfx` |
| `WINDOWS_CERTIFICATE_PASSWORD` | secret | The `.pfx` password |
| `AUTHENTICODE_TIMESTAMP_URL` | environment variable, optional | RFC 3161 time-stamp server; default `http://timestamp.digicert.com` |

Publicly trusted code-signing certificates issued since June 2023 keep the private key in
hardware (a token, HSM or cloud signing service) and cannot be exported as a `.pfx`. If yours is
one of those, the `signtool` step has to be replaced by the provider's signing action; open a task
for it rather than weakening the key storage.

## Cutting a release

1. In a pull request, set `version` in `apps/cli/package.json` (the single source of the version).
2. After it is merged to `main`, tag that commit and push the tag (only people the tag ruleset
   allows can): `git tag v0.1.0 && git push origin v0.1.0`. A tag on a commit that is not on
   `main` fails in `verify`.
3. Wait for the Release workflow. The reviewer of the `release` deployments, before approving:
   - confirms that the run's commit is on `main`: open the commit from the run's summary page;
     GitHub lists the branches that contain it under the commit message, and `main` must be one
     (or `git merge-base --is-ancestor <sha> origin/main` after a fetch). Do not rely on the
     `verify` job's own check for this;
   - checks that **verify**, **reproducible** and **hardened-runtime** passed;
   - after the run, reads the notices: any skipped signing step is listed there.
4. Check that **bundle-check** passed on all six platforms. Download the
   `assessor-agent-<version>-draft` artefact and check it: `sha256sum --check SHA256SUMS` and,
   with the public key, `minisign -Vm SHA256SUMS -P <public key>`.
5. Create the GitHub release by hand as a draft, attach the files, review, then publish. Attach
   the bundle as one archive per platform plus the shared files, or as the whole folder; either
   way keep each `bun-<target>/` folder and `SHA256SUMS` side by side (the layout `aa doctor`
   checks) and pack it with the executable bits set (`chmod 755 bun-*/aa` before `tar`), since
   the artefact download drops them.

## Running it locally

```sh
bun run release reproduce --target bun-linux-x64   # two clean builds, compared by SHA-256
bun run release reproduce --target bun-linux-x64 --target bun-darwin-arm64   # --target once per target
bun run release build --out dist/release            # all eight targets; --out may come before or after the targets
bun run release sbom --out dist/release
bun run release licences --out dist/release         # fails on a disallowed licence or a missing package
bun run release bundle --out dist/release           # adds INSTALL.md and MODEL-SETUP.md; needs all eight targets
bun run release checksums --out dist/release
bun run release compare dist/a/SHA256SUMS dist/b/SHA256SUMS
bun run release version --tag v0.1.0
```

Output folders must be under `dist/`. Without `SOURCE_DATE_EPOCH` the tool uses the commit time of
`HEAD`.

## Checking a release yourself

On a Linux x64 machine with the Bun version in `.bun-version`: check out the tag, run
`bun install --frozen-lockfile`, set `SOURCE_DATE_EPOCH=$(git log -1 --format=%ct)`, then run
`build`, `sbom`, `licences` and `checksums` as above, and
`bun run release compare dist/release/SHA256SUMS <draft>/SHA256SUMS.reproducible`. Every file
should match. Linux binaries, the SBOM and the licence report also match the final `SHA256SUMS`;
the macOS and Windows binaries differ from it only by their signatures. (The licence report and
SBOM read installed package manifests, so they are compared on the same host platform as CI.)
