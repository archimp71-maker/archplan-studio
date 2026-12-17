import * as pdfjsLib from 'pdfjs-dist';
import { RegistryAnalysis, RegistryRiskItem } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export interface PdfExtractResult {
  text: string;
  pageCount: number;
  charCount: number;
  isLikelyScanned: boolean;
}

export async function extractPdfDetailed(file: File): Promise<PdfExtractResult> {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
  const pages: string[] = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();

    interface PositionedText {
      str: string;
      x: number;
      y: number;
      w: number;
      hasEOL: boolean;
    }

    const items: PositionedText[] = [];
    for (const raw of content.items) {
      if (!('str' in raw)) continue;
      // Hangul->PDF exports often emit \u0000 null bytes in place of spaces
      const str = raw.str.replace(/\u0000+/g, ' ');
      if (!str && !raw.hasEOL) continue;
      const tr = Array.isArray(raw.transform) ? raw.transform : [1, 0, 0, 1, 0, 0];
      items.push({
        str,
        x: Number(tr[4]) || 0,
        y: Number(tr[5]) || 0,
        w: Number(raw.width) || 0,
        hasEOL: Boolean(raw.hasEOL),
      });
    }

    // Group items into visual rows by Y coordinate (PDF Y increases upward).
    // Also snap isolated superscript "2"/"²" sitting 2~7.5pt above an "m" cell back onto that row.
    const rows: { y: number; cells: PositionedText[] }[] = [];
    const deferredSuperscripts: PositionedText[] = [];
    for (const it of items) {
      const trimmedIt = it.str.trim();
      if ((trimmedIt === '2' || trimmedIt === '²') && it.w <= 8) {
        deferredSuperscripts.push(it);
        continue;
      }
      let target = rows.find((r) => Math.abs(r.y - it.y) <= 3.5);
      if (!target) {
        target = { y: it.y, cells: [] };
        rows.push(target);
      }
      target.cells.push(it);
    }

    for (const sup of deferredSuperscripts) {
      let merged = false;
      for (const r of rows) {
        const dy = sup.y - r.y;
        if (dy >= 1.5 && dy <= 7.8) {
          const mCell = r.cells.find((c) => {
            const cEnd = c.x + (c.w > 0 ? c.w : c.str.length * 4);
            return /[mM]\s*$/.test(c.str) && sup.x >= cEnd - 4 && sup.x <= cEnd + 10;
          });
          if (mCell) {
            mCell.str = mCell.str.replace(/[mM](\s*)$/, '㎡$1');
            merged = true;
            break;
          }
        }
      }
      if (!merged) {
        let target = rows.find((r) => Math.abs(r.y - sup.y) <= 3.5);
        if (!target) {
          target = { y: sup.y, cells: [] };
          rows.push(target);
        }
        target.cells.push(sup);
      }
    }

    rows.sort((a, b) => b.y - a.y);

    const lines: string[] = [];
    for (const row of rows) {
      row.cells.sort((a, b) => a.x - b.x);
      let line = '';
      let prevEnd = -1;
      for (const c of row.cells) {
        const piece = c.str;
        if (!piece) continue;
        if (prevEnd >= 0) {
          const gap = c.x - prevEnd;
          if (gap > 14) {
            line += '\t';
          } else if (gap > 2.2 && !line.endsWith(' ') && !piece.startsWith(' ')) {
            line += ' ';
          }
        }
        line += piece;
        prevEnd = c.x + (c.w > 0 ? c.w : piece.length * 4);
      }
      const trimmed = line.replace(/[\u0000 \u00A0]+/g, ' ').replace(/\s*\t\s*/g, '\t').trim();
      if (trimmed) lines.push(trimmed);
    }

    if (lines.length > 0) {
      pages.push(lines.join('\n'));
    }
  }

  const text = pages.join('\n');
  const nonSpaceChars = text.replace(/\s+/g, '').length;
  return {
    text,
    pageCount: pdf.numPages,
    charCount: nonSpaceChars,
    isLikelyScanned: pdf.numPages > 0 && nonSpaceChars < 25,
  };
}

export async function extractTextFromPdfFile(file: File): Promise<string> {
  const res = await extractPdfDetailed(file);
  return res.text;
}

export async function renderPdfFirstPageToDataUrl(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2.0 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas.toDataURL('image/png');
}

const LAND_CATEGORIES = [
  '대', '전', '답', '과수원', '목장용지', '임야', '광천지', '염전',
  '공장용지', '학교용지', '주차장', '주유소용지', '창고용지', '도로',
  '철도용지', '제방', '하천', '구거', '유지', '양어장', '수도용지',
  '공원', '체육용지', '유원지', '종교용지', '사적지', '묘지', '잡종지',
];

