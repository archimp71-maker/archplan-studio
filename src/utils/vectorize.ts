/**
 * ArchPlan Design Study — offline raster → vector engine.
 * Sketch / photo / drawing images are converted into Illustrator-like vector paths:
 *   - linework (centre-line strokes via Zhang–Suen thinning + skeleton tracing)
 *   - closed shapes (enclosed regions "Live Paint" style + filled marker blobs)
 * Pure TypeScript, no network, no WASM. Runs in the renderer on a downscaled image.
 */
import { Point2D, StudyPath, StudyRole, StudySourceKind, ZoneCode } from '../types';

export interface VectorizeOptions {
  kind: StudySourceKind;
  detail: number; // 1 (coarse) … 10 (fine)
  orthoSnap: boolean;
  defaultFloors?: number;
}

export interface VectorizeResult {
  width: number;
  height: number;
  paths: StudyPath[];
  stats: { lines: number; shapes: number; ms: number; dominantAngleDeg: number };
}

export const ZONE_HEX: Record<ZoneCode, string> = {
  Z1: '#325e6b',
  Z2: '#c08a3e',
  Z3: '#7a8c62',
  Z4: '#a5523f',
  Z5: '#6b6560',
};

export const ZONE_NAME: Record<ZoneCode, string> = {
  Z1: 'Z1 핵심',
  Z2: 'Z2 공용·진입',
  Z3: 'Z3 지원·부대',
  Z4: 'Z4 관리·업무',
  Z5: 'Z5 서비스·설비',
};

// ---------------------------------------------------------------- image loading
export async function loadImageData(
  dataUrl: string,
  maxSide = 960
): Promise<{ data: ImageData; width: number; height: number; workingDataUrl: string }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('이미지를 읽을 수 없습니다.'));
    el.src = dataUrl;
  });
  const s = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(16, Math.round((img.naturalWidth || 1) * s));
  const height = Math.max(16, Math.round((img.naturalHeight || 1) * s));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D 컨텍스트를 만들 수 없습니다.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height);
  const workingDataUrl = canvas.toDataURL('image/jpeg', 0.86);
  return { data, width, height, workingDataUrl };
}

// ---------------------------------------------------------------- helpers
const DX8 = [1, 1, 0, -1, -1, -1, 0, 1];
const DY8 = [0, 1, 1, 1, 0, -1, -1, -1];

function dirIndex(dx: number, dy: number): number {
  for (let i = 0; i < 8; i++) if (DX8[i] === dx && DY8[i] === dy) return i;
  return 0;
}

function boxBlur(src: Float32Array, W: number, H: number, r: number): Float32Array {
  if (r <= 0) return src.slice();
  const tmp = new Float32Array(W * H);
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    let acc = 0;
    let cnt = 0;
    for (let x = -r; x <= r; x++) {
      if (x >= 0 && x < W) {
        acc += src[y * W + x];
        cnt++;
      }
    }
    for (let x = 0; x < W; x++) {
      tmp[y * W + x] = acc / cnt;
      const xo = x - r;
      const xi = x + r + 1;
      if (xo >= 0) {
        acc -= src[y * W + xo];
        cnt--;
      }
      if (xi < W) {
        acc += src[y * W + xi];
        cnt++;
      }
    }
  }
  for (let x = 0; x < W; x++) {
    let acc = 0;
    let cnt = 0;
    for (let y = -r; y <= r; y++) {
      if (y >= 0 && y < H) {
        acc += tmp[y * W + x];
        cnt++;
      }
    }
    for (let y = 0; y < H; y++) {
      out[y * W + x] = acc / cnt;
      const yo = y - r;
      const yi = y + r + 1;
      if (yo >= 0) {
        acc -= tmp[yo * W + x];
        cnt--;
      }
      if (yi < H) {
        acc += tmp[yi * W + x];
        cnt++;
      }
    }
  }
  return out;
}

function toHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: mx > 0 ? d / mx : 0, v: mx / 255 };
}

export function hueToZone(hex: string): ZoneCode | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return null;
  const { h, s, v } = rgbToHsv(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16));
  if (s < 0.22 || v < 0.18) return null;
  if (h < 20 || h >= 330) return 'Z4'; // red
  if (h < 70) return 'Z2'; // orange / yellow
  if (h < 170) return 'Z3'; // green
  if (h < 260) return 'Z1'; // blue / cyan
  return 'Z5'; // purple / magenta
}

export function polygonAreaPx(pts: Point2D[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
  return Math.abs(a / 2);
}

function polyLength(pts: Point2D[], closed: boolean): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (closed && pts.length > 2) L += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  return L;
}

function perpDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / L;
}

export function rdp(pts: Point2D[], eps: number): Point2D[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop() as [number, number];
    let dmax = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = perpDist(pts[i], pts[s], pts[e]);
      if (d > dmax) {
        dmax = d;
        idx = i;
      }
    }
    if (idx >= 0 && dmax > eps) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function rdpClosed(pts: Point2D[], eps: number): Point2D[] {
  if (pts.length <= 4) return pts.slice();
  let far = 0;
  let dmax = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > dmax) {
      dmax = d;
      far = i;
    }
  }
  const a = rdp(pts.slice(0, far + 1), eps);
  const b = rdp([...pts.slice(far), pts[0]], eps);
  const out = [...a.slice(0, -1), ...b.slice(0, -1)];
  return out.length >= 3 ? out : pts.slice(0, 3);
}

// ---------------------------------------------------------------- binarisation
function buildInkMask(img: ImageData, kind: StudySourceKind, detail: number): Uint8Array {
  const W = img.width;
  const H = img.height;
  const N = W * H;
  const d = img.data;
  const gray = new Float32Array(N);
  const sat = new Float32Array(N);
  const val = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = d[i * 4];
    const g = d[i * 4 + 1];
    const b = d[i * 4 + 2];
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    sat[i] = mx > 0 ? (mx - mn) / mx : 0;
    val[i] = mx / 255;
  }
  const ink = new Uint8Array(N);

  if (kind === 'photo') {
    const g = boxBlur(boxBlur(gray, W, H, 1), W, H, 1);
    const mag = new Float32Array(N);
    const ang = new Uint8Array(N);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        const gx =
          -g[i - W - 1] - 2 * g[i - 1] - g[i + W - 1] + g[i - W + 1] + 2 * g[i + 1] + g[i + W + 1];
        const gy =
          -g[i - W - 1] - 2 * g[i - W] - g[i - W + 1] + g[i + W - 1] + 2 * g[i + W] + g[i + W + 1];
        mag[i] = Math.hypot(gx, gy);
        let a = (Math.atan2(gy, gx) * 180) / Math.PI;
        if (a < 0) a += 180;
        ang[i] = a < 22.5 || a >= 157.5 ? 0 : a < 67.5 ? 1 : a < 112.5 ? 2 : 3;
      }
    }
    // non-maximum suppression
    const nms = new Float32Array(N);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        const m = mag[i];
        let a = 0;
        let b = 0;
        switch (ang[i]) {
          case 0:
            a = mag[i - 1];
            b = mag[i + 1];
            break;
          case 1:
            a = mag[i - W - 1];
            b = mag[i + W + 1];
            break;
          case 2:
            a = mag[i - W];
            b = mag[i + W];
            break;
          default:
            a = mag[i - W + 1];
            b = mag[i + W - 1];
        }
        if (m >= a && m >= b) nms[i] = m;
      }
    }
    // percentile thresholds
    const vals: number[] = [];
    for (let i = 0; i < N; i += 3) if (nms[i] > 1) vals.push(nms[i]);
    vals.sort((p, q) => p - q);
    const pct = Math.min(0.97, Math.max(0.6, 0.93 - detail * 0.018));
    const hi = vals.length ? vals[Math.floor(vals.length * pct)] : 80;
    const lo = hi * 0.42;
    const stack: number[] = [];
    for (let i = 0; i < N; i++) {
      if (nms[i] >= hi && !ink[i]) {
        ink[i] = 1;
        stack.push(i);
        while (stack.length) {
          const c = stack.pop() as number;
          const cx = c % W;
          const cy = (c - cx) / W;
          for (let k = 0; k < 8; k++) {
            const nx = cx + DX8[k];
            const ny = cy + DY8[k];
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const n = ny * W + nx;
            if (!ink[n] && nms[n] >= lo) {
              ink[n] = 1;
              stack.push(n);
            }
          }
        }
      }
    }
    return ink;
  }

  // sketch / drawing → Bradley adaptive threshold on lightly blurred gray
  const g = boxBlur(gray, W, H, kind === 'drawing' ? 0 : 1);
  const integ = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += g[y * W + x];
      integ[(y + 1) * (W + 1) + (x + 1)] = integ[y * (W + 1) + (x + 1)] + row;
    }
  }
  const s = Math.max(7, Math.round(Math.max(W, H) / (8 + detail * 1.2)));
  const half = s >> 1;
  const t = (kind === 'drawing' ? 0.1 : 0.08) + (10 - detail) * 0.012;
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(H - 1, y + half);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(W - 1, x + half);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integ[(y1 + 1) * (W + 1) + (x1 + 1)] -
        integ[y0 * (W + 1) + (x1 + 1)] -
        integ[(y1 + 1) * (W + 1) + x0] +
        integ[y0 * (W + 1) + x0];
      const i = y * W + x;
      const dark = g[i] * count < sum * (1 - t) && g[i] < 238;
      const colored = sat[i] > 0.33 && val[i] > 0.2 && val[i] < 0.99;
      if (dark || colored || g[i] < 60) ink[i] = 1;
    }
  }
  return ink;
}

