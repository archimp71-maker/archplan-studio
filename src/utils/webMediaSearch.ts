/**
 * ArchPlan Studio v3.4 — Web Concept Media Search, Download, and Offline Visual Analysis Engine.
 * Works identically on:
 *   - Windows Electron EXE (via IPC `search-web-media` / `download-web-media` -> saves directly to PC folder)
 *   - Android Capacitor APK & Web Preview (via direct CORS-enabled public APIs: Openverse, Cleveland Museum, Art Institute of Chicago)
 * Zero API keys, zero subscription, zero external cloud AI required.
 */
import {
  PaletteColor,
  ProgramModel,
  ProjectState,
  RefVisualAnalysis,
  WebMediaCategory,
  WebMediaItem,
} from '../types';

const KO_ARCH_DICT: [RegExp, string][] = [
  [/중정|안마당|코트야드/g, 'courtyard'],
  [/마당|광장|오픈\s*스페이스/g, 'plaza courtyard'],
  [/테라스|계단식/g, 'stepped terrace'],
  [/아트리움|오픈\s*로비|천창/g, 'atrium daylight'],
  [/도서관|열람실|북카페/g, 'modern library architecture'],
  [/미술관|박물관|전시/g, 'contemporary museum architecture'],
  [/근린생활|근생|상가|카페/g, 'urban facade architecture'],
  [/주택|주거|빌라|타운하우스/g, 'modern house architecture'],
  [/오피스|업무|사옥/g, 'modern office facade'],
  [/공공|청사|커뮤니티/g, 'civic building architecture'],
  [/병원|의료|복지|치유/g, 'healing courtyard architecture'],
  [/체육|수영장|스포츠/g, 'sports pavilion roof'],
  [/호텔|리조트|숙박/g, 'minimalist resort architecture'],
  [/노출\s*콘크리트|콘크리트/g, 'exposed concrete'],
  [/목재|우드|루버|나무/g, 'timber wood louver'],
  [/벽돌|적벽돌|전벽돌/g, 'brick masonry'],
  [/유리|투명|커튼월/g, 'glass transparency'],
  [/금속|스틸|타공|징크/g, 'perforated metal steel'],
  [/석재|돌|화강석/g, 'stone texture'],
  [/조형|조각|오브제|설치/g, 'contemporary sculpture form'],
  [/도형|기하|패턴|그리드|모듈/g, 'geometric pattern'],
  [/곡선|유기적|유선형|아치/g, 'organic curved form'],
  [/미니멀|절제|단순/g, 'minimalist'],
  [/빛|채광|그림자|음영/g, 'light shadow'],
  [/파사드|외피|입면/g, 'architectural facade'],
  [/매스|볼륨|덩어리|파빌리온/g, 'architectural massing pavilion'],
  [/자연|공원|녹지|수변/g, 'nature garden'],
  [/위계|축|동선|시퀀스/g, 'spatial sequence axis'],
];

const CATEGORY_BOOST: Record<WebMediaCategory, string> = {
  all: 'architecture',
  architecture: 'architecture',
  sculpture: 'sculpture',
  geometry: 'geometric',
  material: 'facade',
};

const CATEGORY_FALLBACK: Record<WebMediaCategory, string> = {
  all: 'modern architecture',
  architecture: 'modern architecture courtyard',
  sculpture: 'modern sculpture form',
  geometry: 'geometric architecture pattern',
  material: 'concrete wood facade',
};

const STOP_WORDS = new Set(['modern', 'contemporary', 'building', 'architectural', 'the', 'and', 'with', 'for', 'form', 'space']);

