# ArchPlan Bridge Protocol v1 (local-only, MCP-compatible)

ArchPlan Studio (Electron EXE) runs a **loopback-only** HTTP server. Host plugins
(SketchUp / AutoCAD·ZWCAD·BricsCAD / Revit) connect to it to pull a 3D "scene"
(site analysis, mass study, zoning, space program, schematic plan, sketch-study vectors)
and push geometry back. No internet, no cloud. 100% offline.

## 1. Discovery
- Bind: `127.0.0.1` only. Default port **47800**; if busy the app tries 47801…47809.
- The app writes the actual port to `%APPDATA%\ArchPlan\bridge\port.txt` (plain text, e.g. `47800`).
- Plugins: read `port.txt` first; if missing/unreachable, try 47800…47809 with `GET /health`.
- File fallback (when the app is closed, or HTTP impossible): on every publish the app writes
  - `%APPDATA%\ArchPlan\bridge\scene.json` (full BridgeScene JSON, UTF-8, no BOM)
  - `%APPDATA%\ArchPlan\bridge\scene.lsp`  (full scene as LISP data, see §5)

## 2. HTTP endpoints (all JSON UTF-8 unless noted, CORS not needed)
| Method | Path | Purpose |
|---|---|---|
| GET  | `/health` | `{ "ok":true, "app":"ArchPlan Studio", "version":"3.2.0", "revision":12, "port":47800 }` |
| GET  | `/scene?groups=site,mass` | BridgeScene JSON. `groups` optional (default all). |
| GET  | `/scene.lsp?groups=site,mass` | Same scene as a LISP-readable s-expression (`text/plain; charset=utf-8`). See §5. |
| GET  | `/poll?host=sketchup&after=0` | Heartbeat + command queue. Returns `{ "revision":12, "commands":[Command...] }` with commands whose `seq > after`. |
| POST | `/event` | Plugin → app events (see §4). Returns `{ "ok":true }`. |
| POST | `/mcp` | JSON-RPC 2.0, MCP methods `initialize`, `tools/list`, `tools/call` (used by the in-app local AI agent / tooling). |

`host` values: `sketchup`, `cad`, `revit`.

### Command
```json
{ "seq": 7, "host": "sketchup", "action": "build", "groups": ["site","mass"], "clear": true, "revision": 12 }
```
- `action`: `"build"` (fetch `/scene?groups=…` and (re)build those groups) | `"clear"` (delete those groups) | `"ping"`.
- `clear: true` → delete what was previously built for those groups before rebuilding.
- After executing, plugin POSTs `/event` `{ "host":"sketchup", "type":"ack", "seq":7, "ok":true, "message":"built 42 items" }`.
- Plugins poll every ~2 s only while **Live Link** is ON (toggle in their menu/ribbon). Manual "Build" buttons work without Live Link.

## 3. BridgeScene schema (`archplan.scene/1`)
Units: **meters**. Axes: **x = East, y = North, z = Up**. Origin = parcel centroid.
```ts
interface BridgeScene {
  schema: 'archplan.scene/1';
  units: 'm';
  revision: number;
  project: { name: string; buildingType: string; location: string; generatedAt: string; appVersion: string };
  groups: SceneGroup[];
}
interface SceneGroup {
  id: 'site' | 'mass' | 'zoning' | 'program' | 'plan' | 'study';
  label: string;                 // Korean UI label, e.g. "대지분석"
  levels?: { name: string; z: number }[];   // only in 'mass' (floor levels, e.g. "AP 1F", 0.0)
  layers: SceneLayer[];
}
interface SceneLayer {
  name: string;                  // ASCII only: ^AP_[A-Z0-9_]+$  e.g. "AP_SITE_BOUNDARY"
  color: [number, number, number]; // RGB 0-255
  aci: number;                   // AutoCAD Color Index 1-255
  alpha?: number;                // 0-1 opacity hint (SketchUp/Revit materials); default 1
  items: SceneItem[];
}
type SceneItem =
  | { t: 'pline'; name?: string; pts: [number, number, number][]; closed: boolean }
  | { t: 'prism'; name?: string; pts: [number, number][]; z0: number; z1: number;
      meta?: { zone?: string; area?: number; floor?: string; room?: string } }
  | { t: 'text'; name?: string; at: [number, number, number]; text: string; h: number };
```
- `prism.pts`: simple polygon, counter-clockwise, ≥3 points, last point NOT repeated. Extrude from z0 to z1 (z1 > z0).
- `text.text` may contain Korean (UTF-8). `h` = text height in meters.
- Layer-name prefix per group (hosts rely on it for cleanup):
  `site→AP_SITE_*`, `mass→AP_MASS_*`, `zoning→AP_ZONE_*`, `program→AP_PROG_*`, `plan→AP_PLAN_*`, `study→AP_STUDY_*`.