// ---------------------------------------------------------------- connected components
function labelComponents(
  mask: Uint8Array,
  W: number,
  H: number,
  want: 0 | 1,
  conn8: boolean
): { labels: Int32Array; sizes: number[]; touchesBorder: boolean[]; firstIdx: number[] } {
  const N = W * H;
  const labels = new Int32Array(N).fill(-1);
  const sizes: number[] = [];
  const touches: boolean[] = [];
  const first: number[] = [];
  const stack = new Int32Array(N);
  const K = conn8 ? 8 : 4;
  const dxs = conn8 ? DX8 : [1, 0, -1, 0];
  const dys = conn8 ? DY8 : [0, 1, 0, -1];
  for (let i = 0; i < N; i++) {
    if (labels[i] !== -1 || mask[i] !== want) continue;
    const id = sizes.length;
    let sp = 0;
    stack[sp++] = i;
    labels[i] = id;
    let size = 0;
    let border = false;
    while (sp) {
      const c = stack[--sp];
      size++;
      const cx = c % W;
      const cy = (c - cx) / W;
      if (cx === 0 || cy === 0 || cx === W - 1 || cy === H - 1) border = true;
      for (let k = 0; k < K; k++) {
        const nx = cx + dxs[k];
        const ny = cy + dys[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (labels[n] === -1 && mask[n] === want) {
          labels[n] = id;
          stack[sp++] = n;
        }
      }
    }
    sizes.push(size);
    touches.push(border);
    first.push(i);
  }
  return { labels, sizes, touchesBorder: touches, firstIdx: first };
}

/** Moore-neighbour boundary trace of the component `id` starting at its first raster pixel. */
function traceBoundary(labels: Int32Array, W: number, H: number, id: number, startIdx: number): Point2D[] {
  const sx = startIdx % W;
  const sy = (startIdx - sx) / W;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && labels[y * W + x] === id;
  const out: Point2D[] = [{ x: sx, y: sy }];
  let cx = sx;
  let cy = sy;
  let back = 4; // west neighbour is outside (raster-first pixel)
  const maxSteps = W * H * 2;
  for (let step = 0; step < maxSteps; step++) {
    let moved = false;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8;
      const nx = cx + DX8[d];
      const ny = cy + DY8[d];
      if (inside(nx, ny)) {
        const pd = (back + k - 1) % 8;
        const bx = cx + DX8[pd];
        const by = cy + DY8[pd];
        back = dirIndex(bx - nx, by - ny);
        cx = nx;
        cy = ny;
        moved = true;
        break;
      }
    }
    if (!moved) break;
    if (cx === sx && cy === sy) break;
    out.push({ x: cx, y: cy });
  }
  return out;
}

