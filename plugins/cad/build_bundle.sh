#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="$ROOT/../dist/cad"
mkdir -p "$ROOT/ArchPlanBridge.bundle/Contents"
cp "$ROOT/archplan_bridge.lsp" "$ROOT/ArchPlanBridge.bundle/Contents/archplan_bridge.lsp"
mkdir -p "$DIST/ArchPlanBridge.bundle/Contents"
cp "$ROOT/archplan_bridge.lsp" "$DIST/archplan_bridge.lsp"
cp "$ROOT/ArchPlanBridge.bundle/PackageContents.xml" "$DIST/ArchPlanBridge.bundle/PackageContents.xml"
cp "$ROOT/archplan_bridge.lsp" "$DIST/ArchPlanBridge.bundle/Contents/archplan_bridge.lsp"
echo "CAD bundle staged in $DIST"
