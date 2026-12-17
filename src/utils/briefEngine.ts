import competitionBriefsJson from '../data/competitionBriefs.json';
import regulationsJson from '../data/regulations.json';
import {
  BriefAnalysis,
  BriefExtractedField,
  BriefRoomSpec,
  DesignPrinciple,
  MassingSettings,
  ProgramModel,
  ProjectState,
  RagDocument,
  RoomItem,
  SiteParams,
  ZoneCode,
} from '../types';

export interface EnvFactorDef {
  id: string;
  label: string;
  placeholder: string;
}

export interface CompetitionTemplate {
  id: string;
  name: string;
  modelCode: string;
  majorCode: string;
  certifications: string[];
  keyGuidelines: string[];
  penalties: string[];
  criteria: { item: string; weight: number }[];
  sampleText: string;
}

export const ENV_CATALOG = competitionBriefsJson.envCatalog as EnvFactorDef[];
export const ENV_BY_MAJOR = competitionBriefsJson.envByMajor as Record<string, string[]>;
export const COMPETITION_TEMPLATES = competitionBriefsJson.templates as CompetitionTemplate[];

const { zoningDistricts, occupancyAreaRules, parkingStandards } = regulationsJson;

const PYEONG_TO_SQM = 3.305785;

export function findParkingForMajor(majorCode: string) {
  return (
    parkingStandards.find((p) => p.majorCodes.includes(majorCode)) ||
    parkingStandards[1]
  );
}

export function matchZoningDistrictByName(zoningName: string) {
  if (!zoningName) return null;
  // Strip parenthetical qualifiers such as "(7층이하)" before matching
  const compact = zoningName.replace(/\([^)]*\)/g, '').replace(/\s+/g, '');
  // Exact / strong substring match first
  for (const d of zoningDistricts) {
    const dCompact = d.name.replace(/\s+/g, '');
    if (compact.includes(dCompact) || dCompact.includes(compact)) return d;
  }
  // Common Korean shorthand matching
  if (/1종.*전용/.test(compact)) return zoningDistricts.find((d) => d.id === 'R1_EXCL') || null;
  if (/2종.*전용/.test(compact)) return zoningDistricts.find((d) => d.id === 'R2_EXCL') || null;
  if (/1종.*일반/.test(compact)) return zoningDistricts.find((d) => d.id === 'R1_GEN') || null;
  if (/2종.*일반/.test(compact)) return zoningDistricts.find((d) => d.id === 'R2_GEN') || null;
  if (/3종.*일반/.test(compact)) return zoningDistricts.find((d) => d.id === 'R3_GEN') || null;
  if (/준주거/.test(compact)) return zoningDistricts.find((d) => d.id === 'R_SEMI') || null;
  if (/중심상업/.test(compact)) return zoningDistricts.find((d) => d.id === 'C_CTR') || null;
  if (/일반상업/.test(compact)) return zoningDistricts.find((d) => d.id === 'C_GEN') || null;
  if (/근린상업/.test(compact)) return zoningDistricts.find((d) => d.id === 'C_NBH') || null;
  if (/유통상업/.test(compact)) return zoningDistricts.find((d) => d.id === 'C_DIST') || null;
  if (/준공업/.test(compact)) return zoningDistricts.find((d) => d.id === 'I_SEMI') || null;
  if (/일반공업/.test(compact)) return zoningDistricts.find((d) => d.id === 'I_GEN') || null;
  if (/전용공업/.test(compact)) return zoningDistricts.find((d) => d.id === 'I_EXCL') || null;
  if (/자연녹지/.test(compact)) return zoningDistricts.find((d) => d.id === 'G_NAT') || null;
  if (/생산녹지/.test(compact)) return zoningDistricts.find((d) => d.id === 'G_PROD') || null;
  if (/보전녹지/.test(compact)) return zoningDistricts.find((d) => d.id === 'G_CONS') || null;
  if (/계획관리/.test(compact)) return zoningDistricts.find((d) => d.id === 'M_PLAN') || null;
  if (/농림/.test(compact)) return zoningDistricts.find((d) => d.id === 'AGRI') || null;
  return null;
}

const KEYWORD_MODEL_HINTS: { re: RegExp; code: string; priority?: number }[] = [
  { re: /생활\s*soc|복합문화체육|복합커뮤니티|생활복합|복합시설/i, code: 'M3', priority: 1.2 },
  { re: /공공\s*도서관|구립\s*도서관|시립\s*도서관|도서관|종합자료실/i, code: 'E5', priority: 1.15 },
  { re: /박물관|미술관|수장고|전시관|기념관|아트뮤지엄/i, code: 'F2', priority: 1.15 },
  { re: /공연장|콘서트홀|극장|아트센터|문예회관/i, code: 'F1', priority: 1.1 },
  { re: /행정복지|주민센터|공공청사|구청사|시청사|복합청사|동주민센터|민원실/i, code: 'B2', priority: 1.15 },
  { re: /고등학교|중학교|초등학교|미래학교|보통교실|특수학교/i, code: 'E1', priority: 1.1 },
  { re: /대학교|캠퍼스|강의동|대학원/i, code: 'E2', priority: 1.05 },
  { re: /연구소|R&D|연구시설|실험동/i, code: 'E3', priority: 1.05 },
  { re: /유치원|어린이집|보육시설|국공립\s*어린이집/i, code: 'H3', priority: 1.0 },
  { re: /노인복지|요양원|실버타운|노인요양|치매안심/i, code: 'H4', priority: 1.05 },
  { re: /공공의료원|종합병원|의료원|병원|입원실|응급실/i, code: 'H1', priority: 1.15 },
  { re: /보건소|보건지소|클리닉|의원/i, code: 'H2', priority: 1.05 },
  { re: /공동주택|아파트|행복주택|공공주택|임대주택|청년주택/i, code: 'A2', priority: 1.15 },
  { re: /단독주택|다가구주택|전원주택|타운하우스|협소주택|단독\s*주거/i, code: 'A1', priority: 1.1 },
  { re: /기숙사|셰어하우스|코리빙|생활숙박/i, code: 'A4', priority: 1.0 },
  { re: /오피스|사옥|업무시설|지식산업센터|벤처타워/i, code: 'B1', priority: 1.0 },
  { re: /근린생활|근생|상가주택|카페|스튜디오|복합상가/i, code: 'C1', priority: 1.0 },
  { re: /쇼핑몰|백화점|판매시설|대형마트|아울렛/i, code: 'C2', priority: 1.0 },
  { re: /호텔|리조트|숙박시설|게스트하우스|부티크\s*호텔|펜션/i, code: 'D1', priority: 1.05 },
  { re: /교회|성당|사찰|종교시설|예배당/i, code: 'G1', priority: 1.05 },
  { re: /체육관|실내체육|수영장|운동시설|스포츠센터|국민체육센터/i, code: 'I1', priority: 1.05 },
  { re: /터미널|역사|환승센터|교통시설/i, code: 'J1', priority: 1.0 },
  { re: /공장|물류센터|물류창고|데이터센터|제조시설/i, code: 'K1', priority: 1.0 },
];

export function inferModelCodeFromText(
  text: string,
  models: ProgramModel[],
  fallback = 'F2',
  explicitUseLine = '',
  titleLine = ''
): { code: string; matched: boolean; evidence?: string } {
  const validCodes = new Set(models.map((m) => m.code));
  const scores = new Map<string, { score: number; evidence: string }>();

  const addScore = (code: string, pts: number, ev: string) => {
    if (!validCodes.has(code)) return;
    const prev = scores.get(code);
    if (prev) {
      prev.score += pts;
    } else {
      scores.set(code, { score: pts, evidence: ev });
    }
  };

  const head = text.slice(0, 260);
  const body = text.slice(0, 8000);

  for (const hint of KEYWORD_MODEL_HINTS) {
    const prio = hint.priority || 1;
    const gRe = new RegExp(hint.re.source, 'gi');

    if (explicitUseLine) {
      const m = explicitUseLine.match(hint.re);
      if (m) addScore(hint.code, 6 * prio, m[0]);
    }
    if (titleLine) {
      const m = titleLine.match(hint.re);
      if (m) addScore(hint.code, 4.5 * prio, m[0]);
    }
    const hm = head.match(hint.re);
    if (hm) addScore(hint.code, 2.5 * prio, hm[0]);

    const bodyMatches = body.match(gRe);
    if (bodyMatches && bodyMatches.length > 0) {
      addScore(hint.code, Math.min(4, bodyMatches.length) * 0.9 * prio, bodyMatches[0]);
    }
  }

  let bestCode = fallback;
  let bestScore = 0;
  let bestEvidence: string | undefined;
  for (const [code, info] of scores.entries()) {
    if (info.score > bestScore) {
      bestScore = info.score;
      bestCode = code;
      bestEvidence = info.evidence;
    }
  }

  if (bestScore >= 1.0) {
    return { code: bestCode, matched: true, evidence: bestEvidence };
  }

  const low = text.toLowerCase();
  for (const m of models) {
    if (low.includes(m.title.toLowerCase())) {
      return { code: m.code, matched: true, evidence: m.title };
    }
  }
  return { code: fallback, matched: false };
}

function inferRoomZone(name: string): ZoneCode {
  if (/로비|홀|현관|북카페|라운지|대기|광장|홈베이스|아트리움|진입|안내|전실|코어|계단/.test(name)) return 'Z2';
  if (/기계|전기|설비|방재|하역|주차|창고|계량|수장|보존서고|서고|화물|청소|MDF|EPS|TPS|발전기|펌프/.test(name)) return 'Z5';
  if (/사무|행정|관장|동장|교무|관리|경비|운영|학예|임원|직원|회의|당직|문서/.test(name)) return 'Z4';
  if (/강당|세미나|교육|식당|급식|탈의|샤워|상담|키즈|돌봄|어린이집|주민공동|복리|카페|휴게|화장실|수유|매점/.test(name)) return 'Z3';
  return 'Z1';
}

const ZONE_LABELS: Record<ZoneCode, string> = {
  Z1: '핵심 공간',
  Z2: '공용·진입',
  Z3: '지원·부대',
  Z4: '관리·업무',
  Z5: '서비스·설비',
};

export function findTemplateForModel(modelCode: string, majorCode: string): CompetitionTemplate | undefined {
  return (
    COMPETITION_TEMPLATES.find((t) => t.modelCode === modelCode) ||
    COMPETITION_TEMPLATES.find((t) => t.majorCode === majorCode)
  );
}

/** Clean trailing field labels when multiple fields appear on the same line (PDF/table rows). */
function trimInlineField(raw: string, maxLen = 72): string {
  return raw
    .split(/\t/)[0]
    .split(/\s*[/|]\s*(?=(?:대지|부지|연\s*면\s*적|용도|위치|소재지|발주|규모|지상|지하|건폐율|용적률|주차|층수|공사비|설계비))/)[0]
    .replace(/^[:：\-·\s]+/, '')
    .replace(/[\s,;|/]+$/, '')
    .trim()
    .slice(0, maxLen);
}