// ---------------------------------------------------------------- thinning + skeleton tracing
function zhangSuen(mask: Uint8Array, W: number, H: number): Uint8Array {
  const img = mask.slice();
  const toClear: number[] = [];
  let changed = true;
  let iter = 0;
  while (changed && iter < 60) {
    changed = false;
    iter++;
    for (let pass = 0; pass < 2; pass++) {
      toClear.length = 0;
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x;
          if (!img[i]) continue;
          const p2 = img[i - W];
          const p3 = img[i - W + 1];
          const p4 = img[i + 1];
          const p5 = img[i + W + 1];
          const p6 = img[i + W];
          const p7 = img[i + W - 1];
          const p8 = img[i - 1];
          const p9 = img[i - W - 1];
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const A =
            (+(!p2 && p3) as number) +
            (+(!p3 && p4) as number) +
            (+(!p4 && p5) as number) +
            (+(!p5 && p6) as number) +
            (+(!p6 && p7) as number) +
            (+(!p7 && p8) as number) +
            (+(!p8 && p9) as number) +
            (+(!p9 && p2) as number);
          if (A !== 1) continue;
          if (pass === 0) {
            if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
          } else if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
          toClear.push(i);
        }
      }
      if (toClear.length) {
        changed = true;
        for (const i of toClear) img[i] = 0;
      }
    }
  }
  // clear image border to simplify neighbourhood checks
  for (let x = 0; x < W; x++) {
    img[x] = 0;
    img[(H - 1) * W + x] = 0;
  }
  for (let y = 0; y < H; y++) {
    img[y * W] = 0;
    img[y * W + W - 1] = 0;
  }
  return img;
}

function crossingNumber(sk: Uint8Array, W: number, i: number): number {
  const n = [sk[i - W], sk[i - W + 1], sk[i + 1], sk[i + W + 1], sk[i + W], sk[i + W - 1], sk[i - 1], sk[i - W - 1]];
  let c = 0;
  for (let k = 0; k < 8; k++) if (!n[k] && n[(k + 1) % 8]) c++;
  return c;
}

