/**
 * ArchPlan Studio v3.5 — Offline Multi-Format Document Text Extractor
 * Supports PDF (line & table layout preserved), DOCX (Word), HWPX (Hancom XML),
 * XLSX/XLS (Excel space programs), and TXT/MD/CSV (UTF-8 + EUC-KR fallback).
 * Works 100% offline on both Windows Electron EXE and Android Capacitor APK.
 */
import * as XLSX from 'xlsx';
import { extractPdfDetailed } from './registryParser';

export interface DocExtractResult {
  ok: boolean;
  text: string;
  format: string;
  pageCount?: number;
  charCount: number;
  warning?: string;
  error?: string;
}

/** Minimal pure-JS ZIP entry reader using native browser DecompressionStream('deflate-raw'). */
async function readZipTextEntries(
  buf: ArrayBuffer,
  nameFilter: (name: string) => boolean
): Promise<{ name: string; content: string }[]> {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('ZIP 구조(DOCX/HWPX)를 찾을 수 없습니다.');

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const results: { name: string; content: string }[] = [];

  let pos = cdOffset;
  for (let i = 0; i < totalEntries && pos + 46 <= bytes.length; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (!nameFilter(name)) continue;
    if (localHeaderOffset + 30 > bytes.length) continue;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);

    let outBytes: Uint8Array;
    if (method === 0) {
      outBytes = slice;
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('이 환경에서는 압축 XML 해제를 지원하지 않습니다. PDF 또는 TXT로 변환해 첨부해 주세요.');
      }
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(slice);
      writer.close();
      const chunks: Uint8Array[] = [];
      const reader = ds.readable.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) chunks.push(value);
      }
      const total = chunks.reduce((s, c) => s + c.length, 0);
      outBytes = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        outBytes.set(c, offset);
        offset += c.length;
      }
    } else {
      continue;
    }
    results.push({ name, content: decoder.decode(outBytes) });
  }
  return results;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

/** Extract structured lines & tab-separated table rows from DOCX word/document.xml */
function parseDocxXml(xml: string): string {
  const lines: string[] = [];

  // Process tables & paragraphs sequentially by replacing table cells and paragraphs cleanly
  const withMarkers = xml
    // Table row end -> newline
    .replace(/<\/w:tr>/g, '\n')
    // Table cell end -> tab
    .replace(/<\/w:tc>/g, '\t')
    // Paragraph end -> newline (unless inside a table cell where we'll collapse)
    .replace(/<w:br[^>]*\/>/g, ' ')
    .replace(/<w:tab[^>]*\/>/g, '\t')
    .replace(/<\/w:p>/g, '\n')
    // Strip all remaining XML tags
    .replace(/<[^>]+>/g, '');

  const decoded = decodeXmlEntities(withMarkers);
  for (const raw of decoded.split('\n')) {
    const cleaned = raw.replace(/[ \u00A0]+/g, ' ').replace(/\t+/g, '\t').trim();
    if (cleaned) lines.push(cleaned);
  }
  return lines.join('\n');
}

/** Extract structured lines & table rows from HWPX Contents/section*.xml */
function parseHwpxXml(xml: string): string {
  const lines: string[] = [];
  const withMarkers = xml
    .replace(/<\/(?:hp|hs):tr>/g, '\n')
    .replace(/<\/(?:hp|hs):tc>/g, '\t')
    .replace(/<\/(?:hp|hs):p>/g, '\n')
    .replace(/<(?:hp|hs):lineBreak[^>]*\/>/g, '\n')
    .replace(/<(?:hp|hs):tab[^>]*\/>/g, '\t')
    .replace(/<[^>]+>/g, '');

  const decoded = decodeXmlEntities(withMarkers);
  for (const raw of decoded.split('\n')) {
    const cleaned = raw.replace(/[ \u00A0]+/g, ' ').replace(/\t+/g, '\t').trim();
    if (cleaned) lines.push(cleaned);
  }
  return lines.join('\n');
}

