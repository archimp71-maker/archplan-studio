/**
 * Built-in 100% Offline AI Sketch Analyzer, Architectural Precedent Matcher, & Design Advisor.
 * Works with ZERO external dependencies and WITHOUT Ollama installed.
 * When local Ollama IS running, its critique can optionally be layered on top.
 */
import precedentsJson from '../data/precedents.json';
import conceptCollectionJson from '../data/conceptCollection.json';
import {
  BridgeHost,
  DesignAlternative,
  MassingSettings,
  ProgramModel,
  ProjectState,
  StudyPath,
  StudySource,
  ZoneCode,
} from '../types';
import { getRelevantEnvFactors } from './briefEngine';
import { studyPathToMeters } from './bridgeScene';
import { polygonAreaPx } from './vectorize';

export type PartiType =
  | 'courtyard'
  | 'pavilion_cluster'
  | 'bar_linear'
  | 'l_u_wing'
  | 'terrace_stepped'
  | 'podium_tower'
  | 'atrium_block'
  | 'cantilever_plaza';

export interface PrecedentPreset {
  label: string;
  podiumFloors?: number;
  towerInset?: number;
  planLayoutType?: 'double_loaded' | 'single_loaded' | 'central_core';
  corridorWidth?: number;
  applySolarSetback?: boolean;
  conceptHint?: string;
}

export interface PrecedentCase {
  id: string;
  name: string;
  nameEn: string;
  architect: string;
  location: string;
  year: number;
  majorCodes: string[];
  partiTypes: PartiType[];
  envTags: string[];
  keyCue: string;
  lessons: {
    mass: string;
    zoning: string;
    facade: string;
  };
  applyPreset?: PrecedentPreset;
}

export interface MatchedPrecedent {
  item: PrecedentCase;
  score: number;
  reasons: string[];
}

export interface SketchDiagnosis {
  hasSketch: boolean;
  sourceName: string;
  parti: PartiType;
  partiLabel: string;
  partiReason: string;
  blockCount: number;
  massCount: number;
  zoneCount: number;
  hasSiteTrace: boolean;
  hasAxisTrace: boolean;
  footprintSqm: number;
  estimatedGrossSqm: number;
  estimatedBcrPct: number;
  estimatedFarPct: number;
  targetGrossSqm: number;
  bcrStatus: 'ok' | 'tight' | 'over';
  farStatus: 'ok' | 'tight' | 'over';
  orientation: 'east_west' | 'north_south' | 'balanced';
  orientationLabel: string;
  zoneShares: Partial<Record<ZoneCode, number>>;
  summaryLine: string;
}

export interface DesignSuggestion {
  id: string;
  category: '법규·규모' | '배치·매스' | '조닝·동선' | '채광·환경' | '3D 스터디';
  severity: 'warn' | 'tip' | 'good';
  title: string;
  detail: string;
  actionLabel?: string;
  actionType?: 'patch' | 'save_alt' | 'push_3d';
  patch?: (project: ProjectState, currentMassing: MassingSettings) => Partial<ProjectState>;
  pushHost?: BridgeHost | 'all';
}

export interface BuiltinStudyAdvice {
  diagnosis: SketchDiagnosis;
  precedents: MatchedPrecedent[];
  suggestions: DesignSuggestion[];
  bundledRefs: { id: string; stage: string; title: string; file: string }[];
  generatedAt: string;
}

const PRECEDENTS = precedentsJson as PrecedentCase[];

export const PARTI_LABELS: Record<PartiType, string> = {
  courtyard: '중정·마당 포위형 (Courtyard)',
  pavilion_cluster: '분절·파빌리온 군집형 (Pavilion Cluster)',
  bar_linear: '선형·판상형 (Linear Bar)',
  l_u_wing: 'ㄱ·ㄷ자 윙형 (L / U Wing)',
  terrace_stepped: '계단식·테라스 분절형 (Stepped Terrace)',
  podium_tower: '저층 포디엄 + 상층 타워형 (Podium + Tower)',
  atrium_block: '단일 컴팩트·아트리움형 (Compact Atrium)',
  cantilever_plaza: '개방 광장·캔틸레버형 (Plaza & Cantilever)',
};