function traceSkeleton(sk: Uint8Array, W: number, H: number, maxPaths: number): { pts: Point2D[]; closed: boolean }[] {
  const N = W * H;
  const isNode = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!sk[i]) continue;
    const cn = crossingNumber(sk, W, i);
    if (cn !== 2) isNode[i] = 1;
  }
  const visited = new Uint8Array(N);
  const usedPair = new Set<number>();
  const paths: { pts: Point2D[]; closed: boolean }[] = [];
  const ORDER = [6, 0, 2, 4, 7, 1, 3, 5]; // prefer 4-neighbours (N,E,S,W) then diagonals
  const P = (i: number): Point2D => ({ x: i % W, y: Math.floor(i / W) });

  const walk = (start: number, firstStep: number): number[] => {
    const seq = [start, firstStep];
    if (!isNode[firstStep]) visited[firstStep] = 1;
    let prev = start;
    let cur = firstStep;
    let guard = 0;
    while (!isNode[cur] && guard++ < N) {
      let next = -1;
      const cx = cur % W;
      const cy = (cur - cx) / W;
      for (const k of ORDER) {
        const n = (cy + DY8[k]) * W + (cx + DX8[k]);
        if (n === prev || !sk[n]) continue;
        if (isNode[n]) {
          if (seq.length > 2 || n !== start) {
            next = n;
            break;
          }
          continue;
        }
        if (!visited[n]) {
          next = n;
          break;
        }
      }
      if (next < 0) break;
      seq.push(next);
      if (!isNode[next]) visited[next] = 1;
      prev = cur;
      cur = next;
    }
    return seq;
  };

  for (let i = 0; i < N && paths.length < maxPaths; i++) {
    if (!isNode[i]) continue;
    const cx = i % W;
    const cy = (i - cx) / W;
    for (const k of ORDER) {
      const n = (cy + DY8[k]) * W + (cx + DX8[k]);
      if (!sk[n]) continue;
      if (isNode[n]) {
        const key = Math.min(i, n) * N + Math.max(i, n);
        if (usedPair.has(key)) continue;
        usedPair.add(key);
        continue; // node-node micro links are dropped (junction clusters)
      }
      if (visited[n]) continue;
      const seq = walk(i, n);
      if (seq.length >= 2) paths.push({ pts: seq.map(P), closed: false });
    }
  }
  // isolated loops (no nodes)
  for (let i = 0; i < N && paths.length < maxPaths; i++) {
    if (!sk[i] || visited[i] || isNode[i]) continue;
    visited[i] = 1;
    const cx = i % W;
    const cy = (i - cx) / W;
    let firstN = -1;
    for (const k of ORDER) {
      const n = (cy + DY8[k]) * W + (cx + DX8[k]);
      if (sk[n] && !visited[n]) {
        firstN = n;
        break;
      }
    }
    if (firstN < 0) continue;
    const seq = walk(i, firstN);
    paths.push({ pts: seq.map(P), closed: true });
  }
  return paths;
}

// ---------------------------------------------------------------- post processing
function mergeEndpoints(paths: { pts: Point2D[]; closed: boolean }[], tol: number) {
  if (paths.length > 1500) return paths;
  const open = paths.filter((p) => !p.closed);
  const closed = paths.filter((p) => p.closed);
  let merged = true;
  let guard = 0;
  while (merged && guard++ < 6) {
    merged = false;
    for (let a = 0; a < open.length; a++) {
      const A = open[a];
      if (!A) continue;
      for (let b = a + 1; b < open.length; b++) {
        const B = open[b];
        if (!B) continue;
        const a0 = A.pts[0];
        const a1 = A.pts[A.pts.length - 1];
        const b0 = B.pts[0];
        const b1 = B.pts[B.pts.length - 1];
        const d = (p: Point2D, q: Point2D) => Math.hypot(p.x - q.x, p.y - q.y);
        let joined: Point2D[] | null = null;
        if (d(a1, b0) <= tol) joined = [...A.pts, ...B.pts.slice(1)];
        else if (d(a1, b1) <= tol) joined = [...A.pts, ...B.pts.slice(0, -1).reverse()];
        else if (d(a0, b1) <= tol) joined = [...B.pts, ...A.pts.slice(1)];
        else if (d(a0, b0) <= tol) joined = [...B.pts.slice().reverse(), ...A.pts.slice(1)];
        if (joined) {
          A.pts = joined;
          (open as ({ pts: Point2D[]; closed: boolean } | null)[])[b] = null;
          merged = true;
        }
      }
    }
    for (let i = open.length - 1; i >= 0; i--) if (!open[i]) open.splice(i, 1);
  }
  for (const p of open) {
    const f = p.pts[0];
    const l = p.pts[p.pts.length - 1];
    if (p.pts.length > 3 && Math.hypot(f.x - l.x, f.y - l.y) <= tol) {
      p.closed = true;
      p.pts = p.pts.slice(0, -1);
    }
  }
  return [...open, ...closed];
}

