import competitionBriefsJson from '../data/competitionBriefs.json';
import regulationsJson from '../data/regulations.json';
import {
  BriefAnalysis,
  BriefRoomSpec,
  ProgramModel,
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

export function findParkingForMajor(majorCode: string) {
  return (
    parkingStandards.find((p) => p.majorCodes.includes(majorCode)) ||
    parkingStandards[1]
  );
}

export function matchZoningDistrictByName(zoningName: string) {
  if (!zoningName) return null;
  const compact = zoningName.replace(/\s+/g, '');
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

const KEYWORD_MODEL_HINTS: { re: RegExp; code: string }[] = [
  { re: /생활\s*soc|복합문화체육|복합커뮤니티|복합시설/i, code: 'M3' },
  { re: /도서관|자료실|북카페/i, code: 'E5' },
  { re: /박물관|미술관|수장고|전시관|기념관/i, code: 'F2' },
  { re: /공연장|콘서트홀|극장|아트센터/i, code: 'F1' },
  { re: /행정복지|주민센터|공공청사|구청사|시청사|민원실/i, code: 'B2' },
  { re: /고등학교|중학교|초등학교|미래학교|보통교실|학교/i, code: 'E1' },
  { re: /대학교|캠퍼스|강의동/i, code: 'E2' },
  { re: /연구소|R&D|실험동/i, code: 'E3' },
  { re: /유치원|어린이집|보육실/i, code: 'H3' },
  { re: /노인|요양|실버|경로/i, code: 'H4' },
  { re: /병원|의료원|입원실|응급실|외래/i, code: 'H1' },
  { re: /보건소|클리닉|의원/i, code: 'H2' },
  { re: /공동주택|아파트|행복주택|공공주택|세대/i, code: 'A2' },
  { re: /단독주택|전원주택|타운하우스/i, code: 'A1' },
  { re: /기숙사|셰어하우스|코리빙/i, code: 'A4' },
  { re: /오피스|사옥|업무시설|지식산업/i, code: 'B1' },
  { re: /근린생활|근생|카페|상가|스튜디오/i, code: 'C1' },
  { re: /쇼핑몰|백화점|판매시설/i, code: 'C2' },
  { re: /호텔|리조트|숙박|게스트하우스/i, code: 'D1' },
  { re: /교회|성당|사찰|종교/i, code: 'G1' },
  { re: /체육관|수영장|운동시설|스포츠센터/i, code: 'I1' },
  { re: /터미널|역사|교통/i, code: 'J1' },
  { re: /공장|물류|창고|데이터센터/i, code: 'K1' },
];

export function inferModelCodeFromText(text: string, models: ProgramModel[], fallback = 'F2'): string {
  for (const hint of KEYWORD_MODEL_HINTS) {
    if (hint.re.test(text) && models.some((m) => m.code === hint.code)) {
      return hint.code;
    }
  }
  const low = text.toLowerCase();
  for (const m of models) {
    if (low.includes(m.title.toLowerCase())) return m.code;
  }
  return fallback;
}

function inferRoomZone(name: string): ZoneCode {
  if (/로비|홀|현관|북카페|라운지|대기|광장|홈베이스|아트리움|진입|안내/.test(name)) return 'Z2';
  if (/기계|전기|설비|방재|하역|주차|창고|계량|수장|보존서고|서고|화물|청소|MDF|EPS/.test(name)) return 'Z5';
  if (/사무|행정|관장|동장|교무|관리|경비|운영|학예|임원|직원/.test(name)) return 'Z4';
  if (/강당|세미나|회의|교육|식당|급식|탈의|샤워|상담|키즈|돌봄|어린이집|주민공동|복리|카페/.test(name)) return 'Z3';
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

export function parseBriefText(
  rawText: string,
  sourceName: string,
  models: ProgramModel[],
  currentSite: SiteParams,
  fallbackModelCode = 'F2'
): BriefAnalysis {
  const text = (rawText || '').replace(/\r/g, '').trim();
  const inferredModelCode = inferModelCodeFromText(text, models, fallbackModelCode);
  const inferredModel = models.find((m) => m.code === inferredModelCode) || models[0];
  const tpl = findTemplateForModel(inferredModel.code, inferredModel.majorCode);

  const parseNum = (re: RegExp): number | null => {
    const m = text.match(re);
    if (!m) return null;
    const v = parseFloat(m[1].replace(/,/g, ''));
    return Number.isFinite(v) && v > 0 ? v : null;
  };

  const targetSiteArea = parseNum(/대지\s*면적\s*[:：]?\s*([\d,]+(?:\.\d+)?)\s*(?:㎡|m2|제곱미터)/i);
  const targetGrossArea = parseNum(/(?:목표\s*|계획\s*)?연\s*면적\s*[:：]?\s*([\d,]+(?:\.\d+)?)\s*(?:㎡|m2|제곱미터)/i);
  const targetFloors = parseNum(/지상\s*(\d+)\s*층/);
  const maxBcrOverride = parseNum(/건폐율\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%?\s*(?:이하|이내)/);

  // Certifications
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

  // Extract requested rooms from bullet/list lines
  const requestedRooms: BriefRoomSpec[] = [];
  const lines = text.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /대지\s*면적|연\s*면적|사업명|용도|필수인증|설계지침|주차\s*\d+대/.test(line)) continue;
    // Match patterns like:
    // "- 종합자료실 750㎡"
    // "- 보통교실 24실 1,620㎡"
    // "- 전용 59㎡ 세대 50세대 2,950㎡"
    // "- 1층 카페 및 전시장 140㎡ (가로 전면 개방)"
    const cleaned = line.replace(/^[-•*·\d.)\]]+\s*/, '').trim();
    const roomMatch = cleaned.match(/^(.+?)\s+(?:(\d+)\s*(?:실|개소|개실|세대|개)\s+)?([\d,]+(?:\.\d+)?)\s*(?:㎡|m2|제곱미터)/i);
    if (!roomMatch) continue;

    const rawName = roomMatch[1].replace(/[:：-]\s*$/, '').trim();
    const qty = roomMatch[2] ? Math.max(1, parseInt(roomMatch[2], 10)) : 1;
    const totalArea = parseFloat(roomMatch[3].replace(/,/g, ''));
    if (!rawName || rawName.length < 2 || rawName.length > 42 || !Number.isFinite(totalArea) || totalArea < 5) {
      continue;
    }
    const unitArea = Math.round((totalArea / qty) * 10) / 10;
    requestedRooms.push({
      name: rawName,
      qty,
      area: unitArea,
      zone: inferRoomZone(rawName),
    });
  }

  // Extract explicit design guideline lines
  const keyGuidelines: string[] = [];
  for (const line of lines) {
    const m = line.match(/^(?:설계지침|핵심지침|요구지침|지침)\s*[:：]\s*(.+)/);
    if (m && m[1].trim()) keyGuidelines.push(m[1].trim());
  }
  if (tpl) {
    for (const g of tpl.keyGuidelines) {
      if (!keyGuidelines.includes(g)) keyGuidelines.push(g);
    }
  }

  const penalties = tpl ? [...tpl.penalties] : ['법정 건폐율·용적률·주차대수 미달', '계획 연면적 기준 초과'];

  // Conflict detection against site envelope
  const conflicts: string[] = [];
  const effSiteArea = targetSiteArea || currentSite.siteArea;
  const maxFarArea = (effSiteArea * currentSite.farLimit) / 100;
  if (targetGrossArea && targetGrossArea > maxFarArea * 1.02) {
    conflicts.push(
      `요구 연면적(${Math.round(targetGrossArea).toLocaleString()}㎡)이 현재 용도지역 허용 용적률 연면적(${Math.round(maxFarArea).toLocaleString()}㎡, ${currentSite.farLimit}%)을 초과합니다. 용도지역 확인 또는 지하층/규모 조정이 필요합니다.`
    );
  }
  if (maxBcrOverride && maxBcrOverride < currentSite.bcrLimit) {
    conflicts.push(
      `지침서 건폐율 상한(${maxBcrOverride}%)이 법정 건폐율(${currentSite.bcrLimit}%)보다 엄격합니다 → 건폐율 ${maxBcrOverride}%로 자동 강화 권장.`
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

  return {
    sourceName,
    rawText: text,
    inferredModelCode: inferredModel.code,
    targetGrossArea,
    targetSiteArea,
    targetFloors,
    maxBcrOverride,
    certifications,
    keyGuidelines,
    penalties,
    requestedRooms,
    conflicts,
  };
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
    const rooms: RoomItem[] = brief.requestedRooms.map((r, i) => {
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

    const netSum = rooms.reduce((s, r) => s + r.qty * r.unitArea, 0);
    const estGross = Math.round(netSum * grossingFactor);
    return {
      rooms,
      sourceMode: 'brief_priority',
      scaleFactor: 1,
      summaryNote: `[요구서 우선] '${brief.sourceName}' 명시 ${rooms.length}개 실 우선 반영 · 추정 연면적 ${estGross.toLocaleString()}㎡ (대지 허용 최대 ${Math.round(siteEnvelopeGross).toLocaleString()}㎡)`,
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
