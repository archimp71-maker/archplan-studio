import { MassingSettings, Point2D, RoomItem, SiteParams, ZoneCode } from '../types';
import { applySetbackToParcel, computePolygonArea } from './cadastralVector';

export type PlanLayoutType = 'double_loaded' | 'single_loaded' | 'central_core';
export type DxfArrangeMode = 'side_by_side' | 'stacked_layers';

export interface PlanRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedRoom extends PlanRect {
  id: string;
  name: string;
  zone: ZoneCode;
  targetArea: number;
  drawnArea: number;
  doorSide: 'top' | 'bottom' | 'left' | 'right';
}

export interface FloorPlanData {
  floorIndex: number; // 1-based
  floorLabel: string;
  footprint: PlanRect;
  core: PlanRect;
  corridors: PlanRect[];
  rooms: PlacedRoom[];
}

export interface SchematicPlanResult {
  parcel: Point2D[];
  setback: Point2D[];
  parcelArea: number;
  footprintArea: number;
  floors: FloorPlanData[];
}

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Compute a clean axis-aligned architectural building footprint rectangle
 * inscribed inside the setback polygon, respecting BCR limit.
 */
function computeInscribedFootprint(setback: Point2D[], maxFootprintArea: number): PlanRect {
  const xs = setback.map((p) => p.x);
  const ys = setback.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const fullW = Math.max(4, maxX - minX);
  const fullH = Math.max(4, maxY - minY);

  // Shrink from bounding box until all 4 corners are inside setback (for irregular/polygonal parcels)
  let scale = 1.0;
  for (let step = 0; step < 25; step++) {
    const hw = (fullW * scale) / 2;
    const hh = (fullH * scale) / 2;
    const corners: Point2D[] = [
      { x: cx - hw, y: cy - hh },
      { x: cx + hw, y: cy - hh },
      { x: cx + hw, y: cy + hh },
      { x: cx - hw, y: cy + hh },
    ];
    if (corners.every((c) => pointInPolygon(c, setback))) break;
    scale -= 0.03;
    if (scale < 0.35) break;
  }

  let w = fullW * scale;
  let h = fullH * scale;
  const curArea = w * h;
  if (maxFootprintArea > 20 && curArea > maxFootprintArea) {
    const k = Math.sqrt(maxFootprintArea / curArea);
    w *= k;
    h *= k;
  }

  return {
    x: Math.round((cx - w / 2) * 100) / 100,
    y: Math.round((cy - h / 2) * 100) / 100,
    w: Math.round(w * 100) / 100,
    h: Math.round(h * 100) / 100,
  };
}

interface ExpandRoom {
  id: string;
  name: string;
  zone: ZoneCode;
  area: number;
}

/**
 * Expand rooms cleanly: keep small qty as individual rooms; group large repetitive rooms (e.g. 50 hotel rooms)
 * into clean module blocks so the single-line schematic plan stays legible.
 */
function prepareRoomsForPlan(rooms: RoomItem[]): ExpandRoom[] {
  const out: ExpandRoom[] = [];
  for (const r of rooms) {
    const unitA =
      r.calcMode === 'per_person' && r.persons && r.sqmPerPerson
        ? r.persons * r.sqmPerPerson
        : r.unitArea;
    const totalA = Math.max(2, r.qty * unitA);
    if (r.qty <= 4) {
      for (let i = 0; i < r.qty; i++) {
        out.push({
          id: `${r.id}_${i}`,
          name: r.qty > 1 ? `${r.name} ${i + 1}` : r.name,
          zone: r.zone,
          area: Math.max(2, unitA),
        });
      }
    } else {
      // Group into 2–4 clean zone bays
      const bays = Math.min(4, Math.max(2, Math.round(r.qty / 6)));
      const perBayQty = Math.round(r.qty / bays);
      for (let i = 0; i < bays; i++) {
        out.push({
          id: `${r.id}_b${i}`,
          name: `${r.name} (${perBayQty}실)`,
          zone: r.zone,
          area: totalA / bays,
        });
      }
    }
  }
  return out;
}

/**
 * Squarified binary space partitioning of a rectangle by room target areas.
 */
