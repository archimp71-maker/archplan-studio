#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
rm -rf "$ROOT/plugins/dist"
mkdir -p "$ROOT/plugins/dist"
bash "$ROOT/plugins/sketchup/build_rbz.sh"
bash "$ROOT/plugins/cad/build_bundle.sh"
bash "$ROOT/plugins/revit/build.sh" 2022 2023 2024 2025 2026
cp "$ROOT/plugins/BRIDGE_PROTOCOL.md" "$ROOT/plugins/dist/BRIDGE_PROTOCOL.md"
cp "$ROOT/plugins/sketchup/README_KO.md" "$ROOT/plugins/dist/README_SketchUp_KO.md"
cp "$ROOT/plugins/cad/README_KO.md" "$ROOT/plugins/dist/README_CAD_KO.md"
cp "$ROOT/plugins/revit/README_KO.md" "$ROOT/plugins/dist/README_Revit_KO.md"
echo "All plugins staged in $ROOT/plugins/dist"
