#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="$ROOT/../dist"
mkdir -p "$DIST/sketchup/archplan_bridge"
cp "$ROOT/archplan_bridge.rb" "$DIST/sketchup/"
cp "$ROOT"/archplan_bridge/*.rb "$DIST/sketchup/archplan_bridge/"

python3 - "$ROOT" "$DIST/ArchPlanBridge_SketchUp.rbz" <<'EOF'
import os, sys, zipfile
root, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as zf:
    zf.write(os.path.join(root, 'archplan_bridge.rb'), 'archplan_bridge.rb')
    sub = os.path.join(root, 'archplan_bridge')
    for fn in sorted(os.listdir(sub)):
        if fn.endswith('.rb'):
            zf.write(os.path.join(sub, fn), f'archplan_bridge/{fn}')
print('Built', out, os.path.getsize(out), 'bytes')
EOF
