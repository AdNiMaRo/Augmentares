#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
# echo-params — Minimalbeispiel + E2E-Fixture. Echoing test skill.
set -euo pipefail

MESSAGE=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --message) MESSAGE="${2:?--message braucht einen Wert}"; shift 2 ;;
    *) echo "echo-params: unbekanntes Argument: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$MESSAGE" ]]; then
  echo "echo-params: --message fehlt (Pflicht-Parameter)" >&2
  exit 2
fi

echo "$MESSAGE"