function dominantAngle(paths: Point2D[][]): number {
  const bins = new Float64Array(90);
  for (const pts of paths) {
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      const L = Math.hypot(dx, dy);
      if (L < 3) continue;
      let a = (Math.atan2(dy, dx) * 180) / Math.PI;
      a = ((a % 90) + 90) % 90;
      bins[Math.floor(a) % 90] += L;
    }
  }
  let best = 0;
  let bestV = -1;
  for (let i = 0; i < 90; i++) {
    const v = bins[i] + 0.5 * (bins[(i + 89) % 90] + bins[(i + 1) % 90]);
    if (v > bestV) {
      bestV = v;
      best = i;
    }
  }
  return best > 45 ? best - 90 : best;
}

function orthoSnap(pts: Point2D[], closed: boolean, angleDeg: number, tolDeg = 11): Point2D[] {
  if (pts.length < 2) return pts;
  const th = (angleDeg * Math.PI) / 180;
  const c = Math.cos(th);
  const s = Math.sin(th);
  // rotate into the dominant frame
  const r = pts.map((p) => ({ x: p.x * c + p.y * s, y: -p.x * s + p.y * c }));
  const n = r.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = r[i];
    const b = r[(i + 1) % n];
    const ang = Math.abs((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI);
    const isH = ang < tolDeg || ang > 180 - tolDeg;
    const isV = Math.abs(ang - 90) < tolDeg;
    if (closed && i === n - 1) {
      // closing edge: adjust the first point instead of drifting
      if (isH) r[0].y = a.y;
      else if (isV) r[0].x = a.x;
    } else if (isH) b.y = a.y;
    else if (isV) b.x = a.x;
  }
  return r.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
}

function sampleColor(img: ImageData, pts: Point2D[], darkest = false): string {
  const W = img.width;
  const H = img.height;
  const d = img.data;
  const samples: [number, number, number, number][] = [];
  const step = Math.max(1, Math.floor(pts.length / 60));
  for (let i = 0; i < pts.length; i += step) {
    const x = Math.max(0, Math.min(W - 1, Math.round(pts[i].x)));
    const y = Math.max(0, Math.min(H - 1, Math.round(pts[i].y)));
    const k = (y * W + x) * 4;
    samples.push([d[k], d[k + 1], d[k + 2], 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]]);
  }
  if (!samples.length) return '#222222';
  let use = samples;
  if (darkest) {
    use = samples.slice().sort((a, b) => a[3] - b[3]).slice(0, Math.max(1, Math.ceil(samples.length * 0.5)));
  }
  const avg = use.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]);
  return toHex(avg[0] / use.length, avg[1] / use.length, avg[2] / use.length);
}

function regionFillColor(img: ImageData, labels: Int32Array, id: number, size: number): string {
  const d = img.data;
  const step = Math.max(1, Math.floor(size / 400));
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  let seen = 0;
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] !== id) continue;
    if (seen++ % step) continue;
    r += d[i * 4];
    g += d[i * 4 + 1];
    b += d[i * 4 + 2];
    n++;
  }
  return n ? toHex(r / n, g / n, b / n) : '#ffffff';
}

