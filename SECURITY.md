# Security policy

Assessor Agent is built to hold an assessed organisation's most sensitive material. Security reports are welcome and taken seriously.

## Reporting a vulnerability

Please **do not put vulnerability details in a public issue**. Use GitHub's private vulnerability reporting on this repository (Security tab, "Report a vulnerability") where it is enabled. If it is not, open an issue titled "Security contact request" with no details, and a maintainer will arrange a private channel. Include a description, the affected version or commit, and steps to reproduce using synthetic data only.

Never include real client evidence, engagement files, keys, passphrases, prompts or model replies in a report.

## Scope

In scope: anything that lets client-derived data reach disk unencrypted, leave the machine, or appear in logs; ways around the parse sandbox or its limits; ways for evidence content to change tool permissions or outcomes (prompt injection); weaknesses in the key hierarchy, file or column encryption, or the audit chain.

Out of scope, as stated in the threat model: malware already running as the assessor's own user while an engagement is unlocked.

## Design notes

The threat model and the encryption design are in [`docs/BUILD-SPEC.md`](docs/BUILD-SPEC.md) ("Data security and encryption specification"). User-facing security notes will ship in `docs/` with Phase 6.
