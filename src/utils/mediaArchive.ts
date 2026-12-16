/**
 * Cross-project persistent visual reference archive (IndexedDB).
 * Every downloaded web media image, uploaded photo, or pasted image is accumulated
 * across all projects without hitting the 5 MB localStorage limit, and scored for
 * fit against any active project's concept, building type, and environment.
 */
import {
  ConceptRefItem,
  ProgramModel,
  ProjectState,
  RefVisualAnalysis,
  WebMediaCategory,
  WebMediaItem,
} from '../types';

export interface ArchivedMediaItem {
  id: string;
  title: string;
  category: WebMediaCategory;
  source: WebMediaItem['source'];
  creator?: string;
  license?: string;
  landingUrl?: string;
  localPath?: string;
  imageDataUrl: string;
  analysis?: RefVisualAnalysis;
  tags: string[];
  projectNames: string[];
  modelCodes: string[];
  usedCount: number;
  createdAt: string;
}

export interface ScoredArchiveItem {
  item: ArchivedMediaItem;
  fitScore: number; // 0..100
  fitReasons: string[];
}

const DB_NAME = 'archplan_media_archive_v1';
const STORE_NAME = 'media_items';
const DB_VERSION = 1;

let memoryFallback: ArchivedMediaItem[] = [];

function openArchiveDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function extractTokens(text: string): string[] {
  return Array.from(
    new Set(
      String(text || '')
        .toLowerCase()
        .split(/[^a-z0-9가-힣]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  );
}

export async function listArchivedMedia(): Promise<ArchivedMediaItem[]> {
  const db = await openArchiveDb();
  if (!db) return memoryFallback.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (Array.isArray(req.result) ? req.result : []) as ArchivedMediaItem[];
        rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        resolve(rows);
      };
      req.onerror = () => resolve(memoryFallback.slice());
    } catch {
      resolve(memoryFallback.slice());
    }
  });
}