// ---------------------------------------------------------------- main entry
export function vectorizeImageData(img: ImageData, opts: VectorizeOptions): VectorizeResult {
  const t0 = performance.now();
  const W = img.width;
  const H = img.height;
  const N = W * H;
  const detail = Math.max(1, Math.min(10, Math.round(opts.detail)));
  const floors = Math.max(1, Math.round(opts.defaultFloors || 3));
  const ink = buildInkMask(img, opts.kind, detail);

  // 1) remove speckles
  const inkCC = labelComponents(ink, W, H, 1, true);
  const minSpeck = Math.max(6, Math.round(N * 0.00003 * (11 - detail)));
  for (let i = 0; i < N; i++) {
    const l = inkCC.labels[i];
    if (l >= 0 && inkCC.sizes[l] < minSpeck) ink[i] = 0;
  }

  // 2) thinning (skeleton) for the linework
  const sk = zhangSuen(ink, W, H);

  // 3) filled blobs (marker fills / poché): thick ink components
  const cleanCC = labelComponents(ink, W, H, 1, true);
  const skelCount = new Array(cleanCC.sizes.length).fill(0);
  for (let i = 0; i < N; i++) if (sk[i] && cleanCC.labels[i] >= 0) skelCount[cleanCC.labels[i]]++;
  const minShape = Math.max(40, Math.round(N * 0.0012 * (11 - detail) * 0.5));
  const blobIds = new Set<number>();
  cleanCC.sizes.forEach((sz, id) => {
    const thickness = sz / Math.max(1, skelCount[id]);
    if (sz >= minShape && thickness >= 6.5) blobIds.add(id);
  });
  if (blobIds.size) {
    for (let i = 0; i < N; i++) if (sk[i] && blobIds.has(cleanCC.labels[i])) sk[i] = 0;
  }

  const simplifyEps = 1.1 + (10 - detail) * 0.32;
  const shapes: StudyPath[] = [];
  let pid = 0;
  const mkId = (p: string) => `${p}${Date.now().toString(36)}_${pid++}`;

  for (const id of blobIds) {
    const raw = traceBoundary(cleanCC.labels, W, H, id, cleanCC.firstIdx[id]);
    if (raw.length < 4) continue;
    const pts = rdpClosed(raw, simplifyEps);
    if (pts.length < 3) continue;
    const color = regionFillColor(img, cleanCC.labels, id, cleanCC.sizes[id]);
    shapes.push({ id: mkId('b'), pts, closed: true, color, role: 'mass', areaPx: cleanCC.sizes[id] });
  }

  // 4) enclosed regions (Live-Paint style) — background components not touching the border
  const bgCC = labelComponents(ink, W, H, 0, false);
  const maxRegion = N * 0.72;
  const regionCandidates: number[] = [];
  bgCC.sizes.forEach((sz, id) => {
    if (!bgCC.touchesBorder[id] && sz >= minShape && sz <= maxRegion) regionCandidates.push(id);
  });
  regionCandidates.sort((a, b) => bgCC.sizes[b] - bgCC.sizes[a]);
  for (const id of regionCandidates.slice(0, 300)) {
    const raw = traceBoundary(bgCC.labels, W, H, id, bgCC.firstIdx[id]);
    if (raw.length < 4) continue;
    const pts = rdpClosed(raw, simplifyEps);
    if (pts.length < 3) continue;
    const color = regionFillColor(img, bgCC.labels, id, bgCC.sizes[id]);
    shapes.push({ id: mkId('r'), pts, closed: true, color, role: 'mass', areaPx: bgCC.sizes[id] });
  }

  // 5) linework
  let lines = traceSkeleton(sk, W, H, 4000);
  lines = lines
    .map((l) => ({ pts: l.closed ? rdpClosed(l.pts, simplifyEps) : rdp(l.pts, simplifyEps), closed: l.closed }))
    .filter((l) => l.pts.length >= 2);
  lines = mergeEndpoints(lines, 2.5 + (10 - detail) * 0.25);
  const minLen = Math.max(6, Math.hypot(W, H) * 0.004 * (11 - detail));
  lines = lines.filter((l) => polyLength(l.pts, l.closed) >= minLen);
  lines = lines.map((l) => ({ pts: l.closed ? rdpClosed(l.pts, simplifyEps) : rdp(l.pts, simplifyEps), closed: l.closed }));

  const domAngle = dominantAngle([...lines.map((l) => l.pts), ...shapes.map((s) => s.pts)]);
  if (opts.orthoSnap) {
    lines = lines.map((l) => ({ ...l, pts: orthoSnap(l.pts, l.closed, domAngle) }));
    for (const s of shapes) s.pts = orthoSnap(s.pts, true, domAngle);
  }

  const linePaths: StudyPath[] = lines.slice(0, 3000).map((l) => ({
    id: mkId('l'),
    pts: l.pts.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })),
    closed: l.closed,
    color: sampleColor(img, l.pts, true),
    role: 'line' as StudyRole,
  }));

  // 6) role suggestions for shapes
  for (const s of shapes) {
    s.pts = s.pts.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }));
    s.areaPx = Math.round(polygonAreaPx(s.pts));
    const z = hueToZone(s.color);
    if (z) {
      s.role = 'zone';
      s.zone = z;
    } else {
      s.role = 'mass';
      s.floors = floors;
    }
  }
  const sorted = shapes.slice().sort((a, b) => (b.areaPx || 0) - (a.areaPx || 0));
  if (sorted.length >= 2 && (sorted[0].areaPx || 0) > 2.2 * (sorted[1].areaPx || 0) && (sorted[0].areaPx || 0) > N * 0.12) {
    sorted[0].role = 'site';
    sorted[0].floors = undefined;
    sorted[0].zone = undefined;
  }
  // tiny shapes are probably hatch / text holes
  for (const s of shapes) if ((s.areaPx || 0) < N * 0.0015 && s.role !== 'site') s.role = 'ignore';

  let massNo = 0;
  for (const s of sorted) {
    if (s.role === 'mass') s.label = `매스 ${String.fromCharCode(65 + (massNo++ % 26))}`;
    else if (s.role === 'zone' && s.zone) s.label = ZONE_NAME[s.zone];
    else if (s.role === 'site') s.label = '대지 경계(스케치)';
  }

  return {
    width: W,
    height: H,
    paths: [...sorted, ...linePaths],
    stats: { lines: linePaths.length, shapes: shapes.length, ms: Math.round(performance.now() - t0), dominantAngleDeg: domAngle },
  };
}

