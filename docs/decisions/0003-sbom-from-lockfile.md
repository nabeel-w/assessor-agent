# 0003: Generate the SBOM from bun.lock instead of syft

- **Status:** Accepted by the repository owner on 2026-12-16
- **Proposed by:** P7-T1 (release pipeline), after review of PR #97
- **Spec change if accepted:** docs/BUILD-SPEC.md, Package decisions, "Supply chain (CI only)": replace syft with `tools/release` (`bun run release sbom`); task P7-T1: "CycloneDX SBOM from bun.lock"

## Context

The Package decisions table names syft for the CycloneDX SBOM. P7-T1 needs an SBOM attached to every release, and the release pipeline must give the same bytes for two clean builds of one commit.

## Options

1. **syft over the build output.** A third-party binary to pin and download in CI. A Bun standalone binary carries its bundled modules inside one file, which syft does not unpack, so it would list little or nothing of what ships. Run over the source tree instead, it reads `bun.lock` too, but cannot tell shipped packages from build and test tooling. Its output carries a random serial number and the run time, so it needs post-processing to be reproducible.
2. **Generate it in `tools/release` from `bun.lock`** and the installed package manifests, with the parser and licence data that the repo's licence gate already uses.

## Decision (proposed)

Option 2. `bun run release sbom` writes CycloneDX 1.6 JSON:

- every package version in `bun.lock` once, with `scope: required` for the run-time closure of the shipped workspaces and `excluded` for build and test tooling, the licence from the installed `package.json` (or its reviewed override) and the SHA-512 from the lockfile;
- the Bun runtime that every binary embeds, at the version in `.bun-version` (the tool fails if the running Bun differs), as a `required` platform component;
- a `dependencies` graph from the product to the runtime and its direct packages, and from each package to what it requires;
- the time stamp from `SOURCE_DATE_EPOCH` and no serial number, so two builds give the same bytes.

## Evidence

- The review of PR #97 checked the generated SBOM and its golden fixture against the official CycloneDX 1.6 JSON schema with no errors, and found it complete against `bun.lock` (135 of 135 packages, no extras, no duplicate references).
- The release workflow's `reproducible` job compares the SBOM's SHA-256 between two clean builds on every run.

## Consequences

- No third-party binary in CI for the SBOM; one parser for the SBOM, the licence report and the licence gate.
- The SBOM describes the lockfile and the runtime, not the bytes of the binary. syft (or another scanner) can still be run by hand on a binary for a second opinion.
- Not covered yet: the release blocker "SBOM gained an unapproved package" (a diff against the last release's SBOM). It is a separate follow-up task.
