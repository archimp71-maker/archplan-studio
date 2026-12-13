import { Point2D } from '../types';

export function computePolygonArea(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

export function computeCentroid(pts: Point2D[]): Point2D {
  if (pts.length === 0) return { x: 0, y: 0 };
  const sx = pts.reduce((a, p) => a + p.x, 0);
  const sy = pts.reduce((a, p) => a + p.y, 0);
  return { x: sx / pts.length, y: sy / pts.length };
}

export function centerPolygon(pts: Point2D[]): Point2D[] {
  const c = computeCentroid(pts);
  return pts.map((p) => ({ x: Math.round((p.x - c.x) * 100) / 100, y: Math.round((p.y - c.y) * 100) / 100 }));
}

export function scalePolygonToArea(pts: Point2D[], targetAreaSqm: number): Point2D[] {
  const cur = computePolygonArea(pts);
  if (cur <= 0 || targetAreaSqm <= 0) return pts;
  const k = Math.sqrt(targetAreaSqm / cur);
  const c = computeCentroid(pts);
  return pts.map((p) => ({
    x: Math.round((p.x - c.x) * k * 100) / 100,
    y: Math.round((p.y - c.y) * k * 100) / 100,
  }));
}

export function createRectParcel(areaSqm: number, aspect = 1.35): Point2D[] {
  const a = Math.max(50, areaSqm);
  const w = Math.sqrt(a * aspect);
  const h = a / w;
  const hw = Math.round((w / 2) * 100) / 100;
  const hh = Math.round((h / 2) * 100) / 100;
  return [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];
}

/**
 * Simple robust inward setback approximation for convex / mildly concave parcels:
 * shrinks each vertex toward centroid along its local normal / bounding axes.
 */
export function applySetbackToParcel(
  pts: Point2D[],
  frontSetback: number,
  sideSetback: number,
  rearSetback: number
): Point2D[] {
  if (pts.length < 3) return pts;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);

  // Convention: +Y is South (front road), -Y is North (rear / solar direction)
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const scaleX = Math.max(0.25, (w - sideSetback * 2) / w);
  const scaleY = Math.max(0.25, (h - frontSetback - rearSetback) / h);
  const shiftY = (rearSetback - frontSetback) / 2;

  return pts.map((p) => ({
    x: Math.round((cx + (p.x - cx) * scaleX) * 100) / 100,
    y: Math.round((cy + (p.y - cy) * scaleY + shiftY) * 100) / 100,
  }));
}

/**
 * Ramer-Douglas-Peucker polygon simplification for traced cadastral contours.
 */
