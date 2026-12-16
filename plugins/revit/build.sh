#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="$ROOT/../dist/revit"
mkdir -p "$DIST"
cp "$ROOT/ArchPlanBridge.addin.template" "$DIST/ArchPlanBridge.addin.template"

YEARS=("${@:-2022 2023 2024 2025 2026}")
# Handle single space-separated arg from default
if [ "${#YEARS[@]}" -eq 1 ] && [[ "${YEARS[0]}" == *" "* ]]; then
  read -r -a YEARS <<< "${YEARS[0]}"
fi

for y in "${YEARS[@]}"; do
  echo "=== Building Revit $y ==="
  dotnet build "$ROOT/src/ArchPlanBridge.csproj" -c Release -p:RevitVersion="$y" --nologo
  mkdir -p "$DIST/$y"
  cp "$ROOT/.build/bin/ArchPlanBridge/$y/Release/ArchPlanBridge.dll" "$DIST/$y/ArchPlanBridge.dll"
done
echo "Done. Outputs in $DIST"