/** Deduplicate triple-printed Hangul shadow text like "「개봉3동 청사」「개봉3동 청사」「개봉3동 청사」". */
function collapseRepeatedPhrase(raw: string): string {
  const s = raw.trim();
  for (let rep = 3; rep >= 2; rep--) {
    if (s.length >= rep * 4 && s.length % rep === 0) {
      const part = s.slice(0, s.length / rep);
      if (part.repeat(rep) === s) return part.trim();
    }
  }
  const m = s.match(/^(.{4,40}?)\1{1,3}$/);
  return m ? m[1].trim() : s;
}

/** Extract area in ㎡ (supports ㎡, m², m2, bare Hangul-PDF 'm', 제곱미터, 평 -> auto-converted). */
function extractAreaByLabels(
  text: string,
  labelPattern: string,
  options?: { minArea?: number; skipQualification?: boolean }
): { value: number; evidence: string } | null {
  const minArea = options?.minArea ?? 20;
  const skipQual = options?.skipQualification ?? false;

  const isQualificationContext = (idx: number, matched: string): boolean => {
    if (!skipQual) return false;
    const before = text.slice(Math.max(0, idx - 28), idx);
    const after = text.slice(idx + matched.length, idx + matched.length + 24);
    if (/(?:실적|유사\s*용역|수행\s*실적|참가\s*자격|자격\s*기준|공모\s*자격)/.test(before)) return true;
    if (/^\s*(?:이상|이내)?(?:인\s*(?:사업|건축물|실적)|을\s*초과)/.test(after)) return true;
    return false;
  };

  // 1) Explicit label followed by optional particle/=/colon/paren and area number + unit
  //    NOTE: (?![가-힣]) applies ONLY to '평' and bare 'm', NOT to '㎡|m²|m2' (so "16,220㎡이하" and "8,500㎡내외" match!).
  const re = new RegExp(
    `(?:${labelPattern})(?:\\s*(?:은|는|이))?\\s*(?:\\([^)]{0,18}\\))?\\s*[:：=\\t|(]?\\s*(?:약|총|기준|계획|예정|법정|대략|최소|최대|전체)?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(㎡|m²|m2|제곱미터|평방미터|평(?![가-힣])|m(?![a-zA-Z가-힣0-9]))`,
    'gi'
  );
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (isQualificationContext(idx, m[0])) continue;
    const rawNum = parseFloat(m[1].replace(/,/g, ''));
    if (Number.isFinite(rawNum) && rawNum >= minArea && rawNum <= 2_000_000) {
      const isPyeong = m[2] === '평';
      const sqm = isPyeong ? Math.round(rawNum * PYEONG_TO_SQM * 10) / 10 : rawNum;
      return { value: sqm, evidence: m[0].replace(/\s+/g, ' ').trim().slice(0, 52) };
    }
  }

  // 2) Parenthesized direct form: "대지면적(34,000㎡)" or "부지면적(7,776.6㎡)"
  const reParen = new RegExp(
    `(?:${labelPattern})\\s*\\(\\s*(?:약|총)?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(㎡|m²|m2|제곱미터|평(?![가-힣])|m(?![a-zA-Z가-힣0-9]))`,
    'gi'
  );
  for (const m of text.matchAll(reParen)) {
    const idx = m.index ?? 0;
    if (isQualificationContext(idx, m[0])) continue;
    const rawNum = parseFloat(m[1].replace(/,/g, ''));
    if (Number.isFinite(rawNum) && rawNum >= minArea && rawNum <= 2_000_000) {
      const isPyeong = m[2] === '평';
      const sqm = isPyeong ? Math.round(rawNum * PYEONG_TO_SQM * 10) / 10 : rawNum;
      return { value: sqm, evidence: m[0].replace(/\s+/g, ' ').trim().slice(0, 52) };
    }
  }

  // 3) Table fallback where unit is in the label header: "대지면적(㎡)\t1,600"
  const reUnitInHeader = new RegExp(
    `(?:${labelPattern})\\s*\\(\\s*(㎡|m²|m2|평)\\s*\\)\\s*[:：=\\t|]?\\s*(?:약|총|최소|최대)?\\s*([\\d,]+(?:\\.\\d+)?)`,
    'gi'
  );
  for (const m2 of text.matchAll(reUnitInHeader)) {
    const idx = m2.index ?? 0;
    if (isQualificationContext(idx, m2[0])) continue;
    const rawNum = parseFloat(m2[2].replace(/,/g, ''));
    if (Number.isFinite(rawNum) && rawNum >= minArea && rawNum <= 2_000_000) {
      const sqm = m2[1] === '평' ? Math.round(rawNum * PYEONG_TO_SQM * 10) / 10 : rawNum;
      return { value: sqm, evidence: m2[0].replace(/\s+/g, ' ').trim().slice(0, 52) };
    }
  }
  return null;
}

/** Extract Korean zoning district from brief text (label line first, then full-text & displaced Hangul PDF scan). */
function extractZoningFromText(text: string): { id: string; name: string; bcrMax: number; typicalFar: number; evidence: string } | null {
  const labeled = text.match(
    /(?:용\s*도\s*지\s*역|지역\s*[·/]?\s*지구|도시\s*계획\s*사항)\s*[:：\t|]?\s*([^\n]{2,80})/
  );
  if (labeled) {
    const snippet = trimInlineField(labeled[1], 72);
    const d = matchZoningDistrictByName(snippet);
    if (d) return { id: d.id, name: d.name, bcrMax: d.bcrMax, typicalFar: d.typicalFar, evidence: snippet };
    // Handle Hangul->PDF displaced numeral in labeled line: "제 종일반주거지역 자연경관지구1"
    const dispInLabel = snippet.match(/제\s*종\s*(?:\([^)]*\)\s*)?(일반|전용)\s*주거\s*지역[^\n]{0,36}?([123])/);
    if (dispInLabel) {
      const recon = `제${dispInLabel[2]}종${dispInLabel[1]}주거지역`;
      const d2 = matchZoningDistrictByName(recon);
      if (d2) return { id: d2.id, name: d2.name, bcrMax: d2.bcrMax, typicalFar: d2.typicalFar, evidence: recon };
    }
  }
  // Direct scan across known Korean zoning phrases (supporting parentheticals like "제2종(7층이하)일반주거지역")
  const direct = text.match(
    /(?:제\s*[123]\s*종\s*(?:\([^)]{1,18}\)\s*)?(?:일반|전용)\s*주거\s*지역|준\s*주거\s*지역|(?:중심|일반|근린|유통)\s*상업\s*지역|(?:전용|일반|준)\s*공업\s*지역|(?:자연|생산|보전)\s*녹지\s*지역|계획\s*관리\s*지역|농림\s*지역)/
  );
  if (direct) {
    const d = matchZoningDistrictByName(direct[0]);
    if (d) return { id: d.id, name: d.name, bcrMax: d.bcrMax, typicalFar: d.typicalFar, evidence: direct[0].trim() };
  }
  // Full-text fallback for Hangul->PDF displaced numeral: "제 종일반주거지역 ... 2"
  const displaced = text.match(/제\s*종\s*(?:\([^)]{1,18}\)\s*)?(일반|전용)\s*주거\s*지역[^\n]{0,40}?([123])/);
  if (displaced) {
    const recon = `제${displaced[2]}종${displaced[1]}주거지역`;
    const d = matchZoningDistrictByName(recon);
    if (d) return { id: d.id, name: d.name, bcrMax: d.bcrMax, typicalFar: d.typicalFar, evidence: recon };
  }
  return null;
}

/** Extract site address / location from brief text. */
function extractLocationFromText(text: string): { value: string; evidence: string } | null {
  const labeled =
    text.match(
      /(?:대\s*지\s*위\s*치|사\s*업\s*위\s*치|부\s*지\s*위\s*치|소\s*재\s*지(?:\s*번)?|대\s*상\s*지)\s*(?:[:：\t|]\s*|\s+)([^\n]{4,90})/
    ) ||
    text.match(/(?:위\s+치|위치)\s*[:：\t|]\s*([^\n]{4,90})/);
  if (labeled) {
    const val = trimInlineField(labeled[1], 68);
    if (val.length >= 4 && !/^(?:미정|추후|별도)/.test(val)) {
      return { value: val, evidence: val };
    }
  }
  // Free-form Korean address fallback (supports both 서울특별시 and 서울/경기 shorthand)
  const addr = text.match(
    /((?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)(?:특별시|광역시|특별자치시|특별자치도|시|도)?\s+[가-힣0-9]+(?:시|군|구)\s+[가-힣0-9\s\-]{2,36}(?:\d+(?:-\d+)?(?:\s*번지)?(?:\s*일원)?))/
  );
  if (addr) {
    const val = addr[1].replace(/\s+/g, ' ').trim().slice(0, 68);
    return { value: val, evidence: val };
  }
  return null;
}

/** Extract surrounding environment facts from the brief to auto-fill Card 4 envInputs. */
function extractEnvInputsFromText(text: string): Record<string, string> {
  const envInputs: Record<string, string> = {};
  const chunks = text
    .split(/[\n.。!?]+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 6 && s.length <= 140);

  const envRules: { id: string; re: RegExp }[] = [
    { id: 'road_access', re: /(?:전면\s*도로|접면\s*도로|진입\s*도로|\d+\s*m\s*(?:폭\s*)?도로|왕복\s*\d+차선|이면도로|가로\s*전면)/i },
    { id: 'solar_north', re: /(?:정북\s*일조|일조권|남향\s*(?:배치|채광|개방|치유)|자연\s*채광|천창)/i },
    { id: 'noise_source', re: /(?:소음|진동|간선도로|철도|차음|방음)/i },
    { id: 'pedestrian_safety', re: /(?:통학로|보차\s*분리|보행\s*(?:안전|동선)|어린이\s*(?:안전|보호))/i },
    { id: 'green_context', re: /(?:공원|녹지|학교숲|수변|하천|열린\s*마당|치유\s*정원|옥상\s*정원)/i },
    { id: 'service_truck', re: /(?:하역장|하역|5톤|무진동|화물\s*(?:EV|차량|승강기)|급식\s*차량|물류\s*동선)/i },
    { id: 'flood_ground', re: /(?:침수|완경사|경사지|단차|지반|수장고\s*침수)/i },
    { id: 'privacy_adjacent', re: /(?:프라이버시|인접\s*(?:주택|주거|대지|건물)|시선\s*차단|세대\s*간섭)/i },
    { id: 'transit_civic', re: /(?:지하철|역세권|대중교통|야간\s*[·/]?\s*주말|야간\s*개방|주민자치\s*개방|지역\s*개방)/i },
    { id: 'barrier_free', re: /(?:무장애|BF\s*(?:인증|우수|최우수)|수평\s*진입|경사로|구급차|수평\s*피난)/i },
    { id: 'view_landmark', re: /(?:조망|경관|통경축|랜드마크|전망\s*테라스|스카이라인)/i },
  ];

  for (const rule of envRules) {
    const hit = chunks.find((c) => rule.re.test(c));
    if (hit) {
      envInputs[rule.id] = hit.replace(/^(?:설계지침|핵심지침|지침|요구사항|[-•*·\d.)\]]+)\s*[:：]?\s*/, '').slice(0, 88);
    }
  }
  return envInputs;
}