function simplifyRDP(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 3) return pts;
  let dmax = 0;
  let idx = 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const dist = Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
    if (dist > dmax) {
      dmax = dist;
      idx = i;
    }
  }
  if (dmax > epsilon) {
    const left = simplifyRDP(pts.slice(0, idx + 1), epsilon);
    const right = simplifyRDP(pts.slice(idx), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [a, b];
}

/**
 * Flood-fill from clicked pixel (seedX, seedY) on a cadastral map image to detect
 * the parcel interior, then extract & simplify its outer boundary polygon.
 */
export function autoTraceParcelFromImage(
  img: HTMLImageElement,
  seedNormX: number,
  seedNormY: number,
  tolerance = 36
): Point2D[] {
  const maxDim = 420;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(40, Math.round(img.naturalWidth * scale));
  const h = Math.max(40, Math.round(img.naturalHeight * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  const sx = Math.min(w - 1, Math.max(0, Math.round(seedNormX * w)));
  const sy = Math.min(h - 1, Math.max(0, Math.round(seedNormY * h)));
  const sIdx = (sy * w + sx) * 4;
  const sr = data[sIdx];
  const sg = data[sIdx + 1];
  const sb = data[sIdx + 2];

  const visited = new Uint8Array(w * h);
  const stack: number[] = [sy * w + sx];
  visited[sy * w + sx] = 1;
  const borderPts: Point2D[] = [];

  while (stack.length > 0) {
    const cur = stack.pop()!;
    const cx = cur % w;
    const cy = Math.floor(cur / w);
    let isEdge = false;

    const neighbors = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) {
        isEdge = true;
        continue;
      }
      const ni = ny * w + nx;
      if (visited[ni]) continue;
      const p = ni * 4;
      const diff =
        Math.abs(data[p] - sr) + Math.abs(data[p + 1] - sg) + Math.abs(data[p + 2] - sb);
      if (diff <= tolerance * 3) {
        visited[ni] = 1;
        stack.push(ni);
      } else {
        isEdge = true;
      }
    }
    if (isEdge) {
      borderPts.push({ x: cx / w, y: cy / h });
    }
  }

  if (borderPts.length < 12) return [];

  // Order border points radially around centroid and bin into 64 sectors to get a clean outer hull
  const cent = computeCentroid(borderPts);
  const sectors = 64;
  const farthest: (Point2D & { r: number })[] = new Array(sectors);
  for (const p of borderPts) {
    const ang = Math.atan2(p.y - cent.y, p.x - cent.x);
    const bin = Math.floor(((ang + Math.PI) / (2 * Math.PI)) * sectors) % sectors;
    const r = Math.hypot(p.x - cent.x, p.y - cent.y);
    if (!farthest[bin] || r > farthest[bin].r) {
      farthest[bin] = { x: p.x, y: p.y, r };
    }
  }
  const ordered = farthest.filter(Boolean).map((p) => ({ x: p.x, y: p.y }));
  if (ordered.length < 3) return [];
  const closed = [...ordered, ordered[0]];
  const simplified = simplifyRDP(closed, 0.015);
  return simplified.slice(0, -1);
}

/**
 * Export parcel & setback boundary to standard AutoCAD DXF (meters).
 */
export function exportParcelToDXF(
  parcel: Point2D[],
  setback: Point2D[]
): string {
  const polyEntity = (pts: Point2D[], layer: string) => {
    const lines = [
      '0', 'LWPOLYLINE',
      '8', layer,
      '90', String(pts.length),
      '70', '1',
    ];
    for (const p of pts) {
      // Invert Y so +Y is North in CAD coordinates
      lines.push('10', p.x.toFixed(3), '20', (-p.y).toFixed(3));
    }
    return lines.join('\n');
  };

  return [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$INSUNITS',
    '70', '6', // meters
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    polyEntity(parcel, 'PARCEL_BOUNDARY'),
    ...(setback.length >= 3 ? [polyEntity(setback, 'SETBACK_ENVELOPE')] : []),
    '0', 'ENDSEC',
    '0', 'EOF',
  ].join('\n');
}

export function exportParcelToSVG(
  parcel: Point2D[],
  setback: Point2D[],
  title: string
): string {
  const all = [...parcel, ...setback];
  const minX = Math.min(...all.map((p) => p.x)) - 3;
  const maxX = Math.max(...all.map((p) => p.x)) + 3;
  const minY = Math.min(...all.map((p) => p.y)) - 3;
  const maxY = Math.max(...all.map((p) => p.y)) + 3;
  const w = maxX - minX;
  const h = maxY - minY;
  const toStr = (pts: Point2D[]) => pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  const area = computePolygonArea(parcel).toFixed(1);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX.toFixed(2)} ${minY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}" width="900" height="700">
  <title>${title} — 지적도 벡터 (${area}㎡)</title>
  <rect x="${minX}" y="${minY}" width="${w}" height="${h}" fill="#f8fafc"/>
  <polygon points="${toStr(parcel)}" fill="#dbeafe" fill-opacity="0.5" stroke="#1d4ed8" stroke-width="0.25"/>
  ${setback.length >= 3 ? `<polygon points="${toStr(setback)}" fill="#dcfce7" fill-opacity="0.5" stroke="#15803d" stroke-width="0.2" stroke-dasharray="0.6 0.4"/>` : ''}
</svg>`;
}

export function exportParcelToGeoJSON(parcel: Point2D[], title: string): string {
  const ring = [...parcel, parcel[0]].map((p) => [p.x, -p.y]);
  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            name: title,
            unit: 'meters_local',
            area_sqm: Number(computePolygonArea(parcel).toFixed(2)),
          },
          geometry: { type: 'Polygon', coordinates: [ring] },
        },
      ],
    },
    null,
    2
  );
}