function partitionRect(
  rect: PlanRect,
  items: ExpandRoom[],
  doorSide: PlacedRoom['doorSide']
): PlacedRoom[] {
  if (items.length === 0 || rect.w <= 0.1 || rect.h <= 0.1) return [];
  if (items.length === 1) {
    const it = items[0];
    return [
      {
        id: it.id,
        name: it.name,
        zone: it.zone,
        targetArea: Math.round(it.area * 10) / 10,
        drawnArea: Math.round(rect.w * rect.h * 10) / 10,
        x: Math.round(rect.x * 100) / 100,
        y: Math.round(rect.y * 100) / 100,
        w: Math.round(rect.w * 100) / 100,
        h: Math.round(rect.h * 100) / 100,
        doorSide,
      },
    ];
  }

  const total = items.reduce((a, b) => a + b.area, 0) || 1;
  let acc = 0;
  let splitIdx = 1;
  for (let i = 0; i < items.length - 1; i++) {
    acc += items[i].area;
    splitIdx = i + 1;
    if (acc >= total * 0.45) break;
  }

  const leftItems = items.slice(0, splitIdx);
  const rightItems = items.slice(splitIdx);
  const leftRatio = Math.max(0.12, Math.min(0.88, leftItems.reduce((a, b) => a + b.area, 0) / total));

  if (rect.w >= rect.h) {
    const w1 = rect.w * leftRatio;
    return [
      ...partitionRect({ x: rect.x, y: rect.y, w: w1, h: rect.h }, leftItems, doorSide),
      ...partitionRect({ x: rect.x + w1, y: rect.y, w: rect.w - w1, h: rect.h }, rightItems, doorSide),
    ];
  } else {
    const h1 = rect.h * leftRatio;
    return [
      ...partitionRect({ x: rect.x, y: rect.y, w: rect.w, h: h1 }, leftItems, doorSide),
      ...partitionRect({ x: rect.x, y: rect.y + h1, w: rect.w, h: rect.h - h1 }, rightItems, doorSide),
    ];
  }
}

/**
 * Distribute rooms across floors using architectural vertical zoning logic:
 * 1F = Z2(공용·진입) + Z5(서비스 일부) + Z1/Z3; Middle = Z1/Z3; Top = Z4(관리) + remaining.
 * Guarantees NO floor is ever left empty by redistributing crowded floors or splitting large blocks across floors.
 */