/**
 * Multi-line Korean competition concept & design-direction extractor.
 * Scans real section headings (skipping TOC lines) for 설계 기본방향 / 설계의 주안점 / 공모 목적 / 사업 목적.
 */
function extractConceptAndGuidelines(lines: string[]): {
  conceptStatement: string | null;
  guidelines: string[];
} {
  const guidelines: string[] = [];
  const seen = new Set<string>();

  const isTocOrNoise = (l: string) =>
    /\.{3,}|·{3,}|…{2,}|-{4,}|─{3,}|\t\d{1,3}$/.test(l) ||
    /^(?:목\s*차|-\s*\d+\s*-|\d{1,3})$/.test(l);

  const isGenericBoilerplate = (l: string) =>
    /(?:필요한\s*사항을\s*규정|사항을\s*정함을\s*목적으로|당선작\s*및\s*입상작|이의를\s*제기할\s*수|작품\s*수준이\s*현저히|지침서에서\s*정하는|계약상대자|발주기관과\s*협의|제출도서|제출물|익명성|참가자격|심사위원|보상금|저작권료|세금공제|300\s*dpi|jpg|pdf|작품설명서|설계설명서|도판|업무수행\s*목표|발전과정|작성\s*항목|심사\s*결과|서식\s*\d|참여신청서|대표자\s*선임계|전기설비\s*계획서|부하\s*산정|개략\s*예산|심의\s*도서|흙막이|계획서|계획도|계산서|우[·.]?오수)/i.test(
      l
    );

  const cleanSentence = (s: string) =>
    s
      .replace(/^(?:[-•*·▪▫▸▹▶▷○●□■◇◈Ÿ※①②③④⑤⑥⑦⑧⑨⑩]|[가-하]\.|\(\d+\)|\d+[.)])\s*/g, '')
      .replace(/^[\[\(「『【]+|[\]\)」』】]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const pushGuideline = (raw: string) => {
    const c = cleanSentence(raw);
    if (c.length < 12 || c.length > 160) return;
    if (/^(?:및|또는|등|도면|서식|별첨)\s/.test(c)) return;
    if (isTocOrNoise(c) || isGenericBoilerplate(c)) return;
    if (!/[가-힣]{4,}/.test(c)) return;
    const key = c.slice(0, 24);
    if (seen.has(key)) return;
    seen.add(key);
    guidelines.push(c);
  };

  // 1) Inline labeled directives: "설계방향: ..."
  for (const line of lines) {
    if (isTocOrNoise(line)) continue;
    const m = line.match(
      /^(?:설계\s*지침|핵심\s*지침|요구\s*지침|설계\s*방향|기본\s*방향|계획\s*방향|설계\s*목표|디자인\s*방향|컨셉|지침|주요\s*요구사항)\s*[:：]\s*(.+)/
    );
    if (m && m[1].trim().length >= 8) {
      pushGuideline(m[1]);
    }
  }

  // 2) Section-heading scan: require the heading to appear near the START of a line (not mid-sentence prose!)
  const scanSection = (headingRe: RegExp, maxItems: number) => {
    let found = 0;
    for (let i = 0; i < lines.length && found < maxItems; i++) {
      const line = lines[i];
      if (isTocOrNoise(line)) continue;
      if (isGenericBoilerplate(line)) continue;
      const hm = line.match(headingRe);
      if (!hm) continue;

      // Check inline content after heading on same line (e.g. "1.1. 공모 목적 ▮ 생활체육시설 계획을 통한...")
      const afterHead = line
        .slice(hm[0].length)
        .replace(/^[\s:：\-–—▮▪•·Ÿ\d.)]+/, '')
        .trim();
      if (afterHead.length >= 14 && !isGenericBoilerplate(afterHead)) {
        const beforeCount = guidelines.length;
        pushGuideline(afterHead);
        if (guidelines.length > beforeCount) found++;
      }

      // Collect clean paragraph / bullet lines right below the heading
      let paraBuf = '';
      for (let j = i + 1; j < Math.min(lines.length, i + 12) && found < maxItems; j++) {
        const sub = lines[j];
        if (!sub || isTocOrNoise(sub)) continue;
        // Stop on next numbered heading
        if (/^(?:\d+\.\d+|\d+\.|[ⅠⅡⅢⅣⅤⅥ]\.|제\d+장)\s+[가-힣]/.test(sub) && !/^[가-하]\./.test(sub)) {
          break;
        }
        const cleanedSub = cleanSentence(sub);
        if (!cleanedSub || cleanedSub.length < 4) continue;
        if (isGenericBoilerplate(cleanedSub)) continue;

        const isBullet = /^[-•*·▪▫▸▹▶▷○●□■◇◈Ÿ①②③④⑤]|^[가-하]\.|^\(\d+\)/.test(sub);
        if (isBullet && paraBuf.length >= 16) {
          const beforeCount = guidelines.length;
          pushGuideline(paraBuf);
          if (guidelines.length > beforeCount) found++;
          paraBuf = cleanedSub;
        } else {
          paraBuf = paraBuf ? `${paraBuf} ${cleanedSub}` : cleanedSub;
        }
        if (paraBuf.length >= 52 && /[.。다함음임요]$/.test(paraBuf)) {
          const beforeCount = guidelines.length;
          pushGuideline(paraBuf);
          if (guidelines.length > beforeCount) found++;
          paraBuf = '';
        }
      }
      if (paraBuf.length >= 16 && found < maxItems) {
        const beforeCount = guidelines.length;
        pushGuideline(paraBuf);
        if (guidelines.length > beforeCount) found++;
      }
    }
  };

  scanSection(
    /^(?:(?:[ⅠⅡⅢⅣⅤⅥ\d]+(?:\.\d+)*\.?\s*|[가-하]\.\s*|\(\d+\)\s*|[▮▪•·]\s*)?(?:설계\s*기본\s*방향|기본\s*설계\s*방향|설계\s*방향|설계의?\s*주안점|계획\s*방향|설계\s*목표|설계\s*개념|디자인\s*방향|기본\s*방향|건축\s*계획\s*방향))/,
    3
  );
  if (guidelines.length < 3) {
    scanSection(
      /^(?:(?:[ⅠⅡⅢⅣⅤⅥ\d]+(?:\.\d+)*\.?\s*|[가-하]\.\s*|\(\d+\)\s*|[▮▪•·]\s*)?(?:공모\s*(?:배경\s*및\s*)?목적|사업의?\s*(?:배경\s*및\s*)?목적|추진\s*(?:배경\s*및\s*)?목적|과업의?\s*목적|건립\s*목적))/,
      3 - guidelines.length
    );
  }

  let conceptStatement: string | null = null;
  if (guidelines.length > 0) {
    conceptStatement = guidelines[0]
      .replace(/(?:계획할\s*것|확보할\s*것|구성할\s*것|배치할\s*것|분리할\s*것|추진하고자\s*함|대응하고자\s*한다|할\s*것)\.?$/, '')
      .replace(/\.$/, '')
      .trim()
      .slice(0, 110);
    if (conceptStatement.length < 8) {
      conceptStatement = guidelines[0].slice(0, 110);
    }
  }

  return { conceptStatement, guidelines: guidelines.slice(0, 4) };
}