export function expandArchQuery(raw: string, category: WebMediaCategory): string {
  let q = raw.trim();
  const translated: string[] = [];
  for (const [re, en] of KO_ARCH_DICT) {
    if (re.test(q)) {
      translated.push(en);
      q = q.replace(re, ' ');
    }
  }
  const latinLeft = q
    .replace(/[가-힣·,/|()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Flatten to concise unique keywords (Openverse/AIC/Cleveland use AND-matching, so 2-3 focused words work best)
  const rawTokens = [...translated, ...(latinLeft ? [latinLeft] : [])]
    .join(' ')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const unique: string[] = [];
  for (const t of rawTokens) {
    if (!unique.includes(t) && !STOP_WORDS.has(t)) unique.push(t);
  }
  const anchor = CATEGORY_BOOST[category] || 'architecture';
  if (unique.length === 0) return CATEGORY_FALLBACK[category] || 'modern architecture';

  const core = unique.slice(0, 2);
  if (!core.includes(anchor)) core.push(anchor);
  return core.slice(0, 3).join(' ');
}

export function buildFallbackQuery(expandedQuery: string, category: WebMediaCategory): string {
  const words = expandedQuery.trim().split(/\s+/).filter(Boolean);
  const anchor = CATEGORY_BOOST[category] || 'architecture';
  if (words.length >= 3) {
    return `${words[0]} ${anchor}`;
  }
  return CATEGORY_FALLBACK[category] || 'modern architecture';
}

export function buildConceptQueryChips(
  project: ProjectState,
  currentModel: ProgramModel
): { label: string; query: string; category: WebMediaCategory }[] {
  const stmt = project.concept?.conceptStatement || '';
  const ching = project.concept?.chingKeywords || '';
  const titleShort = currentModel.title.split(/[(\s]/)[0] || '건축';
  const chips: { label: string; query: string; category: WebMediaCategory }[] = [];

  if (stmt.trim()) {
    chips.push({ label: `컨셉: ${stmt.slice(0, 16)}`, query: stmt, category: 'architecture' });
  }
  chips.push({ label: `${titleShort} 공간·채광`, query: `${titleShort} 아트리움 빛 채광`, category: 'architecture' });
  chips.push({ label: '조형·오브제 영감', query: `${ching || stmt || '미니멀'} 조형 곡선 조각`, category: 'sculpture' });
  chips.push({ label: '도형·기하 패턴', query: `${ching || '그리드'} 도형 기하 패턴`, category: 'geometry' });
  chips.push({ label: '재료·외피 (콘크리트·목재)', query: '노출 콘크리트 목재 루버 파사드', category: 'material' });
  return chips;
}

/** Direct browser/Android CORS-enabled search across Openverse, Cleveland Museum, and Art Institute of Chicago. */
async function searchWebMediaDirect(
  expandedQuery: string,
  category: WebMediaCategory,
  limit = 16
): Promise<{ ok: boolean; items: WebMediaItem[]; sources: string[]; error?: string }> {
  const items: WebMediaItem[] = [];
  const sources: string[] = [];

  const fetchWithTimeout = async (url: string, ms = 7500) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  };

  const jobs: Promise<void>[] = [
    (async () => {
      const d = await fetchWithTimeout(
        `https://api.openverse.org/v1/images/?q=${encodeURIComponent(expandedQuery)}&page_size=${Math.min(18, limit)}`
      );
      const list = Array.isArray(d.results) ? d.results : [];
      if (list.length) sources.push('Openverse');
      for (const r of list) {
        if (!r.url && !r.thumbnail) continue;
        items.push({
          id: `ov_${r.id}`,
          title: String(r.title || expandedQuery).slice(0, 90),
          creator: String(r.creator || 'CC Creator').slice(0, 50),
          source: 'Openverse',
          license: String(r.license || 'CC').toUpperCase(),
          licenseUrl: r.license_url || '',
          landingUrl: r.foreign_landing_url || r.url || '',
          thumbUrl: r.thumbnail || r.url,
          fullUrl: r.url || r.thumbnail,
          width: r.width || undefined,
          height: r.height || undefined,
          category,
        });
      }
    })().catch(() => {}),
    (async () => {
      const d = await fetchWithTimeout(
        `https://api.artic.edu/api/v1/artworks/search?q=${encodeURIComponent(expandedQuery)}&limit=8&fields=id,title,artist_title,image_id`
      );
      const list = Array.isArray(d.data) ? d.data : [];
      const iiif = d.config?.iiif_url || 'https://www.artic.edu/iiif/2';
      let added = 0;
      for (const r of list) {
        if (!r.image_id) continue;
        added++;
        items.push({
          id: `aic_${r.id}`,
          title: String(r.title || expandedQuery).slice(0, 90),
          creator: String(r.artist_title || 'Art Institute of Chicago').slice(0, 50),
          source: 'AIC',
          license: 'Public/Open',
          landingUrl: `https://www.artic.edu/artworks/${r.id}`,
          thumbUrl: `${iiif}/${r.image_id}/full/400,/0/default.jpg`,
          fullUrl: `${iiif}/${r.image_id}/full/843,/0/default.jpg`,
          category,
        });
      }
      if (added) sources.push('AIC');
    })().catch(() => {}),
  ];

  if (category === 'all' || category === 'sculpture' || category === 'geometry' || category === 'material') {
    jobs.push(
      (async () => {
        const d = await fetchWithTimeout(
          `https://openaccess-api.clevelandart.org/api/artworks/?q=${encodeURIComponent(expandedQuery)}&has_image=1&limit=8`
        );
        const list = Array.isArray(d.data) ? d.data : [];
        if (list.length) sources.push('Cleveland');
        for (const r of list) {
          const web = r.images?.web?.url;
          if (!web) continue;
          items.push({
            id: `cma_${r.id}`,
            title: String(r.title || expandedQuery).slice(0, 90),
            creator: String(r.creators?.[0]?.description || 'Cleveland Museum').slice(0, 50),
            source: 'Cleveland',
            license: 'CC0',
            landingUrl: r.url || '',
            thumbUrl: web,
            fullUrl: web,
            category,
          });
        }
      })().catch(() => {})
    );
  }

  await Promise.all(jobs);
  const seen = new Set<string>();
  const dedup = items.filter((it) => {
    if (seen.has(it.thumbUrl)) return false;
    seen.add(it.thumbUrl);
    return true;
  });

  return {
    ok: dedup.length > 0,
    items: dedup.slice(0, Math.max(12, limit)),
    sources,
    error: dedup.length === 0 ? '검색 결과가 없거나 오프라인 상태입니다. 다른 키워드로 시도해 보세요.' : undefined,
  };
}

export async function searchConceptWebMedia(
  rawQuery: string,
  category: WebMediaCategory = 'all',
  limit = 16
): Promise<{ ok: boolean; items: WebMediaItem[]; sources: string[]; expandedQuery: string; error?: string }> {
  const expandedQuery = expandArchQuery(rawQuery, category);
  const runOne = async (q: string) => {
    if (window.archplanAPI?.searchWebMedia) {
      return await window.archplanAPI.searchWebMedia({ query: q, category, limit });
    }
    return await searchWebMediaDirect(q, category, limit);
  };

  const first = await runOne(expandedQuery);
  if (first.items.length >= 4) {
    return { ...first, expandedQuery };
  }

  // Automatic broader fallback so long Korean concept sentences still surface rich visual references
  const fallbackQ = buildFallbackQuery(expandedQuery, category);
  if (fallbackQ && fallbackQ !== expandedQuery) {
    const second = await runOne(fallbackQ);
    const seen = new Set(first.items.map((i) => i.thumbUrl));
    const merged = [...first.items, ...second.items.filter((i) => !seen.has(i.thumbUrl))];
    const sources = Array.from(new Set([...first.sources, ...second.sources]));
    return {
      ok: merged.length > 0,
      items: merged.slice(0, Math.max(12, limit)),
      sources,
      expandedQuery: first.items.length > 0 ? expandedQuery : fallbackQ,
      error: merged.length === 0 ? second.error || first.error : undefined,
    };
  }
  return { ...first, expandedQuery };
}

async function fetchUrlAsDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    return await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/**
 * Downloads a web reference image:
 *  - Windows Electron: saves full image + attribution to user's PC folder & returns clean base64 dataUrl.
 *  - Android / Web: fetches image bytes cleanly (triggers file download when requested) & returns base64 dataUrl.
 */
export async function downloadConceptImage(
  item: WebMediaItem,
  saveDir?: string,
  triggerBrowserSave = false
): Promise<{ ok: boolean; filePath?: string; dataUrl?: string; error?: string }> {
  const safeBase = `${item.source.toLowerCase()}_${item.title.replace(/[^a-zA-Z0-9가-힣_-]+/g, '_').slice(0, 40)}`;
  if (window.archplanAPI?.downloadWebMedia) {
    return await window.archplanAPI.downloadWebMedia({
      url: item.fullUrl,
      fallbackUrl: item.thumbUrl,
      filename: safeBase,
      saveDir,
      meta: {
        title: item.title,
        creator: item.creator,
        source: item.source,
        license: item.license,
        landingUrl: item.landingUrl,
      },
    });
  }

  // Android Capacitor / Web path
  const dataUrl = (await fetchUrlAsDataUrl(item.fullUrl)) || (await fetchUrlAsDataUrl(item.thumbUrl));
  if (!dataUrl) {
    // Graceful fallback: keep direct thumbnail URL if remote host forbids CORS binary fetch
    return {
      ok: true,
      dataUrl: item.thumbUrl,
      filePath: undefined,
    };
  }
  if (triggerBrowserSave) {
    const { saveDataUrlDownload } = await import('./fileSave');
    const saved = saveDataUrlDownload(`${safeBase}.jpg`, dataUrl);
    if (saved) return { ok: true, dataUrl, filePath: saved };
  }
  return { ok: true, dataUrl };
}

// ============================================================================
// Offline Canvas 2D Palette, Material & Form/Light Analyzer (Zero Ollama needed)
// ============================================================================
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
      case gn: h = (bn - rn) / d + 2; break;
      default: h = (rn - gn) / d + 4;
    }
    h *= 60;
  }
  return [h, s, l];
}