## 4. Events (plugin → app), `POST /event`
```json
{ "host":"sketchup", "type":"hello", "product":"SketchUp 2024", "pluginVersion":"1.0.0" }
{ "host":"cad", "type":"ack", "seq":7, "ok":true, "message":"..." }
{ "host":"revit", "type":"selection", "data": { "polylines":[ { "pts":[[x,y,z],...], "closed":true } ], "note":"3 faces" } }
```
`selection` = user-selected geometry sent back to ArchPlan (meters, same axes). The app shows it in
Design Study and can apply it as parcel boundary or as study mass outlines.

## 5. LISP scene format (`/scene.lsp`, `scene.lsp`) for AutoCAD / ZWCAD / BricsCAD
One single list, readable with `(read str)`. Strings are double-quoted with `\"` and `\\` escaped.
Numbers are decimals (meters, 3 decimals). Korean text kept as UTF-8.
```lisp
(("revision" . 12)
 ("project" . "프로젝트명")
 ("groups"
   ("site" "대지분석"
     ("AP_SITE_BOUNDARY" 1 255 0 0          ; layer name, aci, r g b
       ("pline" 1 ((0.0 0.0 0.0) (10.0 0.0 0.0) (10.0 8.0 0.0)))   ; closed flag 1/0
       ("prism" (( -5.0 -4.0) (5.0 -4.0) (5.0 4.0) (-5.0 4.0)) 0.0 3.8 "1F")
       ("text" (0.0 0.0 0.0) 1.2 "대지 1,474㎡"))
     ("AP_SITE_SETBACK" 8 128 128 128 ...))
   ("mass" "매스스터디" ...)))
```
i.e. group = `(id label layer...)`, layer = `(name aci r g b item...)`,
item = `("pline" closed pts)` | `("prism" pts2d z0 z1 name)` | `("text" at h string)`.
Group/layer/item order matches the JSON. Omitted groups are simply absent.

## 6. Host build rules
- **Never touch user geometry** that was not created by ArchPlan.
- SketchUp: one top-level group per scene group named `ArchPlan · <label>`; tags = layer names (with color);
  prisms → face + pushpull inside a sub-group per item; plines → edges; text → 3D text or `add_text` label.
  Rebuild deletes the previous group with the same name. Wrap each build in one `start_operation` (single undo).
- CAD: create layers with `aci`; plines → `3DPOLY`/`LWPOLYLINE` (with elevation when planar); prisms →
  closed LWPOLYLINE at z0 extruded by (z1-z0) to a 3DSOLID (`EXTRUDE`) — fallback to `3DFACE` box faces if EXTRUDE fails;
  text → `TEXT`. Rebuild erases all entities on layers with that group prefix.
- Revit: prisms → `DirectShape` (`OST_Mass` for mass group, `OST_GenericModel` otherwise), `ApplicationId="ArchPlan"`,
  `ApplicationDataId="<group>|<layer>|<index>"`, material colored from layer RGB; plines → DirectShape curves (or model lines);
  `mass.levels` → Levels named `AP 1F`… (create only if missing). Feet = meters / 0.3048.
  Rebuild deletes DirectShapes whose ApplicationDataId starts with `<group>|`. One Transaction per build.