/** Robust Korean space-program room extractor supporting bullets, colons, parentheses, and PDF/DOCX/HWPX/Excel tables. */
function extractRequestedRooms(text: string): BriefRoomSpec[] {
  const lines = text.split('\n');
  const rooms: BriefRoomSpec[] = [];
  const seenNames = new Set<string>();

  const SKIP_LINE_RE =
    /(?:^|\s)(?:대지\s*면적|부지\s*면적|건축\s*면적|연\s*면\s*적|계획\s*연면적|목표\s*연면적|총\s*연면적|바닥\s*면적|전용\s*면적|공용\s*면적|건축\s*규모|사업\s*규모|시설\s*규모|건립\s*규모|계획\s*규모|공사\s*규모|사업명|과업명|공모명|발주기관|발주처|용도지역|필수인증|설계지침|건폐율|용적률|최고높이|예정공사비|공사비|설계비|용역비|감점|배점|심사|합\s*계|소\s*계|총\s*계|전용\s*계|공용\s*계|주차\s*면적|조경\s*면적|공개\s*공지|실적|자격)(?:[\s:：\t(|_]|$)/;

  const INVALID_ROOM_NAME_RE =
    /^(?:합계|소계|총계|계|총면적|연면적|대지면적|부지면적|건축면적|바닥면적|전용면적|공용면적|기타면적|건축규모|사업규모|시설규모|건립규모|계획규모|공사규모|비고|구분|실명|공간명|시설명|층별|면적|수량|단위|비율|주차|법정주차|옥외주차|지하주차|지상\d+층|지하\d+층|\d+층|\d+|기타|공용|전용|합)$/;

  // Strictly reject prose sentences, regulatory clauses, cost items, per-person criteria, and parcel notes
  const PROSE_OR_CLAUSE_RE =
    /(?:제\d+조|감점|심사|제출|배점|기준|지침|조항|공고|예정공사비|공사비|설계비|용역비|조정\s*가능|범위\s*내|범위|포함|제외|이상|이하|이내|내외|참조|별첨|서식|작성|계획하여야|하여야|한다|할\s*것|경우|따라|있어|가능|위반|초과|미달|확보|설치|배치|고려|유지|분할선|번지|지목|1인당|㎡당|원\s*\/|원$|천원|억원|백만원|부가세|실적|±\s*\d+%|연면적|대지면적|부지면적|건축면적|바닥면적|공용면적|전용면적|건축규모|사업규모|어린이공원|주차장\s*제외|세탁기|건조기|법적한도|법규|도서|도판|작품)/;

  const pushRoom = (rawName: string, qty: number, totalArea: number, unitIsPyeong = false, fromTable = false) => {
    let name = rawName
      .replace(/^[-•*·▪▫▸▹▶▷○●□■◇◈Ÿ※\d.)\]]+\s*/, '')
      // Strip standard or Hangul-displaced floor prefixes ("1층", "지상 2층", "지상 층2", "B1F")
      .replace(/^(?:지하\s*\d+층|지상\s*\d+층|지하\s*층\s*\d+|지상\s*층\s*\d+|B\d+F?|F?\d+F?|\d+층)\s*[|:/\-\s]+/i, '')
      .replace(/[:：\-–—·\s]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();

    // Trim long explanatory parentheticals inside table room names like "다목적공간(라이브커머스등 지역친화 공간)"
    if (name.length > 24 && /\([^)]+\)/.test(name)) {
      const stripped = name.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
      if (stripped.length >= 2) name = stripped;
    }

    const compactName = name.replace(/\s+/g, '');
    if (
      !name ||
      name.length < 2 ||
      name.length > 26 ||
      INVALID_ROOM_NAME_RE.test(compactName) ||
      PROSE_OR_CLAUSE_RE.test(name) ||
      /^(?:약|총|이상|이하|이내|내외|기준|법정|최소|최대|및|등|또는|단|중)$/.test(compactName) ||
      /^\d[\d.,\s%-]*$/.test(name) ||
      /^[\(※①②③④⑤⑥⑦⑧⑨⑩]/.test(name) ||
      /[.。?!×÷=]|(?:\d{4}년|\d+월|\d+일)|(?:에서|으로|하여|위한|대한|통해|따른|있는|없는|되는)\s/.test(name) ||
      !/[가-힣a-zA-Z]{2,}/.test(name) ||
      !Number.isFinite(totalArea)
    ) {
      return;
    }

    // Outside formal tables, require concise architectural room naming (avoid arbitrary narrative phrases)
    if (!fromTable && name.split(/\s+/).length > 4) {
      return;
    }

    const areaSqm = unitIsPyeong ? totalArea * PYEONG_TO_SQM : totalArea;
    if (areaSqm < 4 || areaSqm > 25000) return;

    const safeQty = Math.max(1, Math.min(300, qty || 1));
    const unitArea = Math.round((areaSqm / safeQty) * 10) / 10;
    if (unitArea < 3) return;

    const key = compactName.toLowerCase();
    if (seenNames.has(key)) return;
    seenNames.add(key);

    rooms.push({
      name,
      qty: safeQty,
      area: unitArea,
      zone: inferRoomZone(name),
    });
  };

  const ROOM_NOUN_SUFFIX_RE =
    /(?:실|관|장|당|홀|센터|본부|서고|주방|도서관|문고|창고|공간|라운지|카페|로비|교실|강당|사무실|회의실|강의실|민원실|상담실|휴게실|기계실|전기실|화장실|탈의실|샤워실|조리실|세탁실|식당|주차장|어린이집|키움센터|방|원|소)$/;

  let inSpaceTable = false;
  let tableHeaderHasPyeong = false;
  let tableIdleLines = 0;

  const isTableHeaderText = (seg: string) =>
    seg.length <= 78 &&
    !/(?:한다|할\s*것|경우|제출|기재|하여야|공사비|설계비|금액|단위\s*:\s*원|배점|심사|등급|요율|일정|기간|서식|범위|변동|조정)/.test(
      seg
    ) &&
    ((/(?:실\s*명|주요\s*시설|공\s*간\s*명|시\s*설\s*명|세\s*부\s*용\s*도|세\s*부\s*시\s*설|프\s*로\s*그\s*램|실\s*구\s*성|층\s*별)/.test(
      seg
    ) &&
      /(?:면\s*적|㎡|m²|m2|규\s*모\s*\(|평(?![가-힣])|용\s*도)/.test(seg)) ||
      /(?:스페이스\s*프로그램|Space\s*Program|층별\s*세부계획|실별\s*소요\s*면적)/i.test(seg));

  const tryParseSpaceSegment = (seg: string): boolean => {
    const s = seg.trim();
    if (!s || SKIP_LINE_RE.test(s)) return false;

    // A) Formula row: "공유주방 20명 × 3.0㎡ 62.5 8.3 -" -> capture 62.5 (NOT 3.0㎡!)
    const mFormula = s.match(
      /^([가-힣a-zA-Z0-9/·+\s()]{2,28}?)\s+\d+\s*명\s*[×x*]\s*[\d.]+\s*(?:㎡|m²|m2)\s+([\d,]+(?:\.\d+)?)/i
    );
    if (mFormula) {
      const val = parseFloat(mFormula[2].replace(/,/g, ''));
      pushRoom(mFormula[1], 1, val, tableHeaderHasPyeong, true);
      return true;
    }

    // B) Multi-room parenthetical list in floor-plan table: "지상4층 310 작은도서관(100), 서고(60), 자치회관 강의실(95)"
    const parenMatches = [...s.matchAll(/([가-힣a-zA-Z0-9/·+\s\-]{2,24}?)\s*\(\s*([\d,]+(?:\.\d+)?)\s*(?:㎡|m²|m2)?(?:\s*:[^)]*)?\)/g)];
    if (parenMatches.length >= 2) {
      let addedAny = false;
      for (const pm of parenMatches) {
        const cleanName = pm[1]
          .replace(/^(?:지하\s*\d+층|지상\s*\d+층|\d+층)\s+\d[\d.,]*\s*/, '')
          .replace(/^[,·\s]+/, '')
          .trim();
        const val = parseFloat(pm[2].replace(/,/g, ''));
        if (cleanName && val >= 5 && val <= 15000 && !/^(?:공용면적|기타|소계|합계)$/.test(cleanName.replace(/\s+/g, ''))) {
          pushRoom(cleanName, 1, val, tableHeaderHasPyeong, true);
          addedAny = true;
        }
      }
      if (addedAny) return true;
    }

    // C0) School/facility table row with [roomName] [qty] [unitOrTotalArea] [optional totalArea]:
    //     e.g. "국어 (중) 8 65.5 524.0" or "과학실험실2 2 131.0"
    const mQtyArea = s.match(
      /^(?:(?:지하\s*\d+층|지상\s*\d+층|\d+층)\s+)?([가-힣a-zA-Z][가-힣a-zA-Z0-9\s/·,+&()\-]{1,28}?)\s+(\d{1,2})\s+([\d,]+(?:\.\d+)?)(?:\s+([\d,]+(?:\.\d+)?))?(?:\s+.*)?$/
    );
    if (mQtyArea) {
      const q = parseInt(mQtyArea[2], 10);
      const n1 = parseFloat(mQtyArea[3].replace(/,/g, ''));
      const n2 = mQtyArea[4] ? parseFloat(mQtyArea[4].replace(/,/g, '')) : NaN;
      if (q >= 1 && q <= 60 && n1 >= 20 && n1 <= 20000) {
        let totalArea = n1;
        // If third column is clearly qty * unitArea (within 15% tolerance), use third column as total area
        if (Number.isFinite(n2) && q > 1 && n2 >= n1 * q * 0.85 && n2 <= n1 * q * 1.15) {
          totalArea = n2;
        } else if (q >= 4 && n1 / q < 18 && n1 >= 30 && n1 <= 200) {
          // Clearly per-room module area (e.g. 8 classrooms x 65.5㎡ each)
          totalArea = n1 * q;
        }
        if (totalArea > q * 4 && totalArea <= 25000) {
          pushRoom(mQtyArea[1], q, totalArea, tableHeaderHasPyeong, true);
          return true;
        }
      }
    }

    // C) Row with area + ratio% (with optional trailing 비고): "동장실 25 2%" or "교사실 12 2.64 테이블, 수납장"
    const mWithRatio = s.match(
      /^(?:(?:지하\s*\d+층|지상\s*\d+층|지하\s*층\s*\d+|지상\s*층\s*\d+|B\d+F?|\d+층|직무공간|업무공간|공용공간|직무영역|업무영역|부속영역|프로그램\s*영역)\s+)?([가-힣a-zA-Z][가-힣a-zA-Z0-9\s/·,+&()\-]{1,32}?)\s+([\d,]+(?:\.\d+)?)\s+(\d{1,2}(?:\.\d{1,2})?%?)(?:\s+.*)?$/
    );
    if (mWithRatio) {
      const val = parseFloat(mWithRatio[2].replace(/,/g, ''));
      const ratioNum = parseFloat(mWithRatio[3].replace('%', ''));
      const hasPctOrDec = mWithRatio[3].includes('%') || mWithRatio[3].includes('.');
      if (val >= 5 && val <= 20000 && ratioNum > 0 && ratioNum <= 100 && (hasPctOrDec || ROOM_NOUN_SUFFIX_RE.test(mWithRatio[1].trim()))) {
        pushRoom(mWithRatio[1], 1, val, tableHeaderHasPyeong, true);
        return true;
      }
    }

    // D) Standard PDF table row: "[optional floor/category] roomName area [optional 비고 if room noun]"
    const mTblRow = s.match(
      /^(?:(?:지하\s*\d+층|지상\s*\d+층|지하\s*층\s*\d+|지상\s*층\s*\d+|B\d+F?|\d+층|직무공간|업무공간|직무영역|업무영역|부속영역)\s+)?([가-힣a-zA-Z][가-힣a-zA-Z0-9\s/·,+&()\-]{1,42}?)\s+([\d,]+(?:\.\d+)?)\s*(?:㎡|m²|m2)?(?:\s+([\s\S]{1,40}))?$/
    );
    if (mTblRow) {
      const candName = mTblRow[1].trim();
      const val = parseFloat(mTblRow[2].replace(/,/g, ''));
      const tail = (mTblRow[3] || '').trim();
      const tailOk =
        !tail ||
        /^[\d.]+%?$/.test(tail) ||
        /^[-·]$/.test(tail) ||
        (ROOM_NOUN_SUFFIX_RE.test(candName.replace(/-\d+$/, '')) && !/(?:한다|할\s*것|제출|기준|위반|감점|심사|원)/.test(tail));
      if (val >= 5 && val <= 20000 && tailOk) {
        pushRoom(candName, 1, val, tableHeaderHasPyeong, true);
        return true;
      }
    }
    return false;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inSpaceTable) tableIdleLines++;
      if (tableIdleLines > 6) inSpaceTable = false;
      continue;
    }

    // Stop table mode on major section headings or TOC lines
    if (/\.{3,}|·{3,}|…{2,}|^(?:제\d+장|[ⅠⅡⅢⅣⅤ]\.)/.test(line)) {
      inSpaceTable = false;
      continue;
    }

    // End table on totals row (only if totals is the whole line, not in a 2-col table)
    if (/^(?:합\s*계|총\s*계|계\s+[\d,]+|연\s*면\s*적\s*합\s*계)/.test(line.replace(/\s+/g, ' ')) && !line.includes('\t')) {
      inSpaceTable = false;
      continue;
    }

    // Detect real space-program table header rows (supports both full line and 2-column landscape PDF tab segments!)
    const tabSegments = line.includes('\t') ? line.split(/\t+/).map((s) => s.trim()).filter(Boolean) : [line];
    if (isTableHeaderText(line) || tabSegments.some((seg) => isTableHeaderText(seg))) {
      inSpaceTable = true;
      tableHeaderHasPyeong = /평(?![가-힣])/.test(line) && !/㎡|m²|m2/i.test(line);
      tableIdleLines = 0;
      continue;
    }

    if (SKIP_LINE_RE.test(line) && !line.includes('\t')) continue;

    // 1) Tab-separated or multi-column table row parsing (PDF/DOCX/HWPX/Excel tables)
    if (line.includes('\t') || (inSpaceTable && /\s{2,}/.test(line))) {
      const cols = line
        .split(line.includes('\t') ? /\t+/ : /\s{2,}/)
        .map((c) => c.trim())
        .filter(Boolean);

      if (cols.length >= 2) {
        let areaVal: number | null = null;
        let isPyeong = tableHeaderHasPyeong;
        let areaColIdx = -1;
        let qtyVal = 1;

        for (let ci = cols.length - 1; ci >= 1; ci--) {
          const c = cols[ci];
          if (/%/.test(c)) continue;
          const mUnit = c.match(/^([\d,]+(?:\.\d+)?)\s*(㎡|m²|m2|제곱미터|평)$/i);
          if (mUnit) {
            areaVal = parseFloat(mUnit[1].replace(/,/g, ''));
            isPyeong = mUnit[2] === '평';
            areaColIdx = ci;
            break;
          }
          if (inSpaceTable && /^[\d,]+(?:\.\d+)?$/.test(c)) {
            const v = parseFloat(c.replace(/,/g, ''));
            if (v >= 5 && v <= 20000) {
              areaVal = v;
              areaColIdx = ci;
              break;
            }
          }
        }

        if (areaVal !== null && areaColIdx >= 1) {
          let nameEndIdx = areaColIdx;
          const prevCol = cols[areaColIdx - 1];
          const mQty = prevCol.match(/^(\d+)\s*(?:실|개소|개실|세대|개|EA)?$/i);
          if (mQty && areaColIdx >= 2) {
            const q = parseInt(mQty[1], 10);
            if (q >= 1 && q <= 300) {
              qtyVal = q;
              nameEndIdx = areaColIdx - 1;
            }
          }
          const nameCandidates = cols
            .slice(0, nameEndIdx)
            .filter(
              (c) =>
                !/^(?:지하?\s*\d+층|지상\s*\d+층|지하\s*층\s*\d+|지상\s*층\s*\d+|B?\d+F?|\d+층|\d+|Z\d|공용|전용|핵심|지원|관리|설비|교육|문화|행정|업무|주거)$/i.test(
                  c.replace(/\s+/g, '')
                )
            );
          const roomName = nameCandidates[nameCandidates.length - 1] || cols[nameEndIdx - 1];
          if (roomName) {
            pushRoom(roomName, qtyVal, areaVal, isPyeong, true);
            tableIdleLines = 0;
            continue;
          }
        }
      }
    }

    // 2) Single-space PDF space-table rows (supports full line AND individual 2-column landscape PDF segments!)
    if (inSpaceTable) {
      let matchedSeg = false;
      for (const seg of tabSegments) {
        if (tryParseSpaceSegment(seg)) {
          matchedSeg = true;
        }
      }
      if (matchedSeg) {
        tableIdleLines = 0;
        continue;
      }
      tableIdleLines++;
      if (tableIdleLines > 10) inSpaceTable = false;
    }

    // 3) Standard explicit single-line patterns outside tables (bullets, colons, parentheses)
    if (/[×÷]|원(?:\s|$|[)/])|1인당|㎡당/.test(line)) continue;
    const cleaned = line.replace(/^[-•*·▪▫▸▶○●□■\d.)\]]+\s*/, '').trim();
    const m1 = cleaned.match(
      /^([가-힣a-zA-Z0-9\s/·,&()\-]{2,32}?)\s*[:：\-]?\s*(?:(\d+)\s*(?:실|개소|개실|세대|개)\s*)?\(?\s*(?:약\s*)?([\d,]+(?:\.\d+)?)\s*(㎡|m²|m2|제곱미터|평)\)?(?:\s|$|[,.(])/i
    );
    if (m1) {
      const rawName = m1[1].trim();
      const qty = m1[2] ? parseInt(m1[2], 10) : 1;
      const totalArea = parseFloat(m1[3].replace(/,/g, ''));
      const isPyeong = m1[4] === '평';
      pushRoom(rawName, qty, totalArea, isPyeong, false);
      tableIdleLines = 0;
    }
  }

  return rooms.slice(0, 60);
}

