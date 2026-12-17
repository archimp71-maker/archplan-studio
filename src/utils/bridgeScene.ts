/**
 * Builds an `archplan.scene/1` BridgeScene (plugins/BRIDGE_PROTOCOL.md) from ProjectState:
 *   1) site    — parcel boundary, setback line, north arrow, solar envelope outline, site info label
 *   2) mass    — floor-by-floor stepped prisms (podium/tower + solar setback) + Revit levels
 *   3) zoning  — Z1–Z5 spatial volumes distributed across floors
 *   4) program — per-room proportional area blocks arranged beside the site for instant 3D massing study
 *   5) plan    — single-line floor plans (footprint, core, corridors, room outlines & names)
 *   6) study   — vectorized sketch / photo / drawing lines, axes, site outlines, zone polygons & extruded study masses
 *
 * Coordinate system (BRIDGE_PROTOCOL.md §3):
 *   meters; X = East, Y = North, Z = Up; origin = parcel centroid.
 *   Note: ArchPlan internal 2D cadastral uses -Y = North, +Y = South; here we flip Y (`y3d = -y2d`)
 *   and ensure polygon winding is CCW in (+X East, +Y North) for clean SketchUp/CAD/Revit extrusion!
 */
import {
  BridgeScene,
  MassingSettings,
  Point2D,
  ProgramModel,
  ProjectState,
  SceneGroup,
  SceneItem,
  SceneLayer,
  StudyPath,
  StudySource,
  ZoneCode,
} from '../types';
import { applySetbackToParcel, computePolygonArea, createRectParcel } from './cadastralVector';
import { generateSchematicPlan } from './schematicPlan';

export const DEFAULT_BRIDGE_MASSING: MassingSettings = {
  frontSetback: 2.0,
  sideSetback: 1.0,
  rearSetback: 1.5,
  floorHeight: 3.8,
  podiumFloors: 2,
  towerInset: 1.5,
  applySolarSetback: true,
  designDevNotes: '',
};

const ZONE_META: Record<ZoneCode, { label: string; rgb: [number, number, number]; aci: number }> = {
  Z1: { label: 'Z1 핵심', rgb: [50, 94, 107], aci: 5 },
  Z2: { label: 'Z2 공용·진입', rgb: [192, 138, 62], aci: 40 },
  Z3: { label: 'Z3 지원·부대', rgb: [122, 140, 98], aci: 3 },
  Z4: { label: 'Z4 관리·업무', rgb: [165, 82, 63], aci: 1 },
  Z5: { label: 'Z5 서비스·설비', rgb: [107, 101, 96], aci: 8 },
};

function r3(v: number): number {
  const n = Math.round(v * 1000) / 1000;
  return Object.is(n, -0) ? 0 : n;
}

/** Ensure polygon is counter-clockwise in standard (+X right, +Y up) 2D coordinates. */
function ensureCCW(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts;
  let signed2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    signed2 += (b[0] - a[0]) * (b[1] + a[1]); // >0 means CW
  }
  return signed2 > 0 ? pts.slice().reverse() : pts;
}

/** Convert internal cadastral Point2D (Y south) → Bridge 3D XY (Y north), CCW-safe. */
function toBridgeRing(pts: Point2D[]): [number, number][] {
  const raw: [number, number][] = pts.map((p) => [r3(p.x), r3(-p.y)]);
  return ensureCCW(raw);
}

function toBridgePline(pts: Point2D[], z = 0): [number, number, number][] {
  return pts.map((p) => [r3(p.x), r3(-p.y), r3(z)]);
}

function rectToBridgeRing(x: number, y: number, w: number, h: number): [number, number][] {
  // internal rect (x..x+w, y..y+h) with Y down → in Y-up: y ranges [-y-h .. -y]
  return ensureCCW([
    [r3(x), r3(-(y + h))],
    [r3(x + w), r3(-(y + h))],
    [r3(x + w), r3(-y)],
    [r3(x), r3(-y)],
  ]);
}