function polyAreaM(pts: [number, number][]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  }
  return Math.abs(a / 2);
}

function bboxOf(pts: [number, number][]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY, w: Math.max(0.1, maxX - minX), h: Math.max(0.1, maxY - minY) };
}

function inferPartiFromModel(project: ProjectState, massing: MassingSettings): { parti: PartiType; reason: string } {
  const fl = project.site.floorsAbove || 3;
  const txt = `${project.concept?.conceptStatement || ''} ${project.brief?.rawText || ''}`;
  if (/중정|마당|코트야드|courtyard/i.test(txt)) {
    return { parti: 'courtyard', reason: '컨셉·요구서에 중정·열린 마당 키워드가 반영되어 있습니다.' };
  }
  if (massing.towerInset >= 2.0 && fl >= 3) {
    return { parti: 'terrace_stepped', reason: `상층 후퇴 ${massing.towerInset}m · 지상 ${fl}층 계단식 매스 조건입니다.` };
  }
  if (fl >= 5 && massing.podiumFloors >= 2) {
    return { parti: 'podium_tower', reason: `저층 포디엄 ${massing.podiumFloors}F + 상층부(총 ${fl}F) 적층 구성입니다.` };
  }
  if (project.planLayoutType === 'single_loaded') {
    return { parti: 'bar_linear', reason: '단선 평면이 편복도(선형 남향 채광 유리) 구성입니다.' };
  }
  return { parti: 'atrium_block', reason: '컴팩트 단일 볼륨(중앙 코어/아트리움 활용) 기본 구성입니다.' };
}