export function parseBriefText(
  rawText: string,
  sourceName: string,
  models: ProgramModel[],
  currentSite: SiteParams,
  fallbackModelCode = 'F2'
): BriefAnalysis {
  // Normalize \u0000 null bytes (common in Hangul->PDF exports) and line endings
  const text = (rawText || '')
    .replace(/\u0000+/g, ' ')
    .replace(/\r\n?/g, '\n')
    .trim();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  // 1. Project title (사업명 / 과업명 / 공모명 / 시설명) with strict noise filtering
  const isValidTitle = (t: string | null): t is string => {
    if (!t) return false;
    const clean = t.trim();
    if (clean.length < 4) return false;
    if (!/[가-힣a-zA-Z]{3,}/.test(clean)) return false;
    if (/^[\d.\-_\s()]+$/.test(clean)) return false;
    if (/\.{3,}|·{3,}|…{2,}|-{4,}/.test(clean)) return false;
    if (/^(?:목차|개요|일반사항|과업내용서|과업지시서|설계공모지침서|설계공모\s*지침서|공모지침서|지침서|공고문|설계용역\s*과업내용서)$/.test(clean.replace(/\s+/g, ''))) {
      return false;
    }
    return true;
  };

  const cleanTitle = (raw: string): string => {
    let t = collapseRepeatedPhrase(
      raw
        .replace(/^[\[\(「『【<\-–—\s]+|[\]\)」』】>\-–—\s]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    );
    // Collapse Hangul cover kerning like "김제 시 청소 년 복합 문 화공 간 조성 사 업" when single syllables are spaced
    if (/(?:[가-힣]\s){4,}[가-힣]/.test(t)) {
      t = t.replace(/([가-힣])\s(?=[가-힣](?:\s|$))/g, '$1');
    }
    return t.replace(/[「」『』【】]/g, '').replace(/^[\[\(]+|[\]\)]+$/g, '').trim().slice(0, 56);
  };

  let extractedTitle: string | null = null;
  const titleLabeledRe =
    /(?:사\s*업\s*명|과\s*업\s*(?:의\s*)?명\s*칭?|공\s*모\s*(?:의\s*)?명\s*칭?|공\s*사\s*명|프\s*로\s*젝\s*트\s*명|시\s*설\s*명)\s*(?:[:：\t|]\s*|\s+)([^\n]{3,90})/g;
  for (const m of text.matchAll(titleLabeledRe)) {
    const candidate = cleanTitle(trimInlineField(m[1], 60));
    if (isValidTitle(candidate)) {
      extractedTitle = candidate;
      break;
    }
  }
  if (!extractedTitle) {
    const coverCandidate = lines
      .slice(0, 24)
      .map((l) => cleanTitle(l.split('\t')[0]))
      .find(
        (l) =>
          isValidTitle(l) &&
          l.length <= 60 &&
          /(?:신축|건립|증축|리모델링|설계공모|기본계획|건축계획|조성사업|복합화|청사|도서관|센터|복지관|체육관|학교|주택|역사|플랫폼)/.test(l) &&
          !/(?:대지면적|연면적|용도지역|지침서\s*목차|제\d+장|과업의\s*개요|과업의\s*목적|과업의\s*범위)/.test(l)
      );
    if (coverCandidate) {
      extractedTitle = coverCandidate;
    }
  }
  if (!extractedTitle && sourceName) {
    const fromFile = cleanTitle(
      sourceName
        .replace(/\.[^.]+$/, '')
        .replace(/^\d{2,3}_[A-Za-z가-힣]+_(?:\d+_)?/, '')
        .replace(/_/g, ' ')
    );
    if (isValidTitle(fromFile)) {
      extractedTitle = fromFile;
    }
  }

  // 2. Client / 발주기관 / 건축주
  let extractedClient: string | null = null;
  const clientMatch = text.match(
    /(?:발\s*주\s*기\s*관|발\s*주\s*처|수\s*요\s*기\s*관|시\s*행\s*기\s*관|시\s*행\s*청|주\s*관\s*기\s*관|건\s*축\s*주|클\s*라\s*이\s*언\s*트)\s*(?:[:：\t|]\s*|\s+)([^\n]{2,60})/
  );
  if (clientMatch) {
    const candidate = trimInlineField(clientMatch[1], 44);
    if (candidate.length >= 2 && /[가-힣a-zA-Z]{2,}/.test(candidate)) {
      extractedClient = candidate;
    }
  }

  // 3. Location / 지번 / 대지위치
  const locHit = extractLocationFromText(text);
  const extractedLocation = locHit ? locHit.value : null;

  // 4. Explicit building use line -> weighted building model classification
  const useLineMatch =
    text.match(/(?:주\s*용\s*도|건\s*축\s*물\s*용\s*도|시\s*설\s*용\s*도)\s*(?:[:：\t|]\s*|\s+)([^\n]{2,80})/) ||
    text.match(/(?:용\s*도)\s*[:：\t|]\s*([^\n]{2,80})/);
  const explicitUseLine = useLineMatch ? trimInlineField(useLineMatch[1], 80) : '';
  const modelInference = inferModelCodeFromText(text, models, fallbackModelCode, explicitUseLine, extractedTitle || '');
  const inferredModel = models.find((m) => m.code === modelInference.code) || models[0];
  const tpl = findTemplateForModel(inferredModel.code, inferredModel.majorCode);

  // 5. Areas (대지면적, 연면적) — supports ㎡, m², m2, bare Hangul-PDF m, 평(auto-convert)
  const siteAreaHit = extractAreaByLabels(
    text,
    '대\\s*지\\s*면\\s*적|부\\s*지\\s*면\\s*적|사\\s*업\\s*부\\s*지(?:\\s*면\\s*적)?|계\\s*획\\s*부\\s*지|토\\s*지\\s*면\\s*적',
    { minArea: 30 }
  );
  const grossAreaHit =
    extractAreaByLabels(
      text,
      '(?:목\\s*표\\s*|계\\s*획\\s*|예\\s*정\\s*|건\\s*축\\s*|총\\s*)?연\\s*면\\s*적',
      { minArea: 30, skipQualification: true }
    ) ||
    extractAreaByLabels(text, '건\\s*축\\s*규\\s*모|시\\s*설\\s*규\\s*모', { minArea: 50, skipQualification: true });
  const targetSiteArea = siteAreaHit ? siteAreaHit.value : null;
  const targetGrossArea = grossAreaHit ? grossAreaHit.value : null;

  // 6. Zoning district (용도지역)
  const zoningHit = extractZoningFromText(text);

  // 7. BCR & FAR limits (건폐율, 용적률)
  const parsePct = (re: RegExp, minV: number, maxV: number): { value: number; evidence: string } | null => {
    const m = text.match(re);
    if (!m) return null;
    const v = parseFloat(m[1]);
    if (!Number.isFinite(v) || v < minV || v > maxV) return null;
    return { value: v, evidence: m[0].replace(/\s+/g, ' ').trim() };
  };
  const bcrHit = parsePct(
    /(?:법정\s*|계획\s*|최대\s*)?건\s*폐\s*율\s*[:：\t|=]?\s*(?:약\s*)?(?:\d+(?:\.\d+)?\s*[~～-]\s*)?(\d+(?:\.\d+)?)\s*%/,
    5,
    95
  );
  const farHit = parsePct(
    /(?:법정\s*|계획\s*|최대\s*)?용\s*적\s*률\s*[:：\t|=]?\s*(?:약\s*)?(?:\d+(?:\.\d+)?\s*[~～-]\s*)?(\d+(?:\.\d+)?)\s*%/,
    20,
    1500
  );
  const maxBcrOverride = bcrHit ? bcrHit.value : null;
  const maxFarOverride = farHit ? farHit.value : null;

  // 8. Floors (지상/지하), Floor Height (층고), Max Height (최고높이)
  let targetFloors: number | null = null;
  let targetBasementFloors: number | null = null;
  // Handle Hangul displaced "지하 층 / 지상 층 1 / 7" or "지하2/지상4"
  const displacedFloors = text.match(/지\s*하\s*층\s*[/·,\s]+지\s*상\s*층\s*(\d+)\s*[/·,]\s*(\d+)/);
  const slashFloors = text.match(/지\s*하\s*(\d+)\s*층?\s*[/·,]\s*지\s*상\s*(\d+)\s*층?/);
  if (displacedFloors) {
    const b = parseInt(displacedFloors[1], 10);
    const a = parseInt(displacedFloors[2], 10);
    if (b >= 1 && b <= 15) targetBasementFloors = b;
    if (a >= 1 && a <= 80) targetFloors = a;
  } else if (slashFloors) {
    const b = parseInt(slashFloors[1], 10);
    const a = parseInt(slashFloors[2], 10);
    if (b >= 1 && b <= 15) targetBasementFloors = b;
    if (a >= 1 && a <= 80) targetFloors = a;
  }

  if (targetFloors === null) {
    const aboveMatch =
      text.match(/지\s*상\s*(\d+)\s*(?:개)?\s*층/) ||
      text.match(/지\s*상\s*(\d+)\s*(?=[,/·)\s])/) ||
      text.match(/(?:B\d+\s*[/·]\s*)(\d+)\s*F(?![a-zA-Z])/i) ||
      text.match(/(?:최\s*고\s*)?층\s*수\s*(?:[:：\t|=]|를|는)?\s*(?:지하\s*\d+층\s*[,/·]?\s*)?(\d+)\s*층/) ||
      text.match(/규\s*모\s*[:：\t|=]?\s*(?:지하\s*\d+층\s*[,/·]?\s*)?(\d+)\s*층/);
    if (aboveMatch) {
      const v = parseInt(aboveMatch[1], 10);
      if (v >= 1 && v <= 80) targetFloors = v;
    }
  }
  if (targetBasementFloors === null) {
    const baseMatch =
      text.match(/지\s*하\s*(\d+)\s*(?:개)?\s*층/) ||
      text.match(/\bB(\d+)\s*[/·]\s*\d+F/i);
    if (baseMatch) {
      const v = parseInt(baseMatch[1], 10);
      if (v >= 1 && v <= 15) targetBasementFloors = v;
    }
  }

  let targetFloorHeight: number | null = null;
  const fhMatch = text.match(/(?:기\s*준\s*층\s*고|층\s*고|천\s*장\s*고)\s*[:：\t|=]?\s*(?:약\s*)?(?:\d+(?:\.\d+)?\s*[~～-]\s*)?(\d+(?:\.\d+)?)\s*m/i);
  if (fhMatch) {
    const v = parseFloat(fhMatch[1]);
    if (v >= 2.4 && v <= 10.0) targetFloorHeight = v;
  }
  let maxHeightMeters: number | null = null;
  const mhMatch = text.match(/(?:최고\s*높이|높이\s*제한|건물\s*높이)\s*[:：\t|=]?\s*(?:약\s*)?(\d+(?:\.\d+)?)\s*m/i);
  if (mhMatch) {
    const v = parseFloat(mhMatch[1]);
    if (v >= 4 && v <= 300) maxHeightMeters = v;
  }

  // 9. Parking count (주차대수)
  let targetParkingCount: number | null = null;
  const parkMatch = text.match(/주\s*차\s*(?:대\s*수|계\s*획|규\s*모|면\s*수)?\s*[:：\t|=]?\s*(?:법정\s*|약\s*|총\s*)?(\d+)\s*(?:대|면)/);
  if (parkMatch) {
    const v = parseInt(parkMatch[1], 10);
    if (v >= 1 && v <= 5000) targetParkingCount = v;
  }

  // 10. Certifications
  const certRules: { re: RegExp; label: string }[] = [
    { re: /ZEB\s*\d등급|제로에너지/i, label: '제로에너지건축물(ZEB)' },
    { re: /\bBF\b|장애물\s*없는/i, label: '장애물 없는 생활환경(BF)' },
    { re: /녹색건축/i, label: '녹색건축 인증' },
    { re: /내진\s*(?:1등급|특등급)/i, label: '내진 1등급/특등급' },
    { re: /장수명\s*주택|라멘|무량판/i, label: '장수명 주택(라멘/무량판)' },
    { re: /\bBIM\b/i, label: 'BIM 설계 적용' },
    { re: /분리\s*과금|분리\s*계량/i, label: '주체별 유틸리티 분리과금' },
    { re: /음압|감염병/i, label: '감염병 음압·동선분리 기준' },
  ];
  const certifications: string[] = [];
  for (const cr of certRules) {
    if (cr.re.test(text)) certifications.push(cr.label);
  }
  if (certifications.length === 0 && tpl) {
    certifications.push(...tpl.certifications);
  }

  // 11. Space Program rooms (multi-format: bullets, colons, parentheses, PDF/DOCX/HWPX/Excel tables)
  const requestedRooms = extractRequestedRooms(text);

  // 12. Explicit Design Guidelines & Core Concept Statement (inline + multi-line Korean section scanner)
  const conceptResult = extractConceptAndGuidelines(lines);
  const extractedConceptStatement = conceptResult.conceptStatement;
  const keyGuidelines: string[] = [...conceptResult.guidelines];
  if (tpl) {
    for (const g of tpl.keyGuidelines) {
      if (!keyGuidelines.includes(g)) keyGuidelines.push(g);
    }
  }

  // 13. Surrounding Environment auto-extraction
  const extractedEnvInputs = extractEnvInputsFromText(text);
  const envFoundCount = Object.keys(extractedEnvInputs).length;

  const penalties = tpl ? [...tpl.penalties] : ['법정 건폐율·용적률·주차대수 미달', '계획 연면적 기준 초과'];

  // 14. Conflict detection using effective (extracted or current) site parameters
  const effSiteArea = targetSiteArea || currentSite.siteArea;
  const effBcr = maxBcrOverride || zoningHit?.bcrMax || currentSite.bcrLimit;
  const effFar = maxFarOverride || zoningHit?.typicalFar || currentSite.farLimit;
  const maxFarArea = (effSiteArea * effFar) / 100;

  const conflicts: string[] = [];
  if (targetGrossArea && targetGrossArea > maxFarArea * 1.02) {
    conflicts.push(
      `요구 연면적(${Math.round(targetGrossArea).toLocaleString()}㎡)이 현재 용도지역 허용 용적률 연면적(${Math.round(maxFarArea).toLocaleString()}㎡, ${effFar}%)을 초과합니다. 용도지역 확인 또는 지하층/규모 조정이 필요합니다.`
    );
  }
  if (maxBcrOverride && zoningHit && maxBcrOverride < zoningHit.bcrMax) {
    conflicts.push(
      `지침서 건폐율 상한(${maxBcrOverride}%)이 법정 건폐율(${zoningHit.bcrMax}%)보다 엄격합니다 → 건폐율 ${maxBcrOverride}%로 자동 강화 적용됨.`
    );
  } else if (maxBcrOverride && !zoningHit && maxBcrOverride < currentSite.bcrLimit) {
    conflicts.push(
      `지침서 건폐율 상한(${maxBcrOverride}%)이 현재 건폐율(${currentSite.bcrLimit}%)보다 엄격합니다 → 건폐율 ${maxBcrOverride}%로 자동 강화 적용됨.`
    );
  }
  if (requestedRooms.length > 0 && targetGrossArea) {
    const sumNet = requestedRooms.reduce((s, r) => s + r.qty * r.area, 0);
    const estGross = sumNet * inferredModel.grossingFactor;
    if (estGross > targetGrossArea * 1.12) {
      conflicts.push(
        `요구 실 합계 기준 추정 연면적(${Math.round(estGross).toLocaleString()}㎡)이 목표 연면적(${Math.round(targetGrossArea).toLocaleString()}㎡)보다 ${Math.round(
          ((estGross - targetGrossArea) / targetGrossArea) * 100
        )}% 큽니다. 공용률(그로싱) 또는 실 면적 조율이 필요합니다.`
      );
    }
  }

  // 15. Build Transparent Per-Field Extraction Report (1-to-1 with Program Inputs!)
  const roomNetSum = Math.round(requestedRooms.reduce((s, r) => s + r.qty * r.area, 0));
  const floorLabelParts: string[] = [];
  if (targetFloors) floorLabelParts.push(`지상 ${targetFloors}층`);
  if (targetBasementFloors) floorLabelParts.push(`지하 ${targetBasementFloors}층`);

  const extractedFields: BriefExtractedField[] = [
    {
      key: 'projectName',
      label: '사업명 · 프로젝트명',
      targetSection: '프로젝트 정보',
      found: Boolean(extractedTitle),
      displayValue: extractedTitle || '문서 미기재 (기존명 유지)',
    },
    {
      key: 'clientName',
      label: '발주처 · 발주기관',
      targetSection: '프로젝트 정보',
      found: Boolean(extractedClient),
      displayValue: extractedClient || '문서 미기재',
    },
    {
      key: 'location',
      label: '대지위치 · 지번',
      targetSection: '2. 지번 입력란',
      found: Boolean(extractedLocation),
      displayValue: extractedLocation || '문서 미기재 (직접 입력)',
    },
    {
      key: 'modelCode',
      label: '건축 용도 · 유형',
      targetSection: '전체 맞춤 기준',
      found: modelInference.matched,
      displayValue: `${inferredModel.code} ${inferredModel.title}`,
      evidence: modelInference.evidence,
    },
    {
      key: 'siteArea',
      label: '대지면적',
      targetSection: '2. 대지면적',
      found: targetSiteArea !== null,
      displayValue: targetSiteArea !== null ? `${Math.round(targetSiteArea).toLocaleString()}㎡` : '문서 미기재 (기존값 유지)',
      evidence: siteAreaHit?.evidence,
    },
    {
      key: 'zoningDistrict',
      label: '용도지역',
      targetSection: '2. 용도지역·법규',
      found: Boolean(zoningHit),
      displayValue: zoningHit ? `${zoningHit.name} (${zoningHit.bcrMax}/${zoningHit.typicalFar}%)` : '문서 미기재 (기존값 유지)',
      evidence: zoningHit?.evidence,
    },
    {
      key: 'bcrLimit',
      label: '건폐율 상한',
      targetSection: '2. 건폐율',
      found: maxBcrOverride !== null || Boolean(zoningHit),
      displayValue:
        maxBcrOverride !== null
          ? `${maxBcrOverride}% (지침 명시)`
          : zoningHit
            ? `${zoningHit.bcrMax}% (용도지역 연동)`
            : '문서 미기재',
    },
    {
      key: 'farLimit',
      label: '용적률 상한',
      targetSection: '2. 용적률',
      found: maxFarOverride !== null || Boolean(zoningHit),
      displayValue:
        maxFarOverride !== null
          ? `${maxFarOverride}% (지침 명시)`
          : zoningHit
            ? `${zoningHit.typicalFar}% (용도지역 연동)`
            : '문서 미기재',
    },
    {
      key: 'floors',
      label: '계획 층수',
      targetSection: '2. 지상 층수',
      found: targetFloors !== null || targetBasementFloors !== null,
      displayValue: floorLabelParts.length > 0 ? floorLabelParts.join(' / ') : '문서 미기재 (기존값 유지)',
    },
    {
      key: 'grossArea',
      label: '목표 연면적',
      targetSection: '2단계 규모 기준',
      found: targetGrossArea !== null,
      displayValue: targetGrossArea !== null ? `${Math.round(targetGrossArea).toLocaleString()}㎡` : '문서 미기재 (대지 기준 산정)',
      evidence: grossAreaHit?.evidence,
    },
    {
      key: 'parking',
      label: '요구 주차대수',
      targetSection: '2단계 주차 기준',
      found: targetParkingCount !== null,
      displayValue: targetParkingCount !== null ? `${targetParkingCount}대` : `용도 법정기준(${findParkingForMajor(inferredModel.majorCode).sqmPerSpace}㎡/대)`,
    },
    {
      key: 'floorHeight',
      label: '기준 층고 · 높이',
      targetSection: '3단계 3D 매스',
      found: targetFloorHeight !== null || maxHeightMeters !== null,
      displayValue:
        [targetFloorHeight ? `층고 ${targetFloorHeight}m` : '', maxHeightMeters ? `최고높이 ${maxHeightMeters}m` : '']
          .filter(Boolean)
          .join(' · ') || '문서 미기재 (기본 3.8m)',
    },
    {
      key: 'concept',
      label: '핵심 컨셉 · 설계지침',
      targetSection: '3. 컨셉 한 줄',
      found: Boolean(extractedConceptStatement),
      displayValue: extractedConceptStatement || '문서 미기재 (기존 컨셉 유지)',
    },
    {
      key: 'envInputs',
      label: '주변환경 조건',
      targetSection: '4. 주변환경 인풋',
      found: envFoundCount > 0,
      displayValue: envFoundCount > 0 ? `${envFoundCount}개 항목 자동 입력됨` : '문서 미기재 (직접 입력)',
    },
    {
      key: 'rooms',
      label: '실별 스페이스 프로그램',
      targetSection: '2단계 스페이스표',
      found: requestedRooms.length > 0,
      displayValue:
        requestedRooms.length > 0
          ? `${requestedRooms.length}개 실 우선 반영 (전용 ${roomNetSum.toLocaleString()}㎡)`
          : '실 목록 없음 → 각론 자동보정 적용',
    },
  ];

  const extractedCount = extractedFields.filter((f) => f.found).length;

  return {
    sourceName,
    rawText: text,
    inferredModelCode: inferredModel.code,
    targetGrossArea,
    targetSiteArea,
    targetFloors,
    maxBcrOverride,
    maxFarOverride,
    targetBasementFloors,
    targetFloorHeight,
    maxHeightMeters,
    targetParkingCount,
    extractedTitle,
    extractedClient,
    extractedLocation,
    extractedZoningDistrictId: zoningHit?.id || null,
    extractedZoningName: zoningHit?.name || null,
    extractedConceptStatement,
    extractedEnvInputs,
    extractedFields,
    extractedCount,
    totalFieldCount: extractedFields.length,
    certifications,
    keyGuidelines,
    penalties,
    requestedRooms,
    conflicts,
  };
}

