#!/usr/bin/env bash
# The installer-check job's checks of an installed aa (docs/release.md, Installers): the version,
# `aa doctor --offline --json` with each named check ok, then `aa setup --non-interactive`.
# Usage: aa-checks.sh "<check names>" <command that runs aa, networking blocked> ...
set -euo pipefail
checks="$1"
shift
"$@" --version
out="$("$@" doctor --offline --json)"
echo "$out"
for check in $checks; do
  status="$(jq -r --arg name "$check" '.checks[] | select(.name == $name) | .status' <<<"$out")"
  if [ "$status" != ok ]; then
    echo "::error title=Installer check::$check is ${status:-missing}"
    exit 1
  fi
done
"$@" setup --non-interactive