function materialForColor(r: number, g: number, b: number): string {
  const [h, s, l] = rgbToHsl(r, g, b);
  if (l > 0.84 && s < 0.16) return '화이트 스터코 · 밝은 석재';
  if (l < 0.22) return '다크 스틸 · 징크 · 그림자';
  if (s < 0.14) return l > 0.52 ? '노출 콘크리트 · 라임스톤' : '현무암 · 다크 콘크리트';
  if (h >= 12 && h < 48) return l > 0.45 ? '온화한 목재 · 오크 루버' : '적벽돌 · 테라코타 · 브론즈';
  if (h < 12 || h >= 340) return '테라코타 · 적벽돌 포인트';
  if (h >= 48 && h < 85) return '사암 · 황토 · 웜 브라스';
  if (h >= 85 && h < 170) return '조경 녹지 · 에코 월';
  if (h >= 170 && h < 250) return '유리 커튼월 · 청록 메탈';
  return '포인트 악센트 패널';
}

function toHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

export async function analyzeReferenceImage(dataUrl: string): Promise<RefVisualAnalysis | undefined> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });
    const W = 128;
    const H = Math.max(48, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * W));
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, W, H);
    const { data } = ctx.getImageData(0, 0, W, H);

    // 1. 4-bit quantized color buckets -> top 5 distinct colors
    const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
    const gray = new Float32Array(W * H);
    let lumSum = 0;
    let lumSq = 0;
    for (let i = 0; i < W * H; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      gray[i] = lum;
      lumSum += lum;
      lumSq += lum * lum;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const cur = buckets.get(key);
      if (cur) {
        cur.r += r;
        cur.g += g;
        cur.b += b;
        cur.n += 1;
      } else {
        buckets.set(key, { r, g, b, n: 1 });
      }
    }

    const sorted = Array.from(buckets.values()).sort((a, b) => b.n - a.n);
    const chosen: { r: number; g: number; b: number; n: number }[] = [];
    for (const b of sorted) {
      const cr = b.r / b.n, cg = b.g / b.n, cb = b.b / b.n;
      const tooClose = chosen.some(
        (c) => Math.hypot(c.r / c.n - cr, c.g / c.n - cg, c.b / c.n - cb) < 38
      );
      if (!tooClose) chosen.push(b);
      if (chosen.length >= 5) break;
    }
    const chosenTotal = chosen.reduce((a, b) => a + b.n, 0) || 1;
    const palette: PaletteColor[] = chosen.map((c) => {
      const r = c.r / c.n, g = c.g / c.n, b = c.b / c.n;
      return {
        hex: toHex(r, g, b),
        pct: Math.max(1, Math.round((c.n / chosenTotal) * 100)),
        materialHint: materialForColor(r, g, b),
      };
    });
    const materials = Array.from(new Set(palette.map((p) => p.materialHint))).slice(0, 3);

    // 2. Sobel edge orientation histogram (vertical vs horizontal vs diagonal/organic)
    let eVert = 0, eHoriz = 0, eDiag = 0;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        const gx = -gray[i - W - 1] - 2 * gray[i - 1] - gray[i + W - 1] + gray[i - W + 1] + 2 * gray[i + 1] + gray[i + W + 1];
        const gy = -gray[i - W - 1] - 2 * gray[i - W] - gray[i - W + 1] + gray[i + W - 1] + 2 * gray[i + W] + gray[i + W + 1];
        const m = Math.hypot(gx, gy);
        if (m < 35) continue;
        // Gradient direction is perpendicular to edge direction
        let ang = Math.abs((Math.atan2(gy, gx) * 180) / Math.PI);
        if (ang > 90) ang = 180 - ang;
        if (ang < 22) eVert += m; // horizontal gradient -> vertical edge
        else if (ang > 68) eHoriz += m; // vertical gradient -> horizontal edge
        else eDiag += m;
      }
    }
    const eTotal = eVert + eHoriz + eDiag || 1;
    const vRatio = eVert / eTotal;
    const hRatio = eHoriz / eTotal;
    const dRatio = eDiag / eTotal;

    let formTendency = '직교 그리드 · 균형 모듈형';
    if (dRatio > 0.44) formTendency = '유기적 곡선 · 사선 조형 강조형';
    else if (vRatio > hRatio * 1.35) formTendency = '수직 리듬 · 핀/루버 입면 강조형';
    else if (hRatio > vRatio * 1.35) formTendency = '수평 층위 · 캔틸레버/처마 강조형';

    // 3. Contrast & luminance distribution
    const meanLum = lumSum / (W * H);
    const stdLum = Math.sqrt(Math.max(0, lumSq / (W * H) - meanLum * meanLum));
    const lightTendency =
      stdLum > 62
        ? '강한 명암 대비 — 깊은 처마·루버·매스 요철 음영 효과'
        : meanLum > 165
          ? '밝고 부드러운 확산광 — 간접채광·반투명/백색 외피 성향'
          : '절제된 중명도 톤 — 차분한 재료 질감 대비';

    const designPrompt = `${formTendency} / 주재료: ${materials.join(', ')} / 빛 성향: ${lightTendency.split(' — ')[0]}`;
    return { palette, materials, formTendency, lightTendency, designPrompt };
  } catch {
    return undefined;
  }
}