/**
 * Applies a parsed BriefAnalysis directly into every corresponding required field of ProjectState:
 * projectName, clientName, location, selectedModelCode, site (siteArea, zoningDistrictId, bcrLimit,
 * farLimit, floorsAbove, parking), massing (floorHeight), concept (conceptStatement & principles),
 * envInputs, rooms (brief priority -> 각론 site auto-adapt), zoning, and ragDocs.
 */
export function applyBriefAnalysisToProject(
  prev: ProjectState,
  analysis: BriefAnalysis,
  models: ProgramModel[],
  defaultMassing: MassingSettings
): { nextProject: ProjectState; nextModel: ProgramModel; synth: AdaptiveProgramResult } {
  const nextModel = models.find((m) => m.code === analysis.inferredModelCode) || models[0];
  const park = findParkingForMajor(nextModel.majorCode);
  const matchedDistrict = analysis.extractedZoningDistrictId
    ? zoningDistricts.find((d) => d.id === analysis.extractedZoningDistrictId) || null
    : null;

  // 1. Site parameters: apply extracted siteArea, zoningDistrict, bcr, far, floors, parking
  const nextSite: SiteParams = {
    ...prev.site,
    siteArea: analysis.targetSiteArea || prev.site.siteArea,
    floorsAbove: analysis.targetFloors || prev.site.floorsAbove,
    zoningDistrictId: matchedDistrict ? matchedDistrict.id : prev.site.zoningDistrictId,
    bcrLimit: matchedDistrict ? matchedDistrict.bcrMax : prev.site.bcrLimit,
    farLimit: matchedDistrict ? matchedDistrict.typicalFar : prev.site.farLimit,
    parkingStandardId: park.id,
    parkingPerSqm: park.sqmPerSpace,
  };

  if (analysis.maxBcrOverride !== null && analysis.maxBcrOverride !== undefined) {
    nextSite.bcrLimit = analysis.maxBcrOverride;
  }
  if (analysis.maxFarOverride !== null && analysis.maxFarOverride !== undefined) {
    nextSite.farLimit = analysis.maxFarOverride;
  }

  // If brief explicitly requests a parking count and gross area is known, align parking ratio
  if (analysis.targetParkingCount && analysis.targetParkingCount > 0) {
    const refGross =
      analysis.targetGrossArea ||
      Math.round((nextSite.siteArea * nextSite.farLimit) / 100 * 0.85);
    if (refGross > 100) {
      nextSite.parkingPerSqm = Math.max(20, Math.min(400, Math.round(refGross / analysis.targetParkingCount)));
    }
  }

  // 2. Adaptive space program (Priority 1: brief rooms -> Priority 2: 각론 site-adapted)
  const synth = synthesizeAdaptiveProgram(analysis, nextModel, nextSite, nextModel.grossingFactor);

  // 3. Massing floorHeight & podiumFloors alignment
  const prevMassing = prev.massing || defaultMassing;
  const nextMassing: MassingSettings = {
    ...prevMassing,
    floorHeight: analysis.targetFloorHeight || prevMassing.floorHeight,
    podiumFloors: Math.max(1, Math.min(prevMassing.podiumFloors, nextSite.floorsAbove)),
  };

  // 4. Concept worksheet update (conceptStatement + brief design principles)
  let nextConcept = prev.concept;
  if (analysis.extractedConceptStatement || analysis.keyGuidelines.length > 0) {
    const extraPrinciples: DesignPrinciple[] = analysis.keyGuidelines.slice(0, 3).map((g, i) => ({
      id: `bp_${i + 1}`,
      code: `P${i + 1}`,
      title: `요구서 핵심지침 ${i + 1}`,
      description: g,
    }));
    nextConcept = {
      ...prev.concept,
      conceptStatement: analysis.extractedConceptStatement || prev.concept.conceptStatement,
      projectIssues:
        analysis.certifications.length > 0
          ? `${analysis.certifications.join(', ')} 대응 및 ${analysis.extractedConceptStatement || prev.concept.projectIssues}`
          : prev.concept.projectIssues,
      principles: extraPrinciples.length > 0 ? extraPrinciples : prev.concept.principles,
    };
  }

  // 5. Surrounding environment auto-fill (merge extracted env inputs so Card 4 immediately shows them)
  const nextEnvInputs: Record<string, string> = {
    ...(prev.envInputs || {}),
    ...(analysis.extractedEnvInputs || {}),
  };

  // 6. RAG documents sync
  const nextRagDocs: RagDocument[] = [
    ...(prev.ragDocs || []).filter((d) => d.kind !== 'brief'),
    {
      id: 'brief_main',
      name: analysis.sourceName,
      kind: 'brief',
      text: analysis.rawText,
      addedAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
    },
  ];

  const nextProject: ProjectState = {
    ...prev,
    projectName: analysis.extractedTitle || prev.projectName,
    clientName: analysis.extractedClient || prev.clientName,
    location: analysis.extractedLocation || prev.location,
    selectedModelCode: nextModel.code,
    site: nextSite,
    massing: nextMassing,
    concept: nextConcept,
    envInputs: nextEnvInputs,
    brief: analysis,
    rooms: synth.rooms,
    programSourceNote: synth.summaryNote,
    grossingFactor: nextModel.grossingFactor,
    zoning: { ...nextModel.zoning },
    ragDocs: nextRagDocs,
  };

  return { nextProject, nextModel, synth };
}