export function analyzeSketchGeometry(
  source: StudySource | null,
  project: ProjectState,
  currentMassing: MassingSettings
): SketchDiagnosis {
  const siteArea = Math.max(1, project.site.siteArea || 1500);
  const netProgram = project.rooms.reduce((s, r) => s + r.qty * r.unitArea, 0);
  const targetGrossSqm = Math.round(
    project.brief?.targetGrossArea || netProgram * (project.grossingFactor || 1.35)
  );
  const defaultFloors = Math.max(1, project.site.floorsAbove || 3);

  if (!source) {
    const inferred = inferPartiFromModel(project, currentMassing);
    const estFoot = Math.min(siteArea * (project.site.bcrLimit / 100), targetGrossSqm / defaultFloors);
    const bcrPct = Math.round((estFoot / siteArea) * 1000) / 10;
    const farPct = Math.round((targetGrossSqm / siteArea) * 1000) / 10;
    return {
      hasSketch: false,
      sourceName: '현재 프로젝트 모델 기준',
      parti: inferred.parti,
      partiLabel: PARTI_LABELS[inferred.parti],
      partiReason: inferred.reason,
      blockCount: 1,
      massCount: 1,
      zoneCount: 0,
      hasSiteTrace: !!(project.cadastral?.parcelMeters && project.cadastral.parcelMeters.length >= 3),
      hasAxisTrace: false,
      footprintSqm: Math.round(estFoot),
      estimatedGrossSqm: targetGrossSqm,
      estimatedBcrPct: bcrPct,
      estimatedFarPct: farPct,
      targetGrossSqm,
      bcrStatus: bcrPct > project.site.bcrLimit ? 'over' : bcrPct > project.site.bcrLimit * 0.88 ? 'tight' : 'ok',
      farStatus: farPct > project.site.farLimit ? 'over' : farPct > project.site.farLimit * 0.9 ? 'tight' : 'ok',
      orientation: 'balanced',
      orientationLabel: '균형형 (스케치 첨부 시 정밀 방위 판독)',
      zoneShares: {},
      summaryLine: `스케치 미첨부 상태 — 현재 계획 조건(${PARTI_LABELS[inferred.parti]}, 지상 ${defaultFloors}F, 목표 연면적 ${targetGrossSqm.toLocaleString()}㎡)을 기준으로 사례를 매칭했습니다.`,
    };
  }

  const masses = source.paths.filter((p) => p.role === 'mass' && p.closed && p.pts.length >= 3);
  const zones = source.paths.filter((p) => p.role === 'zone' && p.closed && p.pts.length >= 3);
  const sites = source.paths.filter((p) => p.role === 'site' && p.pts.length >= 3);
  const axes = source.paths.filter((p) => p.role === 'axis' && p.pts.length >= 2);
  const blocks: StudyPath[] = [...masses, ...zones];

  const allPts: [number, number][] = [];
  let footprintSqm = 0;
  let grossSqm = 0;
  const floorSet = new Set<number>();
  const zoneAreas: Partial<Record<ZoneCode, number>> = {};

  for (const b of blocks) {
    const mPts = studyPathToMeters(source, b);
    allPts.push(...mPts);
    const a = polyAreaM(mPts) || polygonAreaPx(b.pts) * source.metersPerPx * source.metersPerPx;
    footprintSqm += a;
    if (b.role === 'mass') {
      const fl = Math.max(1, b.floors || defaultFloors);
      floorSet.add(fl);
      grossSqm += a * fl;
    } else {
      grossSqm += a * Math.min(2, defaultFloors);
      if (b.zone) zoneAreas[b.zone] = (zoneAreas[b.zone] || 0) + a;
    }
  }

  // Fallback if user left everything as 'line'
  if (blocks.length === 0) {
    for (const p of source.paths) {
      if (p.role !== 'ignore') allPts.push(...studyPathToMeters(source, p));
    }
  }

  const bb = allPts.length >= 2 ? bboxOf(allPts) : { w: 20, h: 15, minX: -10, maxX: 10, minY: -7.5, maxY: 7.5 };
  const bboxArea = Math.max(1, bb.w * bb.h);
  const fillRatio = Math.min(1, footprintSqm / bboxArea);
  const aspect = Math.max(bb.w, bb.h) / Math.max(0.5, Math.min(bb.w, bb.h));
  const orientation: SketchDiagnosis['orientation'] =
    bb.w > bb.h * 1.28 ? 'east_west' : bb.h > bb.w * 1.28 ? 'north_south' : 'balanced';
  const orientationLabel =
    orientation === 'east_west'
      ? `동서 장축형 (${bb.w.toFixed(0)}m × ${bb.h.toFixed(0)}m — 남향 채광 면적 유리)`
      : orientation === 'north_south'
        ? `남북 장축형 (${bb.w.toFixed(0)}m × ${bb.h.toFixed(0)}m — 정북 일조·동서 일사 대응 중요)`
        : `정방·균형형 (${bb.w.toFixed(0)}m × ${bb.h.toFixed(0)}m)`;

  // Parti classification from actual vector geometry
  let parti: PartiType = 'atrium_block';
  let partiReason = '';
  if (floorSet.size >= 2) {
    parti = 'terrace_stepped';
    partiReason = `스케치 매스 ${blocks.length}개가 서로 다른 층수(${Array.from(floorSet).sort((a, b) => a - b).join('F/')}F)로 분절된 계단식 구성입니다.`;
  } else if (blocks.length >= 3 && fillRatio < 0.62) {
    parti = 'courtyard';
    partiReason = `${blocks.length}개 매스/조닝 영역이 외부 경계 대비 ${Math.round(fillRatio * 100)}%만 채우며 중앙·사이 마당(중정)을 형성하고 있습니다.`;
  } else if (blocks.length >= 3) {
    parti = 'pavilion_cluster';
    partiReason = `${blocks.length}개의 독립 매스·조닝 볼륨이 기능별로 분절된 클러스터형 배치입니다.`;
  } else if (blocks.length === 2 && fillRatio < 0.72) {
    parti = 'l_u_wing';
    partiReason = `2개 볼륨이 직교 또는 분절 조합되어 외부 마당을 품는 ㄱ·ㄷ자 윙형 구성입니다.`;
  } else if (aspect >= 1.85) {
    parti = 'bar_linear';
    partiReason = `장단비 ${aspect.toFixed(1)}:1의 선형 매스로, 복도·채광축 정리가 명쾌한 판상형 구성입니다.`;
  } else if (defaultFloors >= 5 && currentMassing.podiumFloors >= 2) {
    parti = 'podium_tower';
    partiReason = `지상 ${defaultFloors}층 고층 조건에 컴팩트한 풋프린트를 가진 포디엄+타워형 구성입니다.`;
  } else if (fillRatio < 0.66 && blocks.length >= 1) {
    parti = 'courtyard';
    partiReason = `외곽 경계 내부에 빈 여백(${Math.round((1 - fillRatio) * 100)}%)이 확보된 중정·마당 포위형 구성입니다.`;
  } else {
    parti = 'atrium_block';
    partiReason = `컴팩트 단일 볼륨(충전율 ${Math.round(fillRatio * 100)}%)으로 내부 아트리움·코어 집약에 유리한 구성입니다.`;
  }

  // Reference site area: prefer traced site polygon if present & plausible, else project siteArea
  let refSiteArea = siteArea;
  if (sites.length > 0) {
    const tracedSiteA = polyAreaM(studyPathToMeters(source, sites[0]));
    if (tracedSiteA >= 40) refSiteArea = tracedSiteA;
  }

  const estimatedBcrPct = Math.round((footprintSqm / Math.max(1, refSiteArea)) * 1000) / 10;
  const estimatedFarPct = Math.round((grossSqm / Math.max(1, refSiteArea)) * 1000) / 10;

  const zoneTotal = Object.values(zoneAreas).reduce((a, b) => a + (b || 0), 0) || 1;
  const zoneShares: Partial<Record<ZoneCode, number>> = {};
  (Object.keys(zoneAreas) as ZoneCode[]).forEach((k) => {
    zoneShares[k] = Math.round(((zoneAreas[k] || 0) / zoneTotal) * 100);
  });

  const bcrStatus: SketchDiagnosis['bcrStatus'] =
    estimatedBcrPct > project.site.bcrLimit
      ? 'over'
      : estimatedBcrPct > project.site.bcrLimit * 0.88
        ? 'tight'
        : 'ok';
  const farStatus: SketchDiagnosis['farStatus'] =
    estimatedFarPct > project.site.farLimit
      ? 'over'
      : estimatedFarPct > project.site.farLimit * 0.9
        ? 'tight'
        : 'ok';

  return {
    hasSketch: true,
    sourceName: source.name,
    parti,
    partiLabel: PARTI_LABELS[parti],
    partiReason,
    blockCount: blocks.length,
    massCount: masses.length,
    zoneCount: zones.length,
    hasSiteTrace: sites.length > 0,
    hasAxisTrace: axes.length > 0,
    footprintSqm: Math.round(footprintSqm),
    estimatedGrossSqm: Math.round(grossSqm),
    estimatedBcrPct,
    estimatedFarPct,
    targetGrossSqm,
    bcrStatus,
    farStatus,
    orientation,
    orientationLabel,
    zoneShares,
    summaryLine: `${PARTI_LABELS[parti]} · 스케치 건축면적 약 ${Math.round(footprintSqm).toLocaleString()}㎡ (추정 건폐율 ${estimatedBcrPct}% / 한도 ${project.site.bcrLimit}%) · 추정 연면적 약 ${Math.round(grossSqm).toLocaleString()}㎡ (목표 ${targetGrossSqm.toLocaleString()}㎡)`,
  };
}

