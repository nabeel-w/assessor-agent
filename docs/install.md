# Installing Assessor Agent: download and run

> **The installers are unverified for now.** They are not code-signed yet (no Authenticode
> certificate for Windows, no Apple Developer ID for macOS). Windows SmartScreen and macOS
> Gatekeeper will warn that the publisher cannot be verified. Before you run an installer, check
> it against `SHA256SUMS` from the same release. For air-gapped machines, or if you would rather
> not run an unsigned installer, use the archives and [INSTALL.md](offline-install.md).

| Platform | File |
|---|---|
| Windows x64 / arm64 | `assessor-agent-<version>-windows-x64.msi` / `-windows-arm64.msi` |
| macOS Apple silicon / Intel | `assessor-agent-<version>-darwin-arm64.pkg` / `-darwin-x64.pkg` |
| Linux x64 / arm64 (glibc) | `.deb`, `.rpm`, or `assessor-agent-<version>-linux-<arch>-install.sh` |
| Alpine x64 / arm64 (musl) | `.apk`, or `assessor-agent-<version>-linux-<arch>-musl-install.sh` |

## Check the file

```sh
sha256sum --check --ignore-missing SHA256SUMS          # Linux
shasum -a 256 --check --ignore-missing SHA256SUMS      # macOS
```

On Windows, compare `Get-FileHash <file> -Algorithm SHA256` with the file's line in `SHA256SUMS`.

## Install

- **Windows:** run the `.msi`. It installs for your user only by default (no admin rights), or
  for the whole machine with `msiexec /i <file>.msi ALLUSERS=1`. Silent install:
  `msiexec /i <file>.msi /qn`. Uninstall from Apps & features, or `msiexec /x <file>.msi /qn`.
- **macOS:** open the `.pkg`. Because it is unsigned, Control-click it and choose Open. Silent
  install: `sudo installer -pkg <file>.pkg -target /`. To uninstall:
  `sudo /usr/local/assessor-agent/uninstall.sh`.
- **Linux:** `sudo apt install ./<file>.deb`, `sudo dnf install ./<file>.rpm`, or
  `sh <file>-install.sh` (installs to `~/.local` with no root; `--system` for `/usr/local`,
  `--uninstall` to remove, `--non-interactive` to skip setup).
- **Alpine:** `apk add --allow-untrusted <file>.apk`, or the musl `install.sh`.

Installers put the program files and `aa` on your `PATH`, then start `aa setup`. Upgrading or
uninstalling never touches your settings or engagements.