function matchLegalOccupancyRule(roomName: string) {
  for (const rule of occupancyAreaRules) {
    if (!rule.isLegal) continue;
    if (rule.id === 'OCC_NURSERY' && /보육실|어린이집/.test(roomName)) return rule;
    if (rule.id === 'OCC_ELDERLY' && /요양.*침실|노인.*침실/.test(roomName)) return rule;
    if (rule.id === 'OCC_HOSP_MULTI' && /4인.*입원|다인.*입원|병실/.test(roomName)) return rule;
    if (rule.id === 'OCC_HOSP_SINGLE' && /1인.*입원|특실/.test(roomName)) return rule;
    if (rule.id === 'OCC_GOSIWON' && /고시원|다중생활/.test(roomName)) return rule;
  }
  return null;
}

export interface AdaptiveProgramResult {
  rooms: RoomItem[];
  sourceMode: 'brief_priority' | 'site_auto_adapted';
  summaryNote: string;
  scaleFactor: number;
}

/**
 * Core Adaptive Space Program Synthesizer:
 * - Priority 1: If the user's requirements/brief specify rooms, use them directly ([요구서 우선]).
 *   If only 1–2 partial rooms were extracted whose area is < 25% of targetGrossArea, keep them at the top
 *   as [요구서 우선] and complement the remaining area with site-adapted 각론 rooms so the building scale stays realistic.
 * - Priority 2: If no rooms are specified in the brief, load from 건축계획 각론 (51 models)
 *   and automatically scale/adapt to fit the site's allowable scale (대지면적 × 용적률 · 건폐율 · 층수)
 *   while protecting statutory legal per-person minimums ([각론·계획지 자동보정]).
 */