export async function upsertArchivedMedia(entry: {
  id?: string;
  title: string;
  category: WebMediaCategory;
  source: WebMediaItem['source'];
  creator?: string;
  license?: string;
  landingUrl?: string;
  localPath?: string;
  imageDataUrl: string;
  analysis?: RefVisualAnalysis;
  queryHint?: string;
  projectName?: string;
  modelCode?: string;
}): Promise<ArchivedMediaItem> {
  const existing = await listArchivedMedia();
  // Deduplicate by landingUrl or identical title+source or identical dataUrl prefix
  const dup = existing.find(
    (x) =>
      (entry.landingUrl && x.landingUrl === entry.landingUrl) ||
      (entry.imageDataUrl && x.imageDataUrl.slice(0, 120) === entry.imageDataUrl.slice(0, 120) && x.title === entry.title)
  );

  const newTags = extractTokens(
    [
      entry.title,
      entry.queryHint || '',
      entry.analysis?.formTendency || '',
      entry.analysis?.lightTendency || '',
      ...(entry.analysis?.materials || []),
    ].join(' ')
  );

  const record: ArchivedMediaItem = dup
    ? {
        ...dup,
        localPath: entry.localPath || dup.localPath,
        analysis: entry.analysis || dup.analysis,
        tags: Array.from(new Set([...dup.tags, ...newTags])).slice(0, 40),
        projectNames: Array.from(
          new Set([...(dup.projectNames || []), ...(entry.projectName ? [entry.projectName] : [])])
        ),
        modelCodes: Array.from(
          new Set([...(dup.modelCodes || []), ...(entry.modelCode ? [entry.modelCode] : [])])
        ),
        usedCount: (dup.usedCount || 0) + 1,
      }
    : {
        id: entry.id || `arc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        title: entry.title,
        category: entry.category,
        source: entry.source,
        creator: entry.creator,
        license: entry.license,
        landingUrl: entry.landingUrl,
        localPath: entry.localPath,
        imageDataUrl: entry.imageDataUrl,
        analysis: entry.analysis,
        tags: newTags.slice(0, 40),
        projectNames: entry.projectName ? [entry.projectName] : [],
        modelCodes: entry.modelCode ? [entry.modelCode] : [],
        usedCount: 1,
        createdAt: new Date().toISOString(),
      };

  const db = await openArchiveDb();
  if (!db) {
    memoryFallback = [record, ...memoryFallback.filter((x) => x.id !== record.id)].slice(0, 200);
    return record;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => resolve(record);
    } catch {
      resolve(record);
    }
  });
}

export async function markArchivedMediaUsed(ids: string[], projectName?: string, modelCode?: string): Promise<void> {
  const all = await listArchivedMedia();
  const idSet = new Set(ids);
  const targets = all.filter((x) => idSet.has(x.id));
  if (!targets.length) return;
  const db = await openArchiveDb();
  if (!db) {
    for (const t of targets) {
      t.usedCount = (t.usedCount || 0) + 1;
      if (projectName && !t.projectNames.includes(projectName)) t.projectNames.push(projectName);
      if (modelCode && !t.modelCodes.includes(modelCode)) t.modelCodes.push(modelCode);
    }
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const st = tx.objectStore(STORE_NAME);
      for (const t of targets) {
        st.put({
          ...t,
          usedCount: (t.usedCount || 0) + 1,
          projectNames: projectName ? Array.from(new Set([...(t.projectNames || []), projectName])) : t.projectNames,
          modelCodes: modelCode ? Array.from(new Set([...(t.modelCodes || []), modelCode])) : t.modelCodes,
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteArchivedMedia(id: string): Promise<void> {
  const db = await openArchiveDb();
  if (!db) {
    memoryFallback = memoryFallback.filter((x) => x.id !== id);
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Sync any existing project moodboard items into the persistent archive automatically. */
export async function syncMoodboardToArchive(project: ProjectState): Promise<void> {
  const items = project.conceptMoodboard || [];
  for (const it of items) {
    await upsertArchivedMedia({
      id: it.id,
      title: it.title,
      category: it.category,
      source: it.source,
      creator: it.creator,
      license: it.license,
      landingUrl: it.landingUrl,
      localPath: it.localPath,
      imageDataUrl: it.imageDataUrl,
      analysis: it.analysis,
      queryHint: it.memo,
      projectName: project.projectName,
      modelCode: project.selectedModelCode,
    });
  }
}

/** Score accumulated archive images by how well they fit the active project's concept, typology, and context. */
export function scoreArchiveForProject(
  items: ArchivedMediaItem[],
  project: ProjectState,
  currentModel: ProgramModel
): ScoredArchiveItem[] {
  const conceptCorpus = [
    project.projectName,
    project.concept?.conceptStatement || '',
    project.concept?.chingKeywords || '',
    project.concept?.projectIssues || '',
    currentModel.title,
    Object.values(project.envInputs || {}).join(' '),
    (project.brief?.keyGuidelines || []).join(' '),
  ]
    .join(' ')
    .toLowerCase();

  const conceptTokens = extractTokens(conceptCorpus);
  const majorCode = currentModel.majorCode;

  // Korean-English concept bridges for accurate scoring even across bilingual titles
  const semanticGroups: [RegExp, RegExp, string][] = [
    [/중정|마당|광장|개방/, /courtyard|plaza|patio|중정|마당|광장/, '중정·열린마당 성향'],
    [/테라스|계단|단차|후퇴/, /terrace|step|cantilever|수평|테라스|계단/, '계단·수평 매스 성향'],
    [/빛|채광|아트리움|투명|천창/, /light|daylight|atrium|glass|유리|채광|확산광/, '자연채광·투명성'],
    [/콘크리트|석재|미니멀|절제/, /concrete|stone|minimal|콘크리트|석재|스틸/, '콘크리트·절제 재료'],
    [/목재|나무|루버|따뜻|친환경/, /wood|timber|louver|목재|오크|루버|녹지/, '목재·친환경 재료'],
    [/조형|곡선|유기|랜드마크|상징/, /sculpture|curve|organic|form|조형|곡선|사선/, '조형·랜드마크 성향'],
    [/그리드|모듈|위계|축|기하/, /grid|geometric|pattern|axis|직교|그리드|수직/, '기하·위계 패턴'],
  ];

  return items
    .map((item) => {
      let score = 30; // base score so every relevant archive item has clear 30~99 range
      const reasons: string[] = [];
      const itemText = [
        item.title,
        ...item.tags,
        item.analysis?.formTendency || '',
        item.analysis?.lightTendency || '',
        ...(item.analysis?.materials || []),
      ]
        .join(' ')
        .toLowerCase();

      // 1. Direct token overlap
      const matchedTokens = conceptTokens.filter((t) => itemText.includes(t));
      if (matchedTokens.length > 0) {
        score += Math.min(30, matchedTokens.length * 10);
        reasons.push(`키워드 일치(${matchedTokens.slice(0, 2).join('·')})`);
      }

      // 2. Semantic architectural bridge overlap
      for (const [koRe, itemRe, label] of semanticGroups) {
        if (koRe.test(conceptCorpus) && itemRe.test(itemText)) {
          score += 14;
          reasons.push(label);
        }
      }

      // 3. Same building type / major group history
      if (item.modelCodes?.includes(currentModel.code)) {
        score += 18;
        reasons.push(`동일 용도(${currentModel.code}) 활용 이력`);
      } else if (item.modelCodes?.some((c) => c.startsWith(majorCode))) {
        score += 10;
        reasons.push(`유사 용도군(${majorCode}) 이력`);
      }

      // 4. Analysis richness bonus
      if (item.analysis?.palette?.length) score += 5;

      const clamped = Math.max(25, Math.min(99, Math.round(score)));
      if (reasons.length === 0) {
        reasons.push(
          item.category === 'sculpture'
            ? '조형 영감 참고'
            : item.category === 'geometry'
              ? '도형·패턴 참고'
              : item.category === 'material'
                ? '재료·외피 참고'
                : '건축 공간 참고'
        );
      }
      return { item, fitScore: clamped, fitReasons: Array.from(new Set(reasons)).slice(0, 3) };
    })
    .sort((a, b) => b.fitScore - a.fitScore || b.item.createdAt.localeCompare(a.item.createdAt));
}

export function archiveItemToConceptRef(item: ArchivedMediaItem): ConceptRefItem {
  return {
    id: item.id,
    title: item.title,
    category: item.category,
    source: item.source,
    creator: item.creator,
    license: item.license,
    landingUrl: item.landingUrl,
    localPath: item.localPath,
    imageDataUrl: item.imageDataUrl,
    memo: item.analysis?.designPrompt || '',
    analysis: item.analysis,
    addedAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
  };
}
