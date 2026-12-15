# Assessor Agent

A local-first command-line assistant for IRAP assessors. It runs against a model the assessor hosts on their own hardware, keeps every byte of client evidence encrypted at rest, and only ever proposes: the assessor decides every outcome.

The build specification in `docs/BUILD-SPEC.md` is the single source of truth for how this repo is built. Coding agents start with `AGENTS.md`.

Work happens on feature branches that open pull requests into `staging`. `main` only receives reviewed releases from `staging`.