// ---------------------------------------------------------------- SVG (Illustrator-friendly) export
export function studyToSvg(width: number, height: number, paths: StudyPath[], imageDataUrl?: string): string {
  const fill = (p: StudyPath) =>
    p.role === 'zone' && p.zone
      ? `${ZONE_HEX[p.zone]}55`
      : p.role === 'mass'
        ? '#c9bfae88'
        : p.role === 'site'
          ? 'none'
          : 'none';
  const stroke = (p: StudyPath) =>
    p.role === 'site' ? '#a5523f' : p.role === 'zone' && p.zone ? ZONE_HEX[p.zone] : p.role === 'axis' ? '#325e6b' : '#1e1c1a';
  const layer = (role: StudyRole, label: string) => {
    const items = paths.filter((p) => p.role === role);
    if (!items.length) return '';
    const body = items
      .map((p) => {
        const d = p.pts.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(' ') + (p.closed ? ' Z' : '');
        const dash = role === 'axis' || role === 'site' ? ' stroke-dasharray="6 4"' : '';
        return `<path d="${d}" fill="${p.closed ? fill(p) : 'none'}" stroke="${stroke(p)}" stroke-width="${role === 'line' ? 1.4 : 1.8}" stroke-linejoin="round" stroke-linecap="round"${dash}/>`;
      })
      .join('\n    ');
    return `  <g id="${label}" inkscape:groupmode="layer" inkscape:label="${label}">\n    ${body}\n  </g>\n`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
${imageDataUrl ? `  <g id="SOURCE" opacity="0.35"><image href="${imageDataUrl}" x="0" y="0" width="${width}" height="${height}"/></g>\n` : ''}${layer('site', 'SITE')}${layer('zone', 'ZONE')}${layer('mass', 'MASS')}${layer('axis', 'AXIS')}${layer('line', 'LINE')}</svg>
`;
}