function rectToBridgePline(x: number, y: number, w: number, h: number, z = 0): [number, number, number][] {
  return rectToBridgeRing(x, y, w, h).map(([px, py]) => [px, py, r3(z)]);
}

/** Transform a StudyPath's image pixel points into Bridge scene meters (X East, Y North). */
export function studyPathToMeters(src: StudySource, path: StudyPath): [number, number][] {
  const cx = src.width / 2;
  const cy = src.height / 2;
  const rad = ((src.rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const mpp = src.metersPerPx > 0 ? src.metersPerPx : 0.05;
  const ox = src.offsetM?.x || 0;
  const oy = src.offsetM?.y || 0;
  return path.pts.map((p) => {
    const dx = (p.x - cx) * mpp;
    const dy = (cy - p.y) * mpp; // image Y down -> scene Y north
    const rx = dx * cos - dy * sin + ox;
    const ry = dx * sin + dy * cos + oy;
    return [r3(rx), r3(ry)];
  });
}

/** Convert study path meters back to internal cadastral Point2D (Y south). */
export function studyPathToCadastral(src: StudySource, path: StudyPath): Point2D[] {
  return studyPathToMeters(src, path).map(([x, y]) => ({ x: r3(x), y: r3(-y) }));
}

export function buildBridgeScene(project: ProjectState, currentModel?: ProgramModel): BridgeScene {
  const massing = project.massing || DEFAULT_BRIDGE_MASSING;
  const parcel =
    project.cadastral?.parcelMeters && project.cadastral.parcelMeters.length >= 3
      ? project.cadastral.parcelMeters
      : createRectParcel(project.site.siteArea || 1500);
  const parcelArea = computePolygonArea(parcel);
  const setback = applySetbackToParcel(parcel, massing.frontSetback, massing.sideSetback, massing.rearSetback);
  const towerBase =
    massing.towerInset > 0
      ? applySetbackToParcel(setback, massing.towerInset, massing.towerInset, massing.towerInset)
      : setback;

  const xs = parcel.map((p) => p.x);
  const ys = parcel.map((p) => -p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(10, maxX - minX);
  const spanY = Math.max(10, maxY - minY);

  // ---------------- 1. SITE (대지분석) ----------------
  const northX = maxX + Math.max(4, spanX * 0.14);
  const northY = maxY - 2;
  const siteInfoText = `${project.projectName || '대지'} · ${Math.round(parcelArea).toLocaleString()}㎡ · 건폐${project.site.bcrLimit}%/용적${project.site.farLimit}%`;
  const siteLayers: SceneLayer[] = [
    {
      name: 'AP_SITE_BOUNDARY',
      color: [165, 82, 63],
      aci: 1,
      items: [
        { t: 'pline', name: '대지경계선', closed: true, pts: toBridgePline(parcel, 0) },
        { t: 'text', name: '대지정보', at: [r3((minX + maxX) / 2), r3(minY - 2.6), 0], h: 1.1, text: siteInfoText },
      ],
    },
    {
      name: 'AP_SITE_SETBACK',
      color: [125, 119, 112],
      aci: 8,
      items: [{ t: 'pline', name: '건축한계선(이격)', closed: true, pts: toBridgePline(setback, 0.02) }],
    },
    {
      name: 'AP_SITE_NORTH',
      color: [40, 38, 36],
      aci: 7,
      items: [
        {
          t: 'pline',
          name: '방위표',
          closed: false,
          pts: [
            [r3(northX), r3(northY - 4), 0],
            [r3(northX), r3(northY + 2), 0],
            [r3(northX - 1.1), r3(northY + 0.3), 0],
          ],
        },
        { t: 'text', name: 'N', at: [r3(northX - 0.5), r3(northY + 2.8), 0], h: 1.2, text: 'N (정북)' },
      ],
    },
  ];
  const siteGroup: SceneGroup = { id: 'site', label: '대지분석', layers: siteLayers };

  // ---------------- 2. MASS (매스스터디) ----------------
  const minYNorthInternal = Math.min(...parcel.map((p) => p.y)); // -Y is north internally
  const floorsAbove = Math.max(1, Math.min(20, project.site.floorsAbove || 3));
  const podiumItems: SceneItem[] = [];
  const towerItems: SceneItem[] = [];
  const solarItems: SceneItem[] = [];
  const levels: { name: string; z: number }[] = [];

  for (let f = 0; f < floorsAbove; f++) {
    const z0 = r3(f * massing.floorHeight);
    const z1 = r3((f + 1) * massing.floorHeight);
    levels.push({ name: `AP ${f + 1}F`, z: z0 });
    const isPodium = f < massing.podiumFloors;
    let pts = isPodium ? setback : towerBase;
    if (massing.applySolarSetback) {
      const reqNorthDist = z1 <= 10 ? 1.5 : z1 / 2;
      const northLimitY = minYNorthInternal + reqNorthDist;
      pts = pts.map((p) => ({ x: p.x, y: Math.max(p.y, northLimitY) }));
    }
    const area = computePolygonArea(pts);
    if (area > 4) {
      const item: SceneItem = {
        t: 'prism',
        name: `${f + 1}F (${Math.round(area)}㎡)`,
        pts: toBridgeRing(pts),
        z0,
        z1,
        meta: { floor: `${f + 1}F`, area: Math.round(area) },
      };
      if (isPodium) podiumItems.push(item);
      else towerItems.push(item);
    }
  }
  levels.push({ name: 'AP RF', z: r3(floorsAbove * massing.floorHeight) });

  if (massing.applySolarSetback) {
    const topH = floorsAbove * massing.floorHeight;
    const northY3d = r3(-minYNorthInternal);
    const setbackAtTop = topH <= 10 ? 1.5 : topH / 2;
    solarItems.push({
      t: 'pline',
      name: '정북 일조권 사선',
      closed: true,
      pts: [
        [r3(minX), r3(northY3d - 1.5), 0],
        [r3(maxX), r3(northY3d - 1.5), 0],
        [r3(maxX), r3(northY3d - setbackAtTop), r3(topH)],
        [r3(minX), r3(northY3d - setbackAtTop), r3(topH)],
      ],
    });
  }

  const massLayers: SceneLayer[] = [];
  if (podiumItems.length) massLayers.push({ name: 'AP_MASS_PODIUM', color: [110, 130, 136], aci: 252, alpha: 0.92, items: podiumItems });
  if (towerItems.length) massLayers.push({ name: 'AP_MASS_TOWER', color: [236, 232, 224], aci: 254, alpha: 0.95, items: towerItems });
  if (solarItems.length) massLayers.push({ name: 'AP_MASS_SOLAR', color: [192, 138, 62], aci: 40, items: solarItems });
  const massGroup: SceneGroup = { id: 'mass', label: '매스스터디', levels, layers: massLayers };

  // ---------------- 3. PLAN + 4. ZONING (단선 평면 & 조닝 볼륨) ----------------
  const plan = generateSchematicPlan(
    parcel,
    project.site,
    massing,
    project.rooms,
    project.planLayoutType || 'double_loaded',
    project.corridorWidth || 2.4
  );

  const zoningByCode: Record<ZoneCode, SceneItem[]> = { Z1: [], Z2: [], Z3: [], Z4: [], Z5: [] };
  const planWallItems: SceneItem[] = [];
  const planCoreItems: SceneItem[] = [];
  const planRoomItems: SceneItem[] = [];
  const planTextItems: SceneItem[] = [];
  const arrangeSideBySide = project.designStudy?.planArrange === 'side_by_side';
  const sideStepX = spanX + 10;

  for (const fl of plan.floors) {
    const zFloor = r3((fl.floorIndex - 1) * massing.floorHeight);
    const zTop = r3(fl.floorIndex * massing.floorHeight - 0.15);
    const planOffsetX = arrangeSideBySide ? (fl.floorIndex - 1) * sideStepX : 0;
    const planZ = arrangeSideBySide ? 0 : zFloor;

    planWallItems.push({
      t: 'pline',
      name: `${fl.floorLabel} 외곽`,
      closed: true,
      pts: rectToBridgePline(fl.footprint.x + planOffsetX, fl.footprint.y, fl.footprint.w, fl.footprint.h, planZ),
    });
    planCoreItems.push({
      t: 'pline',
      name: `${fl.floorLabel} 코어`,
      closed: true,
      pts: rectToBridgePline(fl.core.x + planOffsetX, fl.core.y, fl.core.w, fl.core.h, planZ),
    });
    planTextItems.push({
      t: 'text',
      at: [r3(fl.core.x + planOffsetX + fl.core.w / 2), r3(-(fl.core.y + fl.core.h / 2)), planZ],
      h: 0.55,
      text: `${fl.floorLabel} CORE`,
    });
    for (const cor of fl.corridors) {
      planCoreItems.push({
        t: 'pline',
        name: `${fl.floorLabel} 복도`,
        closed: true,
        pts: rectToBridgePline(cor.x + planOffsetX, cor.y, cor.w, cor.h, planZ),
      });
    }
    for (const rm of fl.rooms) {
      // Zoning 3D block (always stacked in true 3D position inside building mass)
      const zCode: ZoneCode = ZONE_META[rm.zone] ? rm.zone : 'Z1';
      zoningByCode[zCode].push({
        t: 'prism',
        name: `${fl.floorLabel} ${rm.name}`,
        pts: rectToBridgeRing(rm.x, rm.y, rm.w, rm.h),
        z0: zFloor,
        z1: zTop,
        meta: { zone: zCode, floor: fl.floorLabel, room: rm.name, area: Math.round(rm.drawnArea) },
      });
      // Plan outline & room label
      planRoomItems.push({
        t: 'pline',
        name: `${fl.floorLabel} ${rm.name}`,
        closed: true,
        pts: rectToBridgePline(rm.x + planOffsetX, rm.y, rm.w, rm.h, planZ),
      });
      planTextItems.push({
        t: 'text',
        at: [r3(rm.x + planOffsetX + rm.w / 2), r3(-(rm.y + rm.h / 2)), planZ],
        h: Math.max(0.35, Math.min(0.75, Math.min(rm.w, rm.h) * 0.16)),
        text: `${rm.name} ${Math.round(rm.targetArea)}㎡`,
      });
    }
    if (arrangeSideBySide) {
      planTextItems.push({
        t: 'text',
        at: [r3(fl.footprint.x + planOffsetX), r3(-(fl.footprint.y + fl.footprint.h + 2.2)), 0],
        h: 1.0,
        text: `${fl.floorLabel} 평면`,
      });
    }
  }

  const zoningLayers: SceneLayer[] = (Object.keys(ZONE_META) as ZoneCode[])
    .filter((zc) => zoningByCode[zc].length > 0)
    .map((zc) => ({
      name: `AP_ZONE_${zc}`,
      color: ZONE_META[zc].rgb,
      aci: ZONE_META[zc].aci,
      alpha: 0.65,
      items: zoningByCode[zc],
    }));
  const zoningGroup: SceneGroup = { id: 'zoning', label: '조닝', layers: zoningLayers };

  const planCandidates: SceneLayer[] = [
    { name: 'AP_PLAN_WALL', color: [30, 28, 26], aci: 7, items: planWallItems },
    { name: 'AP_PLAN_CORE', color: [165, 82, 63], aci: 1, items: planCoreItems },
    { name: 'AP_PLAN_ROOM', color: [50, 94, 107], aci: 5, items: planRoomItems },
    { name: 'AP_PLAN_TEXT', color: [45, 42, 40], aci: 7, items: planTextItems },
  ];
  const planLayers: SceneLayer[] = planCandidates.filter((l) => l.items.length > 0);
  const planGroup: SceneGroup = { id: 'plan', label: '단선 평면', layers: planLayers };

  // ---------------- 5. PROGRAM (스페이스 프로그램 블록 배열 — 대지 우측에 배치) ----------------
  const progByZone: Record<ZoneCode, SceneItem[]> = { Z1: [], Z2: [], Z3: [], Z4: [], Z5: [] };
  const progOriginX = maxX + Math.max(10, spanX * 0.35);
  let cursorY = maxY;
  const maxRowW = Math.max(24, spanX * 0.9);
  for (const zc of ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'] as ZoneCode[]) {
    const zRooms = project.rooms.filter((r) => r.zone === zc && r.unitArea * r.qty > 0);
    if (!zRooms.length) continue;
    let cursorX = progOriginX;
    let rowMaxH = 0;
    progByZone[zc].push({
      t: 'text',
      at: [r3(progOriginX), r3(cursorY + 1.2), 0],
      h: 0.95,
      text: `${ZONE_META[zc].label} (${Math.round(zRooms.reduce((a, r) => a + r.unitArea * r.qty, 0))}㎡)`,
    });
    for (const r of zRooms) {
      const area = Math.max(4, r.unitArea * r.qty);
      const w = r3(Math.sqrt(area * 1.25));
      const h = r3(area / w);
      if (cursorX > progOriginX && cursorX + w > progOriginX + maxRowW) {
        cursorX = progOriginX;
        cursorY -= rowMaxH + 1.8;
        rowMaxH = 0;
      }
      const x0 = r3(cursorX);
      const y1 = r3(cursorY);
      const y0 = r3(cursorY - h);
      progByZone[zc].push({
        t: 'prism',
        name: `${r.name} (${Math.round(area)}㎡)`,
        pts: ensureCCW([
          [x0, y0],
          [r3(x0 + w), y0],
          [r3(x0 + w), y1],
          [x0, y1],
        ]),
        z0: 0,
        z1: r3(massing.floorHeight),
        meta: { zone: zc, room: r.name, area: Math.round(area) },
      });
      progByZone[zc].push({
        t: 'text',
        at: [r3(x0 + w / 2), r3((y0 + y1) / 2), r3(massing.floorHeight + 0.1)],
        h: Math.max(0.4, Math.min(0.8, Math.min(w, h) * 0.16)),
        text: `${r.name} ${Math.round(area)}㎡`,
      });
      cursorX += w + 1.4;
      if (h > rowMaxH) rowMaxH = h;
    }
    cursorY -= rowMaxH + 4.5;
  }
  const programLayers: SceneLayer[] = (Object.keys(ZONE_META) as ZoneCode[])
    .filter((zc) => progByZone[zc].length > 0)
    .map((zc) => ({
      name: `AP_PROG_${zc}`,
      color: ZONE_META[zc].rgb,
      aci: ZONE_META[zc].aci,
      alpha: 0.8,
      items: progByZone[zc],
    }));
  const programGroup: SceneGroup = { id: 'program', label: '스페이스 프로그램', layers: programLayers };

  // ---------------- 6. STUDY (스케치 / 사진 / 그림 벡터 스터디) ----------------
  const studyLineItems: SceneItem[] = [];
  const studyAxisItems: SceneItem[] = [];
  const studySiteItems: SceneItem[] = [];
  const studyMassItems: SceneItem[] = [];
  const studyZoneByCode: Record<ZoneCode, SceneItem[]> = { Z1: [], Z2: [], Z3: [], Z4: [], Z5: [] };

  const studySources = project.designStudy?.sources || [];
  const activeStudy =
    studySources.find((s) => s.id === project.designStudy?.activeSourceId) || studySources[0];

  if (activeStudy) {
    for (const p of activeStudy.paths) {
      if (p.role === 'ignore' || p.pts.length < 2) continue;
      const pts2 = studyPathToMeters(activeStudy, p);
      if (p.role === 'mass' && p.closed && pts2.length >= 3) {
        const fls = Math.max(1, Math.min(40, p.floors || floorsAbove));
        const h = r3(fls * massing.floorHeight);
        studyMassItems.push({
          t: 'prism',
          name: p.label || `스터디 매스 (${fls}F)`,
          pts: ensureCCW(pts2),
          z0: 0,
          z1: h,
          meta: { floor: `${fls}F` },
        });
      } else if (p.role === 'zone' && p.closed && pts2.length >= 3) {
        const zc: ZoneCode = p.zone && ZONE_META[p.zone] ? p.zone : 'Z1';
        studyZoneByCode[zc].push({
          t: 'prism',
          name: p.label || ZONE_META[zc].label,
          pts: ensureCCW(pts2),
          z0: 0,
          z1: r3(massing.floorHeight),
          meta: { zone: zc },
        });
      } else if (p.role === 'site' && pts2.length >= 3) {
        studySiteItems.push({
          t: 'pline',
          name: p.label || '스케치 대지경계',
          closed: true,
          pts: pts2.map(([x, y]) => [x, y, 0.05]),
        });
      } else if (p.role === 'axis') {
        studyAxisItems.push({
          t: 'pline',
          name: p.label || '배치축',
          closed: p.closed,
          pts: pts2.map(([x, y]) => [x, y, 0.08]),
        });
      } else {
        studyLineItems.push({
          t: 'pline',
          name: p.label || '스케치 선',
          closed: p.closed,
          pts: pts2.map(([x, y]) => [x, y, 0.03]),
        });
      }
    }
  }

  const studyLayers: SceneLayer[] = [];
  if (studySiteItems.length) studyLayers.push({ name: 'AP_STUDY_SITE', color: [165, 82, 63], aci: 1, items: studySiteItems });
  if (studyMassItems.length) studyLayers.push({ name: 'AP_STUDY_MASS', color: [192, 138, 62], aci: 40, alpha: 0.78, items: studyMassItems });
  for (const zc of ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'] as ZoneCode[]) {
    if (studyZoneByCode[zc].length) {
      studyLayers.push({
        name: `AP_STUDY_${zc}`,
        color: ZONE_META[zc].rgb,
        aci: ZONE_META[zc].aci,
        alpha: 0.65,
        items: studyZoneByCode[zc],
      });
    }
  }
  if (studyAxisItems.length) studyLayers.push({ name: 'AP_STUDY_AXIS', color: [50, 94, 107], aci: 5, items: studyAxisItems });
  if (studyLineItems.length) studyLayers.push({ name: 'AP_STUDY_LINE', color: [30, 28, 26], aci: 7, items: studyLineItems });
  const studyGroup: SceneGroup = { id: 'study', label: '스케치 스터디', layers: studyLayers };

  return {
    schema: 'archplan.scene/1',
    units: 'm',
    revision: 0,
    project: {
      name: project.projectName || '신규 건축계획 프로젝트',
      buildingType: currentModel?.title || project.selectedModelCode,
      location: project.location || '',
      generatedAt: new Date().toISOString(),
      appVersion: '3.5.0',
    },
    groups: [siteGroup, massGroup, zoningGroup, programGroup, planGroup, studyGroup],
  };
}

/** Export any BridgeScene (or selected groups) to a clean AutoCAD DXF (meters, 3D polylines + prism top/bottom/edges + text). */
export function bridgeSceneToDxf(scene: BridgeScene, groupIds?: string[]): string {
  const groups = groupIds && groupIds.length ? scene.groups.filter((g) => groupIds.includes(g.id)) : scene.groups;
  const out: string[] = [
    '0', 'SECTION', '2', 'HEADER',
    '9', '$INSUNITS', '70', '6', // meters
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER',
  ];
  const seenLayers = new Set<string>();
  for (const g of groups) {
    for (const l of g.layers) {
      if (seenLayers.has(l.name)) continue;
      seenLayers.add(l.name);
      out.push('0', 'LAYER', '2', l.name, '70', '0', '62', String(l.aci || 7), '6', 'CONTINUOUS');
    }
  }
  out.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');

  const pushLwPoly = (layer: string, pts: [number, number][], z: number, closed: boolean) => {
    out.push('0', 'LWPOLYLINE', '8', layer, '90', String(pts.length), '70', closed ? '1' : '0', '38', z.toFixed(3));
    for (const [x, y] of pts) out.push('10', x.toFixed(3), '20', y.toFixed(3));
  };
  const push3dFace = (layer: string, a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) => {
    out.push(
      '0', '3DFACE', '8', layer,
      '10', a[0].toFixed(3), '20', a[1].toFixed(3), '30', a[2].toFixed(3),
      '11', b[0].toFixed(3), '21', b[1].toFixed(3), '31', b[2].toFixed(3),
      '12', c[0].toFixed(3), '22', c[1].toFixed(3), '32', c[2].toFixed(3),
      '13', d[0].toFixed(3), '23', d[1].toFixed(3), '33', d[2].toFixed(3)
    );
  };

  for (const g of groups) {
    for (const l of g.layers) {
      for (const it of l.items) {
        if (it.t === 'pline' && it.pts.length >= 2) {
          const z0 = it.pts[0][2] || 0;
          const planar = it.pts.every((p) => Math.abs((p[2] || 0) - z0) < 1e-3);
          if (planar) {
            pushLwPoly(l.name, it.pts.map((p) => [p[0], p[1]]), z0, it.closed);
          } else {
            for (let i = 0; i < it.pts.length - (it.closed ? 0 : 1); i++) {
              const a = it.pts[i];
              const b = it.pts[(i + 1) % it.pts.length];
              out.push(
                '0', 'LINE', '8', l.name,
                '10', a[0].toFixed(3), '20', a[1].toFixed(3), '30', (a[2] || 0).toFixed(3),
                '11', b[0].toFixed(3), '21', b[1].toFixed(3), '31', (b[2] || 0).toFixed(3)
              );
            }
          }
        } else if (it.t === 'prism' && it.pts.length >= 3) {
          pushLwPoly(l.name, it.pts, it.z0, true);
          pushLwPoly(l.name, it.pts, it.z1, true);
          for (let i = 0; i < it.pts.length; i++) {
            const a = it.pts[i];
            const b = it.pts[(i + 1) % it.pts.length];
            push3dFace(l.name, [a[0], a[1], it.z0], [b[0], b[1], it.z0], [b[0], b[1], it.z1], [a[0], a[1], it.z1]);
          }
        } else if (it.t === 'text' && it.text) {
          out.push(
            '0', 'TEXT', '8', l.name,
            '10', it.at[0].toFixed(3), '20', it.at[1].toFixed(3), '30', (it.at[2] || 0).toFixed(3),
            '40', (it.h || 0.7).toFixed(3), '1', it.text
          );
        }
      }
    }
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

/** Export prisms in a BridgeScene to Wavefront OBJ (SketchUp / Blender / Rhino / Revit import). */
export function bridgeSceneToObj(scene: BridgeScene, groupIds?: string[]): string {
  const groups = groupIds && groupIds.length ? scene.groups.filter((g) => groupIds.includes(g.id)) : scene.groups;
  const lines: string[] = [`# ArchPlan Studio v3.2 3D Export (meters, Z-up)`, `# Project: ${scene.project.name}`];
  let vOff = 1;
  for (const g of groups) {
    for (const l of g.layers) {
      let idx = 0;
      for (const it of l.items) {
        if (it.t !== 'prism' || it.pts.length < 3) continue;
        idx++;
        lines.push(`o ${l.name}_${idx}`);
        const n = it.pts.length;
        for (const [x, y] of it.pts) lines.push(`v ${x.toFixed(3)} ${y.toFixed(3)} ${it.z0.toFixed(3)}`);
        for (const [x, y] of it.pts) lines.push(`v ${x.toFixed(3)} ${y.toFixed(3)} ${it.z1.toFixed(3)}`);
        for (let i = 1; i < n - 1; i++) {
          lines.push(`f ${vOff} ${vOff + i + 1} ${vOff + i}`);
          lines.push(`f ${vOff + n} ${vOff + n + i} ${vOff + n + i + 1}`);
        }
        for (let i = 0; i < n; i++) {
          const nxt = (i + 1) % n;
          lines.push(`f ${vOff + i} ${vOff + nxt} ${vOff + n + nxt} ${vOff + n + i}`);
        }
        vOff += n * 2;
      }
    }
  }
  return lines.join('\n');
}