export function matchPrecedents(
  diag: SketchDiagnosis,
  project: ProjectState,
  currentModel: ProgramModel,
  topK = 3
): MatchedPrecedent[] {
  const major = currentModel.majorCode;
  const relevantEnvIds = new Set(
    getRelevantEnvFactors(major, project.brief?.rawText || '', project.extraEnvIds || []).visible.map((e) => e.id)
  );
  // Also prioritize env factors where user actually typed context
  const filledEnvIds = new Set(
    Object.entries(project.envInputs || {})
      .filter(([, v]) => v && v.trim().length > 0)
      .map(([k]) => k)
  );

  const scored: MatchedPrecedent[] = PRECEDENTS.map((item) => {
    let score = 0;
    const reasons: string[] = [];

    if (item.partiTypes.includes(diag.parti)) {
      score += 42;
      reasons.push(`스케치 배치유형(${diag.partiLabel.split(' ')[0]}) 일치`);
    }
    if (item.majorCodes.includes(major)) {
      score += 36;
      reasons.push(`건축용도(${currentModel.code} ${currentModel.title.split(' ')[0]}) 부합`);
    } else if (item.majorCodes.includes('M')) {
      score += 10;
    }

    const envMatches: string[] = [];
    for (const tag of item.envTags) {
      if (filledEnvIds.has(tag)) {
        score += 12;
        envMatches.push(tag);
      } else if (relevantEnvIds.has(tag)) {
        score += 6;
      }
    }
    if (envMatches.length > 0) {
      reasons.push(`입력한 주변환경(${envMatches.length}개 조건) 부합`);
    } else if (item.envTags.some((t) => relevantEnvIds.has(t))) {
      reasons.push('주요 대지·환경 계획 포인트 연계');
    }

    // Small bonus for Korean precedent when legal setbacks/Korean context dominate
    if (/서울|경기|세종|강원|전국/.test(item.location)) score += 4;

    return { item, score, reasons: reasons.slice(0, 3) };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

export function buildDesignRecommendations(
  diag: SketchDiagnosis,
  precedents: MatchedPrecedent[],
  project: ProjectState,
  currentModel: ProgramModel,
  currentMassing: MassingSettings
): DesignSuggestion[] {
  const out: DesignSuggestion[] = [];
  const siteArea = Math.max(1, project.site.siteArea || 1500);
  const maxFootprint = Math.round(siteArea * (project.site.bcrLimit / 100));

  // 1. BCR / Scale check
  if (diag.hasSketch && diag.bcrStatus === 'over') {
    const excess = Math.max(1, diag.footprintSqm - maxFootprint);
    const recFloors = Math.min(15, Math.max(project.site.floorsAbove + 1, Math.ceil(diag.targetGrossSqm / Math.max(50, maxFootprint * 0.9))));
    out.push({
      id: 'bcr_over',
      category: '법규·규모',
      severity: 'warn',
      title: `스케치 건폐율(${diag.estimatedBcrPct}%)이 법정 한도(${project.site.bcrLimit}%)를 약 ${excess.toLocaleString()}㎡ 초과`,
      detail: `현 스케치 면적을 그대로 올리면 건폐율 한도를 넘깁니다. 지상 ${recFloors}층으로 층수를 올리고 상층 후퇴(2.5m) 또는 중정 비우기로 1층 건축면적을 ${maxFootprint.toLocaleString()}㎡ 이하로 줄이는 대안을 검토하세요.`,
      actionLabel: `지상 ${recFloors}층 + 상층 후퇴 2.5m 반영`,
      actionType: 'patch',
      patch: (p, m) => ({
        site: { ...p.site, floorsAbove: recFloors },
        massing: { ...m, towerInset: Math.max(2.5, m.towerInset) },
      }),
    });
  } else if (diag.hasSketch && diag.targetGrossSqm > 0 && diag.estimatedGrossSqm > 0) {
    const ratio = diag.estimatedGrossSqm / diag.targetGrossSqm;
    if (ratio < 0.78 || ratio > 1.25) {
      const idealFloors = Math.max(
        1,
        Math.min(15, Math.round(diag.targetGrossSqm / Math.max(50, diag.footprintSqm)))
      );
      out.push({
        id: 'gross_gap',
        category: '법규·규모',
        severity: 'tip',
        title:
          ratio < 0.78
            ? `스케치 추정 연면적(${diag.estimatedGrossSqm.toLocaleString()}㎡)이 목표(${diag.targetGrossSqm.toLocaleString()}㎡)보다 부족`
            : `스케치 추정 연면적(${diag.estimatedGrossSqm.toLocaleString()}㎡)이 목표(${diag.targetGrossSqm.toLocaleString()}㎡)보다 과다`,
        detail: `현재 스케치 풋프린트(약 ${diag.footprintSqm.toLocaleString()}㎡) 기준으로 지상 ${idealFloors}층 전후가 요구서/프로그램 연면적에 가장 근접합니다. (축척 폭 m가 실제 대지와 맞는지도 함께 확인하세요.)`,
        actionLabel: `지상 ${idealFloors}층으로 층수 보정`,
        actionType: 'patch',
        patch: (p) => ({ site: { ...p.site, floorsAbove: idealFloors } }),
      });
    } else {
      out.push({
        id: 'scale_good',
        category: '법규·규모',
        severity: 'good',
        title: `스케치 규모 적정 (추정 건폐율 ${diag.estimatedBcrPct}% / 연면적 ${diag.estimatedGrossSqm.toLocaleString()}㎡)`,
        detail: `법정 건폐율(${project.site.bcrLimit}%)과 목표 연면적(${diag.targetGrossSqm.toLocaleString()}㎡) 범위 안에 안정적으로 들어옵니다. 현재 안을 '대안 A'로 고정하고 테라스·중정 변형안을 비교해 보세요.`,
        actionLabel: '현재 스케치 조건 대안 스냅샷 저장',
        actionType: 'save_alt',
      });
    }
  }

  // 2. Parti-specific architectural strategy (계획 기준값 explicitly noted)
  if (diag.parti === 'courtyard' || diag.parti === 'pavilion_cluster') {
    const h = project.site.floorsAbove * currentMassing.floorHeight;
    const minCourtyard = Math.round(h * 0.8 * 10) / 10;
    out.push({
      id: 'parti_courtyard',
      category: '배치·매스',
      severity: 'tip',
      title: '중정·분절 배치 채광 폭 및 편복도 동선 제언',
      detail: `중정·사이 마당은 건물 높이(${h.toFixed(1)}m) 대비 폭 ${minCourtyard}m 이상 확보하는 것이 계획 기준값(D/H ≥ 0.8)상 채광·개방감에 유리합니다. 마당 둘레를 편복도(Single-Loaded)로 감싸면 모든 주요 실에서 외부 녹지 조망이 열립니다.`,
      actionLabel: '단선 평면 → 편복도형 적용',
      actionType: 'patch',
      patch: () => ({ planLayoutType: 'single_loaded' }),
    });
  } else if (diag.parti === 'bar_linear' || diag.parti === 'l_u_wing') {
    out.push({
      id: 'parti_linear',
      category: '배치·매스',
      severity: 'tip',
      title: `${diag.orientation === 'north_south' ? '남북 장축 → 서향 일사·정북 일조 대응' : '동서 장축 → 남향 채광·코어 북측 집약'} 제언`,
      detail:
        diag.orientation === 'north_south'
          ? '남북으로 긴 매스는 동·서측 일사 부하가 커지므로 수직 루버 또는 깊은 처마를 계획하고, 북측 끝단은 정북 일조 사선제한을 계단식 테라스로 처리하면 유리합니다.'
          : '동서 장축은 남향 채광 면적이 최대화되는 이상적 조건입니다. 계단·화장실·설비 코어를 북측에 밀착 배치해 핵심 실(Z1)의 남향 개방률을 높이세요.',
      actionLabel: '정북 일조권 사선 + 후퇴 2.0m 적용',
      actionType: 'patch',
      patch: (_p, m) => ({ massing: { ...m, applySolarSetback: true, towerInset: Math.max(2.0, m.towerInset) } }),
    });
  } else {
    out.push({
      id: 'parti_atrium',
      category: '배치·매스',
      severity: 'tip',
      title: '단일 컴팩트 매스 → 중앙 아트리움·보이드 채광 제언',
      detail:
        '깊은 단일 볼륨은 중앙부 자연채광이 부족해지기 쉽습니다. 중앙 코어 인접부에 2~3개층 오픈 아트리움(천창)을 뚫어 수직 시각 연결과 소음 완충존을 동시에 확보하세요.',
      actionLabel: '단선 평면 → 중앙코어형 적용',
      actionType: 'patch',
      patch: () => ({ planLayoutType: 'central_core' }),
    });
  }

  // 3. Zoning & circulation balance
  const hasPublicZone = (diag.zoneShares.Z2 || 0) > 0;
  const hasCoreZone = (diag.zoneShares.Z1 || 0) > 0;
  if (diag.hasSketch && !hasPublicZone && diag.zoneCount > 0) {
    out.push({
      id: 'zone_public_missing',
      category: '조닝·동선',
      severity: 'tip',
      title: '공용·진입 영역(Z2)이 스케치 조닝에 명시되지 않음',
      detail: `${currentModel.title} 계획에서는 전면 도로·광장과 접하는 1층 공용 로비·홀(Z2)을 완충 지대로 두어야 핵심 기능(Z1)과 서비스 동선(Z5)의 충돌을 막을 수 있습니다. 스케치의 진입측 영역 하나를 클릭해 [조닝 → Z2 공용·진입]으로 지정해 보세요.`,
    });
  } else if (hasPublicZone && hasCoreZone) {
    out.push({
      id: 'zone_balance',
      category: '조닝·동선',
      severity: 'good',
      title: `공·사 조닝 분리 확인 (Z1 핵심 ${diag.zoneShares.Z1}% · Z2 공용 ${diag.zoneShares.Z2}%)`,
      detail:
        '스케치 단계에서 핵심 영역과 공용 진입 영역이 잘 구분되었습니다. 후면/측면에 하역·설비(Z5) 및 코어를 배치하면 보차 분리와 무장애(BF) 동선이 깔끔하게 정리됩니다.',
    });
  } else {
    out.push({
      id: 'zone_guide',
      category: '조닝·동선',
      severity: 'tip',
      title: `${currentModel.title} 핵심 동선 원칙 (${currentModel.zoning.horizontal.slice(0, 38)}…)`,
      detail: `각론 기준 수평 조닝: ${currentModel.zoning.horizontal} / 수직 조닝: ${currentModel.zoning.vertical}`,
    });
  }

  // 4. Top precedent takeaway
  if (precedents.length > 0) {
    const top = precedents[0].item;
    out.push({
      id: `prec_${top.id}`,
      category: '채광·환경',
      severity: 'tip',
      title: `추천 사례 「${top.name}」 전략 적용해 보기`,
      detail: `${top.keyCue}. 특히 ${top.lessons.facade}`,
      actionLabel: top.applyPreset?.label || '사례 전략 3D 매스에 적용',
      actionType: 'patch',
      patch: (p, m) => applyPrecedentPreset(top, p, m),
    });
  }

  // 5. 3D Study next step
  out.push({
    id: 'push_3d_study',
    category: '3D 스터디',
    severity: 'tip',
    title: '벡터 스케치를 SketchUp · CAD · Revit 3D 매스로 바로 비교 검증',
    detail:
      '현재 벡터화한 스케치(대지·매스·조닝)를 3D 프로그램으로 보내 일조·조망·주변 맥락을 입체로 다듬고, 수정한 매스는 [선택 보내기 / APSEND]로 ArchPlan에 다시 불러올 수 있습니다.',
    actionLabel: '연결된 3D 앱(SketchUp·CAD·Revit)에 전송',
    actionType: 'push_3d',
    pushHost: 'all',
  });

  return out;
}

export function applyPrecedentPreset(
  prec: PrecedentCase,
  project: ProjectState,
  currentMassing: MassingSettings
): Partial<ProjectState> {
  const pre = prec.applyPreset;
  if (!pre) return {};
  const nextMassing: MassingSettings = {
    ...currentMassing,
    podiumFloors: pre.podiumFloors ?? currentMassing.podiumFloors,
    towerInset: pre.towerInset ?? currentMassing.towerInset,
    applySolarSetback: pre.applySolarSetback ?? currentMassing.applySolarSetback,
    designDevNotes: [
      currentMassing.designDevNotes,
      `[사례 적용: ${prec.name}] ${pre.conceptHint || prec.keyCue}`,
    ]
      .filter(Boolean)
      .join('\n'),
  };
  const patch: Partial<ProjectState> = { massing: nextMassing };
  if (pre.planLayoutType) patch.planLayoutType = pre.planLayoutType;
  if (pre.corridorWidth) patch.corridorWidth = pre.corridorWidth;
  if (pre.conceptHint) {
    patch.concept = {
      ...project.concept,
      conceptStatement: pre.conceptHint,
    };
  }
  return patch;
}

export function buildAlternativeSnapshotFromProject(
  project: ProjectState,
  currentMassing: MassingSettings,
  labelPrefix = '스케치 대안'
): DesignAlternative {
  const alts = project.alternatives || [];
  const letter = String.fromCharCode(65 + (alts.length % 26));
  const net = project.rooms.reduce((s, r) => s + r.qty * r.unitArea, 0);
  const gross = Math.round(net * (project.grossingFactor || 1.35));
  const siteArea = Math.max(1, project.site.siteArea || 1500);
  const estFoot = Math.min(siteArea * (project.site.bcrLimit / 100), gross / Math.max(1, project.site.floorsAbove));
  return {
    id: `alt_${Date.now().toString(36)}`,
    name: `${labelPrefix} ${letter}`,
    createdAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
    note: `${project.site.floorsAbove}F · 후퇴 ${currentMassing.towerInset}m · ${
      project.planLayoutType === 'single_loaded'
        ? '편복도'
        : project.planLayoutType === 'central_core'
          ? '중앙코어'
          : '중복도'
    }`,
    floorsAbove: project.site.floorsAbove,
    massing: { ...currentMassing },
    layoutType: project.planLayoutType || 'double_loaded',
    bcrPct: Math.round((estFoot / siteArea) * 1000) / 10,
    farPct: Math.round((gross / siteArea) * 1000) / 10,
    grossArea: gross,
  };
}

export function runBuiltinSketchAdvisor(
  source: StudySource | null,
  project: ProjectState,
  currentModel: ProgramModel,
  currentMassing: MassingSettings
): BuiltinStudyAdvice {
  const diagnosis = analyzeSketchGeometry(source, project, currentMassing);
  const precedents = matchPrecedents(diagnosis, project, currentModel, 3);
  const suggestions = buildDesignRecommendations(diagnosis, precedents, project, currentModel, currentMassing);

  const boards = (conceptCollectionJson.bundledBoards || []) as {
    id: string;
    stage: string;
    title: string;
    file: string;
  }[];
  // Prefer Parti/Massing/Site boards matching the design study stage
  const bundledRefs = boards.filter((b) => /01_|02_|05_|06_/.test(b.id)).slice(0, 4);

  return {
    diagnosis,
    precedents,
    suggestions,
    bundledRefs,
    generatedAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
  };
}

/** Format BuiltinStudyAdvice into concise Korean markdown for the AI Chat Drawer. */
export function formatAdviceForChat(advice: BuiltinStudyAdvice): string {
  const d = advice.diagnosis;
  const lines: string[] = [
    `🏛️ **내장 AI 스케치 사례분석 · 설계 제언** (Ollama 없이 100% 오프라인 작동)`,
    `• **배치 판독**: **${d.partiLabel}** — ${d.partiReason}`,
    `• **규모·방위**: ${d.summaryLine} | ${d.orientationLabel}`,
    '',
    '📚 **맞춤형 건축 사례분석 (Top 3)**',
    ...advice.precedents.map(
      (p, i) =>
        `${i + 1}. **${p.item.name}** (${p.item.architect}, ${p.item.location} ${p.item.year}) — ${p.reasons.join(' · ')}\n   - 핵심: ${p.item.keyCue}\n   - 배치·조닝: ${p.item.lessons.zoning}`
    ),
    '',
    '💡 **설계 개선 제언**',
    ...advice.suggestions
      .slice(0, 4)
      .map((s) => `- **[${s.category}] ${s.title}**: ${s.detail}`),
  ];
  return lines.join('\n');
}
