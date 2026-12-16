import { RagDocument } from '../types';

export interface RagChunk {
  docId: string;
  docName: string;
  kind: RagDocument['kind'];
  citation: string;
  text: string;
}

export interface RagHit extends RagChunk {
  score: number;
  snippet: string;
}

const SYNONYM_GROUPS: string[][] = [
  ['일조', '정북', '사선', '채광', '높이제한'],
  ['주차', '부설주차장', '주차대수', '기계식', '자주식'],
  ['이격', '공지', '건축선', '인접대지', '대지안의'],
  ['건폐율', '용적률', '층수', '높이', '규모'],
  ['인증', 'zeb', '제로에너지', 'bf', '장애물', '녹색', '내진', 'bim'],
  ['소음', '진동', '차음', '방음', '완충'],
  ['동선', '분리', '보차', '하역', '피난', '시건'],
  ['조닝', '배치', '중정', '테라스', '마당', '코어'],
  ['공모', '지침', '실격', '감점', '심사', '평가'],
];

/**
 * Masks sensitive personal identifiers (주민등록번호, 전화번호, 이메일) locally
 * before storing or forwarding text to a local LLM.
 */
export function maskPII(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\b(\d{6})\s*-\s*([1-8]\d{6})\b/g, '$1-*******')
    .replace(/\b(01[016789]|02|0[3-6][1-5])\s*-\s*(\d{3,4})\s*-\s*(\d{4})\b/g, '$1-****-$3')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일 마스킹]');
}

export function chunkDocument(doc: RagDocument): RagChunk[] {
  const clean = (doc.text || '').replace(/\r/g, '').trim();
  if (!clean) return [];

  const chunks: RagChunk[] = [];
  // Detect Korean legal article headings (제12조, 제35조의2(일조권) 등)
  const articleRegex = /(?:^|\n)\s*(제\s*\d+\s*조(?:의\s*\d+)?(?:\s*\([^)\n]{1,30}\))?)/g;
  const matches = Array.from(clean.matchAll(articleRegex));

  if (matches.length >= 2) {
    for (let i = 0; i < matches.length; i++) {
      const start = matches[i].index ?? 0;
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? clean.length) : clean.length;
      const heading = matches[i][1].replace(/\s+/g, ' ').trim();
      const body = clean.slice(start, end).trim();
      if (body.length < 15) continue;
      // Split very long articles into ~500 char subchunks
      if (body.length <= 650) {
        chunks.push({
          docId: doc.id,
          docName: doc.name,
          kind: doc.kind,
          citation: `${doc.name} · ${heading}`,
          text: body,
        });
      } else {
        for (let offset = 0, part = 1; offset < body.length; offset += 500, part++) {
          chunks.push({
            docId: doc.id,
            docName: doc.name,
            kind: doc.kind,
            citation: `${doc.name} · ${heading} (${part})`,
            text: body.slice(offset, offset + 560).trim(),
          });
        }
      }
    }
    return chunks;
  }

  // Fallback: paragraph / sliding-window chunking (~380 chars)
  const paras = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 10);

  let buf = '';
  let idx = 1;
  for (const p of paras) {
    if ((buf + '\n' + p).length > 420 && buf.length > 0) {
      chunks.push({
        docId: doc.id,
        docName: doc.name,
        kind: doc.kind,
        citation: `${doc.name} · 구간 ${idx++}`,
        text: buf.trim(),
      });
      buf = p;
    } else {
      buf = buf ? `${buf}\n${p}` : p;
    }
  }
  if (buf.trim()) {
    chunks.push({
      docId: doc.id,
      docName: doc.name,
      kind: doc.kind,
      citation: `${doc.name} · 구간 ${idx}`,
      text: buf.trim(),
    });
  }
  return chunks;
}

function tokenize(query: string): string[] {
  const normalized = query
    .toLowerCase()
    .replace(/[^a-z0-9가-힣\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const expanded = new Set<string>(normalized);
  for (const token of normalized) {
    // Strip common Korean particles at end
    const stripped = token.replace(/(은|는|이|가|을|를|의|에|로|으로|에서|와|과|도|만|까지|부터)$/, '');
    if (stripped.length >= 2) expanded.add(stripped);

    for (const grp of SYNONYM_GROUPS) {
      if (grp.some((g) => token.includes(g) || stripped.includes(g))) {
        for (const g of grp) expanded.add(g);
      }
    }
  }
  return Array.from(expanded);
}

export function searchRagDocs(query: string, docs: RagDocument[], topK = 4): RagHit[] {
  if (!query.trim() || !docs || docs.length === 0) return [];
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  const exactWords = query
    .toLowerCase()
    .replace(/[^a-z0-9가-힣\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const allChunks = docs.flatMap((d) => chunkDocument(d));
  const scored: RagHit[] = [];

  for (const ch of allChunks) {
    const low = ch.text.toLowerCase();
    const citeLow = ch.citation.toLowerCase();
    let score = 0;

    for (const tok of tokens) {
      if (low.includes(tok)) {
        const count = low.split(tok).length - 1;
        score += Math.min(count, 4) * 2;
      }
      if (citeLow.includes(tok)) {
        score += 3;
      }
    }
    for (const ew of exactWords) {
      if (low.includes(ew)) score += 3;
    }

    if (score > 0) {
      const compact = ch.text.replace(/\s+/g, ' ').trim();
      const snippet = compact.length > 220 ? `${compact.slice(0, 220)}…` : compact;
      scored.push({ ...ch, score, snippet });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}

export function buildRagPromptContext(hits: RagHit[]): string {
  if (hits.length === 0) return '';
  return hits
    .map((h, i) => `(${i + 1}) [${h.citation}]\n${h.snippet}`)
    .join('\n\n');
}