function decodeTextWithKoreanFallback(buf: ArrayBuffer): string {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  const brokenCount = (utf8.match(/\uFFFD/g) || []).length;
  if (brokenCount > 3) {
    try {
      return new TextDecoder('euc-kr').decode(buf);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

export async function extractDocumentText(file: File): Promise<DocExtractResult> {
  const nameLower = file.name.toLowerCase();

  try {
    // 1. Legacy binary .hwp (OLE2) — inform clearly instead of garbled text
    if (nameLower.endsWith('.hwp')) {
      return {
        ok: false,
        text: '',
        format: 'HWP',
        charCount: 0,
        error:
          '구형 한글(.hwp) 바이너리 파일은 모바일·브라우저에서 직접 읽을 수 없습니다. 한글(HWP)에서 [다른 이름으로 저장 → PDF 또는 HWPX]로 저장해 첨부하거나, 본문을 복사해 위 입력창에 붙여넣어 주세요.',
      };
    }

    // 2. PDF (row & column preserved)
    if (nameLower.endsWith('.pdf')) {
      const res = await extractPdfDetailed(file);
      if (res.isLikelyScanned) {
        return {
          ok: false,
          text: res.text,
          format: 'PDF',
          pageCount: res.pageCount,
          charCount: res.charCount,
          warning:
            `PDF(${res.pageCount}쪽)가 스캔 이미지 형태로 감지되어 텍스트를 거의 읽지 못했습니다(${res.charCount}자). 텍스트가 선택되는 PDF/DOCX/HWPX로 첨부하거나, 요구사항 핵심 내용을 복사해 붙여넣어 주세요.`,
          error:
            `스캔 이미지 PDF로 감지되어 텍스트를 추출하지 못했습니다(${res.pageCount}쪽 · ${res.charCount}자). 텍스트 복사·붙여넣기 또는 DOCX/HWPX/텍스트 PDF를 사용해 주세요.`,
        };
      }
      return {
        ok: true,
        text: res.text,
        format: 'PDF',
        pageCount: res.pageCount,
        charCount: res.charCount,
      };
    }

    // 3. DOCX (Word)
    if (nameLower.endsWith('.docx')) {
      const buf = await file.arrayBuffer();
      const entries = await readZipTextEntries(
        buf,
        (n) => /^word\/document\.xml$/i.test(n) || /^word\/header\d*\.xml$/i.test(n)
      );
      if (entries.length === 0) {
        return { ok: false, text: '', format: 'DOCX', charCount: 0, error: 'DOCX 본문(word/document.xml)을 찾지 못했습니다.' };
      }
      const text = entries.map((e) => parseDocxXml(e.content)).filter(Boolean).join('\n');
      const charCount = text.replace(/\s+/g, '').length;
      return { ok: charCount > 0, text, format: 'DOCX', charCount };
    }

    // 4. HWPX (Hancom Open XML)
    if (nameLower.endsWith('.hwpx')) {
      const buf = await file.arrayBuffer();
      const entries = await readZipTextEntries(buf, (n) => /^Contents\/section\d+\.xml$/i.test(n));
      entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      if (entries.length === 0) {
        return { ok: false, text: '', format: 'HWPX', charCount: 0, error: 'HWPX 본문(Contents/section*.xml)을 찾지 못했습니다.' };
      }
      const text = entries.map((e) => parseHwpxXml(e.content)).filter(Boolean).join('\n');
      const charCount = text.replace(/\s+/g, '').length;
      return { ok: charCount > 0, text, format: 'HWPX', charCount };
    }

    // 5. Excel (.xlsx / .xls) — great for space program tables!
    if (nameLower.endsWith('.xlsx') || nameLower.endsWith('.xls')) {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const lines: string[] = [];
      for (const sheetName of wb.SheetNames) {
        const sheet = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
        for (const r of rows) {
          const cells = (Array.isArray(r) ? r : []).map((c) => String(c ?? '').trim()).filter((c) => c !== '');
          if (cells.length > 0) lines.push(cells.join('\t'));
        }
      }
      const text = lines.join('\n');
      const charCount = text.replace(/\s+/g, '').length;
      return { ok: charCount > 0, text, format: 'EXCEL', charCount };
    }

    // 6. Plain text / Markdown / CSV (with Korean EUC-KR fallback)
    const buf = await file.arrayBuffer();
    const text = decodeTextWithKoreanFallback(buf).replace(/\r\n?/g, '\n');
    const charCount = text.replace(/\s+/g, '').length;
    return {
      ok: charCount > 0,
      text,
      format: nameLower.endsWith('.csv') ? 'CSV' : 'TEXT',
      charCount,
      error: charCount === 0 ? '파일에 읽을 수 있는 텍스트 내용이 없습니다.' : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      text: '',
      format: nameLower.split('.').pop()?.toUpperCase() || 'FILE',
      charCount: 0,
      error: `문서 읽기 오류: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
