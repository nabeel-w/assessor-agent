# Pilot checklist

Task P7-T3's acceptance criterion is that this checklist is signed off. Phase 7's exit criterion
is that a pilot assessor completes a real engagement on their own hardware. Every item below is
checked by a person; the items marked **(owner)** cannot be done by a coding agent.

Copy this file into the pilot's tracking issue and tick items there. Never record client names,
engagement names, file names or findings in that issue; it is public. Use a pilot code (for
example "Pilot A") for the firm.

## 1. Before the pilot starts (maintainers)

- [ ] A tagged release is published with its signed offline bundle: `SHA256SUMS` signed with
      minisign, macOS binaries signed and notarised, Windows binaries Authenticode-signed, SBOM
      and licence report attached (P7-T1, `docs/release.md`). **(owner)**
- [ ] The bundle installs and passes `aa doctor --offline` with networking off on the pilot's
      platforms (the release workflow does this on all six; P7-T2).
- [ ] The bundle carries `INSTALL.md`, `MODEL-SETUP.md`, `PROVIDERS.md` and `SUPPORT.md`.
- [ ] The **Pilot issue** form is live in the repository and GitHub's private vulnerability
      reporting is turned on (Security tab). **(owner)**
- [ ] A maintainer is named to triage pilot issues, with an agreed response time. **(owner)**
- [ ] The security owner and the assessor adviser named in `CODEOWNERS` have read
      `SUPPORT.md`. **(owner)**

## 2. Setting up at the pilot firm (pilot assessor, with a maintainer if wanted)

- [ ] The minisign signature on `SHA256SUMS` is checked on a connected machine, and the files
      again on the offline machine (`INSTALL.md`, steps 1 and 2).
- [ ] `aa` is installed and `aa doctor --offline` shows `bundle`, `sandbox` and `ocr` as `ok`
      with networking off (`INSTALL.md`, step 4).
- [ ] A model server runs on the assessor's hardware or the firm's LAN, set up from
      `MODEL-SETUP.md`, and answers the checks that guide gives (`aa model test`, once the
      release has it).
- [ ] The firm's own approval for running `aa` and the model server on engagement hardware is in
      place. **(owner, with the pilot firm)**
- [ ] The pilot assessor has read `docs/security-notes.md`, and the firm has adapted
      `docs/ai-usage-policy-template.md` (its AI usage policy and the client's agreement to AI
      use) before any real engagement. **(pilot firm)**

## 3. Dry run on synthetic data (pilot assessor)

Use the synthetic evaluation pack only (`packages/eval`); no client material.

- [ ] `aa init` creates an NC engagement; `aa unlock` and `aa lock` work.
- [ ] Evidence is ingested, searched, mapped and reviewed with the commands available in the
      release; items for commands not yet released are ticked when they ship.
- [ ] `aa export --out <path>` writes the controls matrix and report drafts, and `aa seal` and
      `aa audit verify` pass, where the release includes them.
- [ ] `aa destroy` removes the dry-run engagement.

## 4. Support rehearsal (pilot assessor and maintainer)

- [ ] The assessor runs `aa support --out aa-support.md`, reads the whole file, and can account
      for every line against the list in `SUPPORT.md`.
- [ ] The assessor searches the file for the firm's own name and the pilot's client and system
      names (`SUPPORT.md`, "Checking a report yourself"); there are no matches.
- [ ] The assessor opens a **Pilot issue** with that file and a synthetic description, and the
      maintainer can read and triage it.
- [ ] The assessor knows where crash reports are saved, what they hold, and how to delete them
      (`SUPPORT.md`, "Crash reports").
- [ ] The assessor knows that a security problem goes through private reporting, not an issue
      (`SECURITY.md`).

## 5. Real engagement (pilot assessor) **(owner)**

- [ ] The assessor runs a real engagement end to end on their own hardware, with the firm's
      approval, classified within what the firm allows for `aa` (hosted model providers are
      refused for OS, P, S and TS engagements).
- [ ] Every problem is reported through the **Pilot issue** form with an `aa support` report; no
      issue holds client data (the triaging maintainer checks each one and has any that does
      removed at once).
- [ ] The engagement's deliverables were produced from accepted or edited decisions only.
- [ ] Once the engagement is closed, the assessor destroys it with `aa destroy` (or keeps it as
      the firm's retention rules require) and deletes the `crash-reports` folder if they wish.

## 6. Close-out

- [ ] Pilot issues are triaged; any that block a release are labelled and scheduled.
- [ ] The assessor's feedback is recorded without client detail.
- [ ] Sign-off below.

## Sign-off

| Role | Name | Date | Decision |
|---|---|---|---|
| Product owner | | | |
| Security owner | | | |
| Pilot assessor (pilot code only) | | | |