export function parseRegistryText(rawText: string, fileName = '직접 입력'): RegistryAnalysis {
  const text = (rawText || '').replace(/\r/g, '');
  const risks: RegistryRiskItem[] = [];

  // 1. Address (소재지번)
  let address = '';
  const addrMatch =
    text.match(/\[토지\]\s*([^\n]{5,80})/) ||
    text.match(/소재지번[^\n]*?([가-힣]+(?:특별시|광역시|특별자치시|도|특별자치도)\s+[가-힣0-9\s\-]+?(?:\d+(?:-\d+)?))/) ||
    text.match(/([가-힣]+(?:시|도)\s+[가-힣]+(?:시|군|구)\s+[가-힣0-9]+(?:동|읍|면|리)\s+\d+(?:-\d+)?)/);
  if (addrMatch) {
    address = addrMatch[1].trim().replace(/\s+/g, ' ');
  }

  // 2. Land category (지목)
  let landCategory = '미확인';
  for (const cat of LAND_CATEGORIES) {
    const re = new RegExp(`(?:지목|\\s)${cat}(?:\\s|$|\\d)`);
    if (re.test(text)) {
      landCategory = cat;
      break;
    }
  }
  if (landCategory !== '대' && landCategory !== '미확인') {
    risks.push({
      section: '표제부',
      level: 'medium',
      title: `지목이 '${landCategory}' (대지 아님)`,
      detail: '건축행위 전 농지전용·산지전용·개발행위허가 또는 지목변경 절차 검토가 필요합니다.',
    });
  } else if (landCategory === '대') {
    risks.push({
      section: '표제부',
      level: 'ok',
      title: "지목 '대' 확인",
      detail: '건축 가능한 대지 지목입니다. 용도지역·지구단위계획은 토지이음에서 병행 확인하세요.',
    });
  }

  // 3. Area (면적 ㎡) — take the last/most recent area in 표제부
  let areaSqm: number | null = null;
  const areaMatches = Array.from(text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(?:㎡|제곱미터|m2)/gi));
  if (areaMatches.length > 0) {
    const last = areaMatches[areaMatches.length - 1][1].replace(/,/g, '');
    const parsed = parseFloat(last);
    if (!Number.isNaN(parsed) && parsed > 0) areaSqm = parsed;
  }

  // 4. 갑구 (소유권 관련)
  const hasCoOwnership = /공유자|지분\s*\d+\s*분의\s*\d+/.test(text);
  const hasSeizure = /가압류|압류|가처분|경매개시결정|예고등기/.test(text);
  const hasTrust = /신탁|수탁자/.test(text);

  const ownershipParts: string[] = [];
  if (hasCoOwnership) {
    ownershipParts.push('공유 지분 확인');
    risks.push({
      section: '갑구',
      level: 'medium',
      title: '공유지분(다수 소유자) 존재',
      detail: '건축허가 시 공유자 전원(또는 법정 비율)의 토지사용승낙 및 동의서 확보가 필요합니다.',
    });
  } else {
    ownershipParts.push('단독 소유 추정');
  }
  if (hasSeizure) {
    ownershipParts.push('압류·가압류·가처분·경매 등기 감지');
    risks.push({
      section: '갑구',
      level: 'high',
      title: '소유권 제한 등기(압류·가처분·경매) 감지',
      detail: '소유권 분쟁 또는 강제집행 리스크가 있으므로 착공·PF 전 말소 여부를 반드시 확인하세요.',
    });
  }
  if (hasTrust) {
    ownershipParts.push('신탁등기 존재');
    risks.push({
      section: '갑구',
      level: 'medium',
      title: '신탁등기(수탁자 명의) 존재',
      detail: '신탁원부를 확인하여 신탁회사(수탁자)의 건축 동의 및 사업 주체 권한을 검토해야 합니다.',
    });
  }

  // 5. 을구 (소유권 외 권리)
  const hasMortgage = /근저당권|저당권/.test(text);
  const hasSuperficies = /지상권|구분지상권/.test(text);
  const hasEasement = /지역권|통행지역권/.test(text);
  const hasLeasehold = /전세권|임차권/.test(text);

  const encParts: string[] = [];
  if (hasMortgage) {
    encParts.push('근저당권 설정');
    risks.push({
      section: '을구',
      level: 'medium',
      title: '근저당권 설정 확인',
      detail: '금융기관 담보 설정 상태입니다. 건축물 신축·철거 시 근저당권자 동의 또는 대환 조건을 확인하세요.',
    });
  }
  if (hasSuperficies) {
    encParts.push('지상권·구분지상권');
    risks.push({
      section: '을구',
      level: 'high',
      title: '지상권 / 구분지상권 설정 (건축 직접 제한)',
      detail: '지하철·송전선·타인 소유 공작물 등으로 인한 굴착·높이·건축 범위 제한이 발생할 수 있습니다.',
    });
  }
  if (hasEasement) {
    encParts.push('지역권');
    risks.push({
      section: '을구',
      level: 'high',
      title: '지역권(통행·용수 등) 설정',
      detail: '승역지인 경우 통행로 확보 등 대지 배치 및 매스 가능 영역이 직접 제한됩니다.',
    });
  }
  if (hasLeasehold) {
    encParts.push('전세권·임차권');
  }
  if (encParts.length === 0) {
    encParts.push('특이 권리 제한 미감지 (말소사항 제외 확인 필요)');
    risks.push({
      section: '을구',
      level: 'ok',
      title: '을구 특이 제한권리 미감지',
      detail: '말소선(실선) 처리된 이력은 PDF 텍스트로 함께 추출될 수 있으므로 원문 기준 최종 확인하세요.',
    });
  }

  return {
    fileName,
    rawText: text.slice(0, 15000),
    address,
    landCategory,
    areaSqm,
    ownershipSummary: ownershipParts.join(' · '),
    encumbranceSummary: encParts.join(' · '),
    risks,
  };
}