export function synthesizeAdaptiveProgram(
  brief: BriefAnalysis | undefined,
  model: ProgramModel,
  site: SiteParams,
  grossingFactor: number
): AdaptiveProgramResult {
  const maxFarGross = (site.siteArea * site.farLimit) / 100;
  const maxBcrGross = (site.siteArea * (site.bcrLimit / 100)) * Math.max(1, site.floorsAbove);
  const siteEnvelopeGross = Math.min(maxFarGross, maxBcrGross);

  // PRIORITY 1: Explicit requested rooms in client/competition brief
  if (brief && brief.requestedRooms.length > 0) {
    const briefRooms: RoomItem[] = brief.requestedRooms.map((r, i) => {
      const legalRule = matchLegalOccupancyRule(r.name);
      return {
        id: `brief_${i}_${Date.now().toString(36).slice(-3)}`,
        zone: r.zone,
        zoneLabel: ZONE_LABELS[r.zone],
        name: r.name,
        qty: r.qty,
        unitArea: r.area,
        calcMode: 'fixed',
        legalMinSqmPerPerson: legalRule?.sqmPerPerson,
        lawRef: legalRule?.lawRef,
        note: '[요구서 우선]',
      };
    });

    const netSum = briefRooms.reduce((s, r) => s + r.qty * r.unitArea, 0);
    const estGross = Math.round(netSum * grossingFactor);

    // Partial-table guard: if only 1–2 rooms were mentioned and cover < 25% of targetGrossArea,
    // preserve them at top ([요구서 우선]) and fill remaining area with scaled 각론 rooms
    const targetRefGross = brief.targetGrossArea || 0;
    const isPartialSnippet =
      briefRooms.length <= 2 && targetRefGross >= 300 && estGross < targetRefGross * 0.25;

    if (!isPartialSnippet) {
      return {
        rooms: briefRooms,
        sourceMode: 'brief_priority',
        scaleFactor: 1,
        summaryNote: `[요구서 우선] '${brief.sourceName}' 명시 ${briefRooms.length}개 실 우선 반영 · 추정 연면적 ${estGross.toLocaleString()}㎡ (대지 허용 최대 ${Math.round(siteEnvelopeGross).toLocaleString()}㎡)`,
      };
    }

    const remainGross = Math.max(120, Math.min(targetRefGross, siteEnvelopeGross * 1.05) - estGross);
    const remainNet = remainGross / Math.max(1.1, grossingFactor);
    const existingNames = new Set(briefRooms.map((r) => r.name.replace(/\s+/g, '').toLowerCase()));
    const extraModelRooms = model.rooms.filter(
      (r) => !existingNames.has(r.name.replace(/\s+/g, '').toLowerCase())
    );
    const baseExtraNet = extraModelRooms.reduce((s, r) => s + r.qty * r.unitArea, 0) || 1000;
    const fillScale = Math.max(0.25, Math.min(4.0, remainNet / baseExtraNet));

    const complementedRooms: RoomItem[] = [
      ...briefRooms,
      ...extraModelRooms.map((r, i) => {
        const zone = (['Z1', 'Z2', 'Z3', 'Z4', 'Z5'].includes(r.zone) ? r.zone : 'Z1') as ZoneCode;
        const legalRule = matchLegalOccupancyRule(r.name);
        let scaledArea = Math.max(6, Math.round(r.unitArea * fillScale));
        if (legalRule) {
          const minTotal = Math.ceil(legalRule.sqmPerPerson * legalRule.defaultPersons);
          if (scaledArea < minTotal) scaledArea = minTotal;
        }
        return {
          id: `${model.code}_cmp_${i}`,
          zone,
          zoneLabel: r.zoneLabel,
          name: r.name,
          qty: r.qty,
          unitArea: scaledArea,
          calcMode: 'fixed' as const,
          legalMinSqmPerPerson: legalRule?.sqmPerPerson,
          lawRef: legalRule?.lawRef,
          note: `[각론 보완 ×${fillScale.toFixed(2)}]`,
        };
      }),
    ];
    const totalCompGross = Math.round(
      complementedRooms.reduce((s, r) => s + r.qty * r.unitArea, 0) * grossingFactor
    );
    return {
      rooms: complementedRooms,
      sourceMode: 'brief_priority',
      scaleFactor: fillScale,
      summaryNote: `[요구서 우선 + 각론 보완] 명시 ${briefRooms.length}개 실 유지 + 잔여 연면적 각론(${model.code}) 자동 보완 · 총 추정 연면적 ${totalCompGross.toLocaleString()}㎡`,
    };
  }

  // PRIORITY 2: No room list in requirements -> Load 건축계획 각론 & auto-adapt to site envelope
  const baseNet = model.rooms.reduce((s, r) => s + r.qty * r.unitArea, 0) || 1000;
  const desiredGross = brief?.targetGrossArea
    ? Math.min(brief.targetGrossArea, siteEnvelopeGross * 1.05)
    : Math.max(120, siteEnvelopeGross * 0.92);
  const desiredNet = desiredGross / Math.max(1.1, grossingFactor);
  const rawScale = desiredNet / baseNet;
  const scale = Math.max(0.25, Math.min(4.0, rawScale));

  const rooms: RoomItem[] = model.rooms.map((r, i) => {
    const zone = (['Z1', 'Z2', 'Z3', 'Z4', 'Z5'].includes(r.zone) ? r.zone : 'Z1') as ZoneCode;
    const legalRule = matchLegalOccupancyRule(r.name);
    let scaledArea = Math.max(6, Math.round(r.unitArea * scale));
    let protectedNote = '';

    // Protect statutory minimum floor area when scaling down
    if (legalRule) {
      const minTotal = Math.ceil(legalRule.sqmPerPerson * legalRule.defaultPersons);
      if (scaledArea < minTotal) {
        scaledArea = minTotal;
        protectedNote = ` · 법정최소 ${minTotal}㎡ 보호`;
      }
    }

    const scaleTag =
      Math.abs(scale - 1) < 0.04
        ? '[각론 기준]'
        : `[각론·계획지 자동보정 ×${scale.toFixed(2)}${protectedNote}]`;

    return {
      id: `${model.code}_adp_${i}`,
      zone,
      zoneLabel: r.zoneLabel,
      name: r.name,
      qty: r.qty,
      unitArea: scaledArea,
      calcMode: 'fixed',
      legalMinSqmPerPerson: legalRule?.sqmPerPerson,
      lawRef: legalRule?.lawRef,
      note: r.note ? `${scaleTag} ${r.note}` : scaleTag,
    };
  });

  const adaptedGross = Math.round(rooms.reduce((s, r) => s + r.qty * r.unitArea, 0) * grossingFactor);
  return {
    rooms,
    sourceMode: 'site_auto_adapted',
    scaleFactor: scale,
    summaryNote: `[각론·계획지 자동보정] 요구서 실 목록 없음 → 건축계획 각론(${model.code} ${model.title})을 계획지 규모(대지 ${Math.round(
      site.siteArea
    ).toLocaleString()}㎡ · 용적률 ${site.farLimit}% · ${site.floorsAbove}F)에 맞춰 자동 조정(×${scale.toFixed(
      2
    )}, 추정 연면적 ${adaptedGross.toLocaleString()}㎡)`,
  };
}

/**
 * Progressive Disclosure filter for Surrounding Environment Inputs:
 * Shows ONLY the 3-5 environment factors relevant to the selected building type + brief keywords + user-added extras.
 */
export function getRelevantEnvFactors(
  majorCode: string,
  briefText = '',
  extraIds: string[] = []
): { visible: EnvFactorDef[]; hidden: EnvFactorDef[] } {
  const activeSet = new Set<string>(ENV_BY_MAJOR[majorCode] || ['road_access', 'solar_north', 'green_context']);

  // Trigger extra relevant factors only if explicitly mentioned in the brief
  const keywordTriggers: { re: RegExp; id: string }[] = [
    { re: /공원|녹지|학교숲|수변|하천/, id: 'green_context' },
    { re: /소음|간선도로|철도|진동/, id: 'noise_source' },
    { re: /일조|정북|남향|채광/, id: 'solar_north' },
    { re: /통학|보차\s*분리|어린이|학생/, id: 'pedestrian_safety' },
    { re: /하역|유물|무진동|5톤|화물|물류/, id: 'service_truck' },
    { re: /침수|경사|단차|지하\s*수장/, id: 'flood_ground' },
    { re: /지하철|야간\s*개방|주민자치|대중교통/, id: 'transit_civic' },
    { re: /무장애|BF|구급|휠체어/, id: 'barrier_free' },
    { re: /조망|랜드마크|경관|테라스/, id: 'view_landmark' },
    { re: /프라이버시|인접\s*주택|시선/, id: 'privacy_adjacent' },
  ];
  for (const kt of keywordTriggers) {
    if (kt.re.test(briefText)) activeSet.add(kt.id);
  }
  for (const id of extraIds) {
    activeSet.add(id);
  }

  const visible = ENV_CATALOG.filter((e) => activeSet.has(e.id));
  const hidden = ENV_CATALOG.filter((e) => !activeSet.has(e.id));
  return { visible, hidden };
}