function distributeRoomsToFloors(rooms: ExpandRoom[], numFloors: number): ExpandRoom[][] {
  const n = Math.max(1, Math.min(12, numFloors));
  const buckets: ExpandRoom[][] = Array.from({ length: n }, () => []);
  if (rooms.length === 0) return buckets;
  if (n === 1) {
    buckets[0] = [...rooms];
    return buckets;
  }

  // If fewer total rooms than floors, split the largest room(s) into multi-floor blocks so every floor has space
  const working: ExpandRoom[] = [...rooms];
  let splitSeq = 0;
  while (working.length < n) {
    working.sort((a, b) => b.area - a.area);
    const largest = working.shift()!;
    const halfArea = Math.max(4, Math.round((largest.area / 2) * 10) / 10);
    const baseName = largest.name.replace(/\s*\(\d+구획\)$/, '');
    splitSeq++;
    working.push(
      { ...largest, id: `${largest.id}_s${splitSeq}a`, name: `${baseName} (A)`, area: halfArea },
      { ...largest, id: `${largest.id}_s${splitSeq}b`, name: `${baseName} (B)`, area: halfArea }
    );
  }

  const z2 = working.filter((r) => r.zone === 'Z2');
  const z5 = working.filter((r) => r.zone === 'Z5');
  const z4 = working.filter((r) => r.zone === 'Z4');
  const main = working.filter((r) => r.zone === 'Z1' || r.zone === 'Z3');

  // Put public entry (Z2) & service (Z5) on 1F, management (Z4) on top floor
  buckets[0].push(...z2, ...z5);
  buckets[n - 1].push(...z4);

  // Fill remaining rooms greedily into the floor with lowest current area (prioritizing empty floors first)
  const sortedMain = [...main].sort((a, b) => b.area - a.area);
  for (const rm of sortedMain) {
    let bestIdx = 0;
    let bestScore = Infinity;
    for (let i = 0; i < n; i++) {
      const sum = buckets[i].reduce((a, b) => a + b.area, 0);
      // Strongly favor still-empty floors first
      const score = buckets[i].length === 0 ? -1e9 + i : sum;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    buckets[bestIdx].push(rm);
  }

  // Guarantee zero empty floors: rebalance from the most populated bucket if any floor is still empty
  for (let i = 0; i < n; i++) {
    if (buckets[i].length > 0) continue;
    let donorIdx = -1;
    let maxLen = 1;
    for (let j = 0; j < n; j++) {
      if (buckets[j].length > maxLen) {
        maxLen = buckets[j].length;
        donorIdx = j;
      }
    }
    if (donorIdx >= 0) {
      // Move the last room (preferring non-Z2 on 1F) into the empty floor
      const donor = buckets[donorIdx];
      let pickIdx = donor.length - 1;
      if (donorIdx === 0) {
        const nonZ2 = donor.findIndex((r) => r.zone !== 'Z2');
        if (nonZ2 >= 0) pickIdx = nonZ2;
      }
      const [moved] = donor.splice(pickIdx, 1);
      buckets[i].push(moved);
    }
  }

  return buckets;
}

export function generateSchematicPlan(
  parcel: Point2D[],
  site: SiteParams,
  massing: MassingSettings,
  rooms: RoomItem[],
  layoutType: PlanLayoutType,
  corridorWidth = 2.4
): SchematicPlanResult {
  const parcelArea = computePolygonArea(parcel);
  const setback = applySetbackToParcel(
    parcel,
    massing.frontSetback,
    massing.sideSetback,
    massing.rearSetback
  );
  const maxBcrArea = (parcelArea * site.bcrLimit) / 100;
  const footprint = computeInscribedFootprint(setback, maxBcrArea);

  const expanded = prepareRoomsForPlan(rooms);
  const numFloors = Math.max(1, Math.min(10, site.floorsAbove));
  const floorBuckets = distributeRoomsToFloors(expanded, numFloors);

  const cw = Math.max(1.5, Math.min(corridorWidth, footprint.h * 0.28, footprint.w * 0.28));

  const floors: FloorPlanData[] = floorBuckets.map((flRooms, idx) => {
    const { x, y, w, h } = footprint;
    let core: PlanRect;
    const corridors: PlanRect[] = [];
    const placed: PlacedRoom[] = [];

    if (layoutType === 'single_loaded') {
      // North corridor (-Y top), Core on top-left, South-facing rooms below corridor
      const coreW = Math.min(w * 0.22, Math.max(4.5, cw * 2.2));
      const coreH = Math.min(h * 0.35, Math.max(5.0, cw * 2.2));
      core = { x, y, w: coreW, h: coreH };
      corridors.push({ x: x + coreW, y, w: w - coreW, h: cw });
      const southStrip: PlanRect = { x, y: y + Math.max(coreH, cw), w, h: Math.max(1, h - Math.max(coreH, cw)) };
      placed.push(...partitionRect(southStrip, flRooms, 'top'));
    } else if (layoutType === 'central_core') {
      // Central core + perimeter ring corridor + outer rooms (North & South bands)
      const coreW = Math.min(w * 0.32, Math.max(3.6, w * 0.24));
      const coreH = Math.min(h * 0.32, Math.max(3.6, h * 0.24));
      const cx = x + (w - coreW) / 2;
      const cy = y + (h - coreH) / 2;
      core = { x: cx, y: cy, w: coreW, h: coreH };

      // Horizontal ring band around core
      corridors.push({ x, y: cy - cw, w, h: cw });
      corridors.push({ x, y: cy + coreH, w, h: cw });

      const northBand: PlanRect = { x, y, w, h: Math.max(0.8, cy - cw - y) };
      const southBand: PlanRect = { x, y: cy + coreH + cw, w, h: Math.max(0.8, y + h - (cy + coreH + cw)) };
      const westPocket: PlanRect = { x, y: cy, w: Math.max(0.8, cx - x), h: coreH };
      const eastPocket: PlanRect = { x: cx + coreW, y: cy, w: Math.max(0.8, x + w - (cx + coreW)), h: coreH };

      const allBands = [
        { rect: northBand, door: 'bottom' as const },
        { rect: southBand, door: 'top' as const },
        { rect: westPocket, door: 'right' as const },
        { rect: eastPocket, door: 'left' as const },
      ];
      const validBands = allBands.filter((b) => b.rect.w > 1.2 && b.rect.h > 1.2);
      const bands = validBands.length > 0 ? validBands : [allBands[0]];

      const bandTotal = bands.reduce((a, b) => a + b.rect.w * b.rect.h, 0) || 1;
      let cursor = 0;
      bands.forEach((b, bi) => {
        if (cursor >= flRooms.length) return;
        const share = (b.rect.w * b.rect.h) / bandTotal;
        const remaining = flRooms.length - cursor;
        const count =
          bi === bands.length - 1
            ? remaining
            : Math.min(remaining, Math.max(1, Math.round(flRooms.length * share)));
        const slice = flRooms.slice(cursor, cursor + count);
        cursor += slice.length;
        placed.push(...partitionRect(b.rect, slice, b.door));
      });
    } else {
      // Double-loaded corridor (중복도형): Core on left end, central horizontal corridor, North + South room bands
      const coreW = Math.min(w * 0.22, Math.max(4.0, cw * 2.2));
      core = { x, y: y + (h - Math.max(4.5, cw * 2.4)) / 2, w: coreW, h: Math.min(h, Math.max(4.5, cw * 2.4)) };

      const corrY = y + (h - cw) / 2;
      corridors.push({ x: x + coreW, y: corrY, w: w - coreW, h: cw });

      const northStrip: PlanRect = { x: x + coreW, y, w: Math.max(1, w - coreW), h: Math.max(1, corrY - y) };
      const southStrip: PlanRect = { x: x + coreW, y: corrY + cw, w: Math.max(1, w - coreW), h: Math.max(1, y + h - (corrY + cw)) };

      const half = Math.ceil(flRooms.length / 2);
      placed.push(...partitionRect(northStrip, flRooms.slice(0, half), 'bottom'));
      placed.push(...partitionRect(southStrip, flRooms.slice(half), 'top'));
    }

    return {
      floorIndex: idx + 1,
      floorLabel: `${idx + 1}F`,
      footprint,
      core,
      corridors,
      rooms: placed,
    };
  });

  return {
    parcel,
    setback,
    parcelArea,
    footprintArea: footprint.w * footprint.h,
    floors,
  };
}

/**
 * Export full multi-floor schematic single-line floor plan on cadastral parcel to AutoCAD DXF (meters).
 */
export function exportSchematicPlanToDXF(
  plan: SchematicPlanResult,
  arrange: DxfArrangeMode = 'side_by_side'
): string {
  const entities: string[] = [];
  const usedLayers = new Set<string>();

  const registerLayer = (layer: string) => {
    usedLayers.add(layer);
  };

  const addLine = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    registerLayer(layer);
    // Invert Y so +Y is North in CAD coordinates
    entities.push(
      '0', 'LINE', '8', layer,
      '10', x1.toFixed(3), '20', (-y1).toFixed(3),
      '11', x2.toFixed(3), '21', (-y2).toFixed(3)
    );
  };

  const addRect = (layer: string, r: PlanRect, dx = 0) => {
    const x1 = r.x + dx, y1 = r.y, x2 = r.x + r.w + dx, y2 = r.y + r.h;
    addLine(layer, x1, y1, x2, y1);
    addLine(layer, x2, y1, x2, y2);
    addLine(layer, x2, y2, x1, y2);
    addLine(layer, x1, y2, x1, y1);
  };

  const addPoly = (layer: string, pts: Point2D[], dx = 0) => {
    if (pts.length < 3) return;
    registerLayer(layer);
    entities.push('0', 'LWPOLYLINE', '8', layer, '90', String(pts.length), '70', '1');
    for (const p of pts) {
      entities.push('10', (p.x + dx).toFixed(3), '20', (-p.y).toFixed(3));
    }
  };

  const addText = (layer: string, x: number, y: number, height: number, text: string) => {
    registerLayer(layer);
    const clean = text.replace(/[\r\n]/g, ' ');
    entities.push(
      '0', 'TEXT', '8', layer,
      '10', x.toFixed(3), '20', (-y).toFixed(3),
      '40', height.toFixed(2),
      '1', clean
    );
  };

  const parcelMinX = Math.min(...plan.parcel.map((p) => p.x));
  const parcelMaxX = Math.max(...plan.parcel.map((p) => p.x));
  const parcelW = Math.max(15, parcelMaxX - parcelMinX);
  const stepX = parcelW + 8;

  plan.floors.forEach((fl, fi) => {
    const dx = arrange === 'side_by_side' ? fi * stepX : 0;
    const pfx = arrange === 'stacked_layers' ? `${fl.floorLabel}_` : '';

    // Parcel & setback (on 1F or every sheet in side_by_side)
    if (arrange === 'side_by_side' || fi === 0) {
      addPoly('PARCEL_BOUNDARY', plan.parcel, dx);
      addPoly('SETBACK_ENVELOPE', plan.setback, dx);
    }

    // Exterior wall single line
    addRect(`${pfx}PLAN_EXT_WALL`, fl.footprint, dx);

    // Core + X symbol
    addRect(`${pfx}PLAN_CORE_CORRIDOR`, fl.core, dx);
    addLine(`${pfx}PLAN_CORE_CORRIDOR`, fl.core.x + dx, fl.core.y, fl.core.x + fl.core.w + dx, fl.core.y + fl.core.h);
    addLine(`${pfx}PLAN_CORE_CORRIDOR`, fl.core.x + fl.core.w + dx, fl.core.y, fl.core.x + dx, fl.core.y + fl.core.h);
    addText(`${pfx}PLAN_TEXT`, fl.core.x + dx + 0.4, fl.core.y + fl.core.h / 2, 0.5, 'CORE');

    // Corridors
    fl.corridors.forEach((c) => {
      addRect(`${pfx}PLAN_CORE_CORRIDOR`, c, dx);
      addText(`${pfx}PLAN_TEXT`, c.x + dx + c.w * 0.4, c.y + c.h / 2, 0.45, 'CORRIDOR');
    });

    // Rooms + door tick + room label
    fl.rooms.forEach((rm) => {
      addRect(`${pfx}PLAN_INT_WALL`, rm, dx);
      const th = Math.min(0.65, Math.max(0.32, Math.min(rm.w, rm.h) * 0.14));
      addText(`${pfx}PLAN_TEXT`, rm.x + dx + 0.3, rm.y + rm.h * 0.45, th, rm.name);
      addText(`${pfx}PLAN_TEXT`, rm.x + dx + 0.3, rm.y + rm.h * 0.45 + th * 1.4, th * 0.85, `${rm.drawnArea}m2`);

      // Single-line door swing tick (0.9m)
      const d = 0.9;
      if (rm.doorSide === 'bottom') {
        const mx = rm.x + dx + rm.w / 2;
        addLine(`${pfx}PLAN_DOOR`, mx, rm.y + rm.h, mx, rm.y + rm.h - d);
      } else if (rm.doorSide === 'top') {
        const mx = rm.x + dx + rm.w / 2;
        addLine(`${pfx}PLAN_DOOR`, mx, rm.y, mx, rm.y + d);
      } else if (rm.doorSide === 'left') {
        const my = rm.y + rm.h / 2;
        addLine(`${pfx}PLAN_DOOR`, rm.x + dx, my, rm.x + dx + d, my);
      } else {
        const my = rm.y + rm.h / 2;
        addLine(`${pfx}PLAN_DOOR`, rm.x + dx + rm.w, my, rm.x + dx + rm.w - d, my);
      }
    });

    // Floor title & outer dimensions
    addText(
      `${pfx}PLAN_DIM`,
      fl.footprint.x + dx,
      fl.footprint.y - 1.2,
      0.8,
      `${fl.floorLabel} PLAN (${fl.footprint.w.toFixed(1)}m x ${fl.footprint.h.toFixed(1)}m = ${Math.round(plan.footprintArea)}m2)`
    );
  });

  // Dynamically build LAYER table so every emitted layer (including stacked_layers 1F_/2F_ prefixes) is formally declared
  const baseLayerColors: [string, number][] = [
    ['PARCEL_BOUNDARY', 5],
    ['SETBACK_ENVELOPE', 3],
    ['PLAN_EXT_WALL', 7],
    ['PLAN_INT_WALL', 8],
    ['PLAN_CORE_CORRIDOR', 30],
    ['PLAN_DOOR', 4],
    ['PLAN_TEXT', 2],
    ['PLAN_DIM', 1],
  ];
  const colorForLayer = (layerName: string): number => {
    for (const [suffix, aci] of baseLayerColors) {
      if (layerName === suffix || layerName.endsWith(`_${suffix}`)) return aci;
    }
    return 7;
  };
  const declaredOrder: string[] = [];
  for (const [baseName] of baseLayerColors) {
    if (usedLayers.has(baseName)) declaredOrder.push(baseName);
  }
  for (const name of usedLayers) {
    if (!declaredOrder.includes(name)) declaredOrder.push(name);
  }
  const layers: [string, number][] = declaredOrder.map((name) => [name, colorForLayer(name)]);

  const layerTable = [
    '0', 'TABLE', '2', 'LAYER', '70', String(layers.length),
    ...layers.flatMap(([name, color]) => [
      '0', 'LAYER', '2', name, '70', '0', '62', String(color), '6', 'CONTINUOUS',
    ]),
    '0', 'ENDTAB',
  ];

  return [
    '0', 'SECTION', '2', 'HEADER',
    '9', '$INSUNITS', '70', '6',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    ...layerTable,
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    ...entities,
    '0', 'ENDSEC',
    '0', 'EOF',
  ].join('\n');
}
