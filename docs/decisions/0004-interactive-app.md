# 0004: One interactive app (`aa tui`) over the existing commands

- **Status:** accepted (product owner request, 18 December 2026)
- **Decided by:** Nabeel (product owner)
- **Tracking:** epic #181, issues #182 to #188 (milestone v0.2.0)

## Context

Each `aa` command unlocks the engagement, does one thing and locks it again. That suits scripts, but the product owner asked for one seamless app, like Claude Code or OpenAI Codex: talk to the model, run every feature, choose models from a dropdown and change settings, all in one place.

## Options

1. **Keep the one-shot commands and polish their prompts.** Every step still asks for the passphrase and starts from nothing.
2. **A second implementation of each feature inside a new UI.** Two code paths for every check, audit record and refusal, against the DRY rule.
3. **One app that holds the engagement open and runs each command's own exported code.** The UI is a shell around the functions the commands already use.

## Decision

Option 3, with these choices:

- **The engagement stays open for the session, behind the idle lock.** The app unlocks once and locks on quit, lock, switch, or after `AA_IDLE_LOCK_MINUTES` (default 15) without a key, recorded as `engagement.locked` with reason `exit`, `manual` or `idle`. Work already running finishes before a lock, switch or quit takes effect; if the app quits while an unlock is running, the engagement that opens is locked at once.
- **Every action runs the CLI's own code.** Each command's inner function is exported (`askQuestion`, `mapControls`, `setModel`, `exportMatrix`, `sealPack` and the rest) and the app calls it with the open engagement. The checks, audit records and refusals are the commands' own, including the hosted-provider gate of Amendment A1 and the rule that the model never sets an outcome.
- **No token streaming (FR-21).** An answer is shown only after every quote in it has been checked against its source; the app shows each stage instead.
- **Pure state, thin views.** `packages/ui/src/shell` holds the state in one in-memory store with pure reducers (editor, fuzzy lists, forms, layout) tested with fast-check; the Ink components only draw it. `apps/cli/src/tui` wires the store to the commands.
- **Loaded only when used.** `@aa/ui`, Ink and React load through a literal dynamic import when the app starts, so the other commands start as fast as before.
- **`aa` with no command opens the app in a terminal.** Without a terminal it prints the help as before, so scripts are unchanged.
- **No new dependency.** Ink 8, React 19 and fast-check were already approved.

## Consequences

- The conversation, question history and screen live in memory only and are drawn on the terminal's alternate screen, so nothing of the session is left on disk or in the scrollback (threat model, section 5.11).
- The one-shot commands remain the interface for scripts and CI, with `--json` and stable exit codes.
- A new command needs an action in `apps/cli/src/tui/actions` to appear in the app; the catalog test fails on a duplicate id or slash name.
