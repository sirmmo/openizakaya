#!/bin/sh
# Refreshes hosts/gm/tabula/ (Tabula's reference library, unchanged) from a checkout of
# openfantasymap/table-protocol, for the MCP host's --tabula flag (docs/GM.md):
#   sh tools/vendor-tabula.sh [/srv/ofm/table-protocol]
set -e
cd "$(dirname "$0")/.."
TP=${1:-/srv/ofm/table-protocol}
rev=$(git -C "$TP" rev-parse --short HEAD 2>/dev/null || echo unknown)
dst=hosts/gm/tabula
rm -rf "$dst"
mkdir -p "$dst/vendor/glassbox"
cp "$TP"/reference/*.js "$dst/"
cp "$TP"/reference/vendor/glassbox/*.js "$dst/vendor/glassbox/"
printf 'Tabula reference library, vendored from openfantasymap/table-protocol at %s by tools/vendor-tabula.sh.\nGPL-3.0-or-later. Do not edit: change table-protocol and vendor again.\n' "$rev" > "$dst/README.md"
echo "vendored table-protocol $rev"
