# Licence report: assessor-agent 1.2.3

11 third-party packages from bun.lock: 6 shipped in the binary's
run-time closure, 5 used only to build and test it. Licences are
read from each installed package.json and checked against the allow-list of the repo's
licence gate (tools/checks). Platform-specific packages for other hosts are listed but not
checked here; any other package that is not installed fails, as in the gate.

## Runtime

Every binary embeds the Bun runtime 1.4.4. It is not in bun.lock, so the gate
does not check it. Bun is MIT licensed and statically links JavaScriptCore and WebKit
(LGPL-2) and other libraries listed in Bun's licence page.

## Totals

| Licence | Shipped | Dev only |
|---|---|---|
| (MIT OR GPL-3.0-only) | 1 | 0 |
| (none) | 0 | 1 |
| (not installed on this host) | 0 | 1 |
| Apache-2.0 | 2 | 0 |
| GPL-3.0-only | 1 | 0 |
| ISC | 0 | 1 |
| MIT | 2 | 2 |

## Packages

| Package | Version | Licence | Use | Allowed |
|---|---|---|---|---|
| @scope/lint-native | 3.0.0 | (not installed on this host) | dev only | not checked |
| alpha | 1.0.0 | MIT | shipped | yes |
| beta | 1.0.0 | ISC | dev only | yes |
| beta | 2.0.0 | Apache-2.0 | shipped | yes |
| dup | 1.0.0 | MIT | shipped | yes |
| gamma | 1.0.0 | (MIT OR GPL-3.0-only) | shipped | yes |
| lint | 3.0.0 | MIT | dev only | yes |
| maybe | 1.0.0 | MIT | dev only | yes |
| ocr | 2.0.0 | Apache-2.0 | shipped | yes |
| toolonly | 1.0.0 | (none) | dev only | **no** |
| zed | 1.0.0 | GPL-3.0-only | shipped | **no** |
