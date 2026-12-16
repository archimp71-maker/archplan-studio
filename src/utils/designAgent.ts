import {
  BridgeHost,
  DesignAlternative,
  MassingSettings,
  ProgramModel,
  ProjectState,
  RagDocument,
  RoomItem,
  SceneGroupId,
  ZoneCode,
} from '../types';
import { applySetbackToParcel, computePolygonArea, createRectParcel } from './cadastralVector';
import { findTemplateForModel, synthesizeAdaptiveProgram } from './briefEngine';
import { DEFAULT_LLM_CONFIG, runLocalLlm } from './localLlm';
import { buildRagPromptContext, searchRagDocs } from './localRag';
import { buildBridgeScene } from './bridgeScene';
import { formatAdviceForChat, runBuiltinSketchAdvisor } from './sketchAdvisor';

export interface AgentTurnResult {
  reply: string;
  patch: Partial<ProjectState>;
  actionsApplied: string[];
  citations: string[];
  switchDesignTab?: 'board' | 'moodboard' | 'study' | 'zoning' | 'massing' | 'plan' | 'bridge';
}

const DEFAULT_MASSING: MassingSettings = {
  frontSetback: 2.0,
  sideSetback: 1.0,
  rearSetback: 1.5,
  floorHeight: 3.8,
  podiumFloors: 2,
  towerInset: 1.5,
  applySolarSetback: true,
  designDevNotes: '',
};

function computeCurrentMetrics(project: ProjectState) {
  const site = project.site;
  const massing = project.massing || DEFAULT_MASSING;
  const parcel =
    project.cadastral?.parcelMeters && project.cadastral.parcelMeters.length >= 3
      ? project.cadastral.parcelMeters
      : createRectParcel(site.siteArea);
  const basePoly = applySetbackToParcel(
    parcel,
    massing.frontSetback,
    massing.sideSetback,
    massing.rearSetback
  );
  const footArea = Math.min(computePolygonArea(basePoly), site.siteArea * (site.bcrLimit / 100));
  const netArea = project.rooms.reduce((s, r) => s + r.qty * r.unitArea, 0);
  const grossArea = Math.round(netArea * project.grossingFactor);
  const bcrPct = Math.round((footArea / Math.max(1, site.siteArea)) * 1000) / 10;
  const farPct = Math.round((grossArea / Math.max(1, site.siteArea)) * 1000) / 10;
  const reqParking = Math.ceil(grossArea / Math.max(1, site.parkingPerSqm));
  return { footArea, netArea, grossArea, bcrPct, farPct, reqParking };
}

function buildMockJuryCritique(project: ProjectState, currentModel: ProgramModel): string {
  const tpl = findTemplateForModel(currentModel.code, currentModel.majorCode);
  const m = computeCurrentMetrics(project);
  const site = project.site;
  const massing = project.massing || DEFAULT_MASSING;
  const maxFarArea = Math.round((site.siteArea * site.farLimit) / 100);
  const bcrOk = m.bcrPct <= site.bcrLimit + 0.5;
  const farOk = m.farPct <= site.farLimit + 0.5;

  let areaTolOk = true;
  let areaTolMsg = `계획 연면적 ${m.grossArea.toLocaleString()}㎡ (허용 최대 ${maxFarArea.toLocaleString()}㎡)`;
  if (project.brief?.targetGrossArea) {
    const diffPct = ((m.grossArea - project.brief.targetGrossArea) / project.brief.targetGrossArea) * 100;
    areaTolOk = Math.abs(diffPct) <= 5;
    areaTolMsg = `목표 ${Math.round(project.brief.targetGrossArea).toLocaleString()}㎡ 대비 ${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}% (${areaTolOk ? '허용 ±5% 충족' : '허용오차 초과 주의'})`;
  }

  const hasSketch = !!massing.sketchImageDataUrl;
  const hasEnv = Object.values(project.envInputs || {}).some((v) => v && v.trim().length > 0);
  const hasRag = (project.ragDocs?.length || 0) > 0;

  const s1 = (hasEnv ? 22 : 17) + (massing.frontSetback >= 2 ? 2 : 0); // 배치·대지 (25)
  const s2 = (project.rooms.length >= 5 ? 25 : 20) + (areaTolOk ? 4 : 0); // 공간·조닝 (30)
  const s3 = (hasSketch ? 18 : 14) + (massing.towerInset >= 1.5 ? 2 : 1); // 입면·매스 (20)
  const s4 = (bcrOk && farOk ? 20 : 12) + (massing.applySolarSetback ? 3 : 0) + (hasRag ? 2 : 0); // 법규·친환경 (25)
  const total = Math.min(100, s1 + s2 + s3 + s4);

  const lines: string[] = [
    `📋 **설계공모 모의 심사 리포트** — 총점 **${total} / 100점** (${tpl ? tpl.name : `${currentModel.code} ${currentModel.title}`})`,
    '',
    `1. **배치·대지맥락 (${s1}/25)**: ${hasEnv ? '맞춤형 주변환경 입력 반영됨' : '주변환경 입력 보완 권장'}, 전면 이격 ${massing.frontSetback}m · 지상 ${site.floorsAbove}F`,
    `2. **공간·프로그램 (${s2}/30)**: ${project.rooms.length}개 실 구성 · ${areaTolMsg}`,
    `3. **매스·디자인 (${s3}/20)**: ${hasSketch ? '개념 스케치 연동됨' : '개념 스케치 미등록(Step 1에서 추가 권장)'} · 포디엄 ${massing.podiumFloors}F / 상층 후퇴 ${massing.towerInset}m`,
    `4. **법규·친환경 (${s4}/25)**: 건폐율 ${m.bcrPct}%/${site.bcrLimit}% (${bcrOk ? '적합' : '초과'}), 용적률 ${m.farPct}%/${site.farLimit}% (${farOk ? '적합' : '초과'}), 법정 주차 약 ${m.reqParking}대, 정북 일조권 ${massing.applySolarSetback ? '적용' : '미적용'}`,
  ];

  if (tpl?.penalties?.length) {
    lines.push('', `⚠️ **실격·감점 주의항목**: ${tpl.penalties.join(' / ')}`);
  }
  if (!areaTolOk && project.brief?.targetGrossArea) {
    lines.push(`💡 추천 명령: \`연면적 ${Math.round(project.brief.targetGrossArea)}으로 조정\``);
  }
  return lines.join('\n');
}

/**
 * 100% Local Conversational Architectural Design Developer (B안).
 * 1) Deterministic local tool execution immediately mutates 3D massing, setbacks, CAD plan, space program, and alternatives.
 * 2) Local RAG engine cites uploaded municipal ordinances / competition briefs.
 * 3) Optionally enriches design advice using local Ollama (127.0.0.1:11434) if running — zero cloud LLM APIs.
 */
export async function runDesignTurn(
  userText: string,
  project: ProjectState,
  currentModel: ProgramModel,
  useLocalOllama = true
): Promise<AgentTurnResult> {
  const text = userText.trim();
  const actionsApplied: string[] = [];
  const citations: string[] = [];
  const patch: Partial<ProjectState> = {};
  let switchDesignTab: AgentTurnResult['switchDesignTab'] | undefined;

  let nextSite = { ...project.site };
  let nextMassing: MassingSettings = { ...(project.massing || DEFAULT_MASSING) };
  let nextRooms: RoomItem[] = [...project.rooms];
  let nextLayout = project.planLayoutType || 'double_loaded';
  let nextCorridor = project.corridorWidth || 2.4;
  let siteChanged = false;
  let massingChanged = false;
  let roomsChanged = false;

  // 1. Floor count (지상 N층 / N층으로)
  const floorMatch = text.match(/(?:지상\s*)?(\d+)\s*층(?:\s*(?:으로|변경|조정|매스|계획|설계|대안))?/);
  if (floorMatch && !/포디엄\s*\d+층|저층부\s*\d+층/.test(text)) {
    const fl = Math.max(1, Math.min(30, parseInt(floorMatch[1], 10)));
    if (fl !== nextSite.floorsAbove) {
      nextSite.floorsAbove = fl;
      siteChanged = true;
      actionsApplied.push(`지상 ${fl}층 변경`);
      switchDesignTab = 'massing';
    }
  } else if (/1층\s*(?:올려|높여|증축)/.test(text)) {
    nextSite.floorsAbove = Math.min(30, nextSite.floorsAbove + 1);
    siteChanged = true;
    actionsApplied.push(`지상 ${nextSite.floorsAbove}층 (+1F)`);
    switchDesignTab = 'massing';
  } else if (/1층\s*(?:낮춰|줄여)/.test(text)) {
    nextSite.floorsAbove = Math.max(1, nextSite.floorsAbove - 1);
    siteChanged = true;
    actionsApplied.push(`지상 ${nextSite.floorsAbove}층 (-1F)`);
    switchDesignTab = 'massing';
  }

  // 2. Floor height (층고 4.2m)
  const fhMatch = text.match(/층고\s*(?:를|는|은)?\s*(\d+(?:\.\d+)?)\s*m?/i);
  if (fhMatch) {
    const fh = Math.max(2.6, Math.min(7.5, parseFloat(fhMatch[1])));
    nextMassing.floorHeight = fh;
    massingChanged = true;
    actionsApplied.push(`기준 층고 ${fh}m`);
    switchDesignTab = 'massing';
  }

  // 3. Setbacks (전면/측면/후면·북측 이격)
  const frontMatch = text.match(/전면(?:\s*도로)?\s*이격\s*(\d+(?:\.\d+)?)\s*m?/i);
  if (frontMatch) {
    nextMassing.frontSetback = Math.max(0, Math.min(15, parseFloat(frontMatch[1])));
    massingChanged = true;
    actionsApplied.push(`전면 이격 ${nextMassing.frontSetback}m`);
    switchDesignTab = 'massing';
  }
  const sideMatch = text.match(/측면\s*이격\s*(\d+(?:\.\d+)?)\s*m?/i);
  if (sideMatch) {
    nextMassing.sideSetback = Math.max(0, Math.min(10, parseFloat(sideMatch[1])));
    massingChanged = true;
    actionsApplied.push(`측면 이격 ${nextMassing.sideSetback}m`);
    switchDesignTab = 'massing';
  }
  const rearMatch = text.match(/(?:후면|북측)\s*이격\s*(\d+(?:\.\d+)?)\s*m?/i);
  if (rearMatch) {
    nextMassing.rearSetback = Math.max(0, Math.min(15, parseFloat(rearMatch[1])));
    massingChanged = true;
    actionsApplied.push(`후면(북측) 이격 ${nextMassing.rearSetback}m`);
    switchDesignTab = 'massing';
  }

  // 4. Solar setback toggle (일조권 사선제한)
  if (/일조권.*(?:해제|꺼|끄|제외|미적용)/.test(text)) {
    nextMassing.applySolarSetback = false;
    massingChanged = true;
    actionsApplied.push('정북 일조권 사선 해제');
    switchDesignTab = 'massing';
  } else if (/일조권.*(?:적용|켜|키|반영)/.test(text)) {
    nextMassing.applySolarSetback = true;
    massingChanged = true;
    actionsApplied.push('정북 일조권 사선 적용');
    switchDesignTab = 'massing';
  }

  // 5. Podium / tower inset / terrace massing
  const podMatch = text.match(/(?:포디엄|저층부)\s*(\d+)\s*층/);
  if (podMatch) {
    nextMassing.podiumFloors = Math.max(1, Math.min(10, parseInt(podMatch[1], 10)));
    massingChanged = true;
    actionsApplied.push(`포디엄 ${nextMassing.podiumFloors}층`);
    switchDesignTab = 'massing';
  }
  const insetMatch = text.match(/(?:상층\s*후퇴|타워\s*후퇴|셋백|후퇴)\s*(\d+(?:\.\d+)?)\s*m?/i);
  if (insetMatch) {
    nextMassing.towerInset = Math.max(0, Math.min(10, parseFloat(insetMatch[1])));
    massingChanged = true;
    actionsApplied.push(`상층 후퇴 ${nextMassing.towerInset}m`);
    switchDesignTab = 'massing';
  } else if (/테라스|계단식|중정/.test(text)) {
    nextMassing.towerInset = Math.max(2.5, nextMassing.towerInset);
    nextMassing.designDevNotes = [
      nextMassing.designDevNotes,
      `[${new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}] ${text}`,
    ]
      .filter(Boolean)
      .join('\n');
    massingChanged = true;
    actionsApplied.push(`테라스/중정 상층 후퇴 ${nextMassing.towerInset}m 반영`);
    switchDesignTab = 'massing';
  }

  // 6. Single-line CAD Plan layout & corridor width
  if (/편복도/.test(text)) {
    nextLayout = 'single_loaded';
    patch.planLayoutType = nextLayout;
    actionsApplied.push('단선 평면 → 편복도형(Single-Loaded)');
    switchDesignTab = 'plan';
  } else if (/중복도/.test(text)) {
    nextLayout = 'double_loaded';
    patch.planLayoutType = nextLayout;
    actionsApplied.push('단선 평면 → 중복도형(Double-Loaded)');
    switchDesignTab = 'plan';
  } else if (/중앙\s*코어|코어형/.test(text)) {
    nextLayout = 'central_core';
    patch.planLayoutType = nextLayout;
    actionsApplied.push('단선 평면 → 중앙코어형(Central Core)');
    switchDesignTab = 'plan';
  }
  const corMatch = text.match(/복도(?:\s*폭)?\s*(\d+(?:\.\d+)?)\s*m?/i);
  if (corMatch) {
    nextCorridor = Math.max(1.5, Math.min(5.0, parseFloat(corMatch[1])));
    patch.corridorWidth = nextCorridor;
    actionsApplied.push(`복도 폭 ${nextCorridor}m`);
    switchDesignTab = 'plan';
  }

  // 7. Space program scaling or room add/edit
  const targetGrossMatch = text.match(/연면적\s*(?:을|를)?\s*([\d,]+)\s*(?:㎡|m2)?\s*(?:으로|로)?\s*(?:조정|맞춰|변경|스케일)/i);
  if (targetGrossMatch) {
    const tgt = parseFloat(targetGrossMatch[1].replace(/,/g, ''));
    const curNet = nextRooms.reduce((s, r) => s + r.qty * r.unitArea, 0);
    if (tgt > 50 && curNet > 0) {
      const ratio = tgt / (curNet * project.grossingFactor);
      nextRooms = nextRooms.map((r) => ({
        ...r,
        unitArea: Math.max(6, Math.round(r.unitArea * ratio)),
      }));
      roomsChanged = true;
      actionsApplied.push(`프로그램 연면적 ≈${Math.round(tgt).toLocaleString()}㎡ 자동 스케일`);
    }
  }

  if (/대지.*맞춰|계획지.*(?:자동|보정)|각론.*자동/.test(text)) {
    const res = synthesizeAdaptiveProgram(project.brief, currentModel, nextSite, project.grossingFactor);
    nextRooms = res.rooms;
    patch.programSourceNote = res.summaryNote;
    roomsChanged = true;
    actionsApplied.push(res.sourceMode === 'brief_priority' ? '요구서 우선 재적용' : '계획지 규모 자동 보정');
  }

  const addRoomMatch = text.match(/([가-힣a-zA-Z0-9·\s]{2,18})\s+(\d+(?:\.\d+)?)\s*(?:㎡|m2)\s*추가/i);
  if (addRoomMatch) {
    const rName = addRoomMatch[1].trim();
    const rArea = Math.round(parseFloat(addRoomMatch[2]));
    const zone: ZoneCode = /로비|카페|라운지/.test(rName)
      ? 'Z2'
      : /기계|창고|주차/.test(rName)
      ? 'Z5'
      : /사무|관리/.test(rName)
      ? 'Z4'
      : 'Z3';
    nextRooms = [
      ...nextRooms,
      {
        id: `chat_${Date.now().toString(36)}`,
        zone,
        zoneLabel: zone === 'Z2' ? '공용·진입' : zone === 'Z5' ? '서비스·설비' : zone === 'Z4' ? '관리' : '지원',
        name: rName,
        qty: 1,
        unitArea: rArea,
        calcMode: 'fixed',
        note: '[대화 추가]',
      },
    ];
    roomsChanged = true;
    actionsApplied.push(`실 추가: ${rName} (${rArea}㎡)`);
  }

  if (siteChanged) patch.site = nextSite;
  if (massingChanged) patch.massing = nextMassing;
  if (roomsChanged) patch.rooms = nextRooms;

  const workingProject: ProjectState = {
    ...project,
    ...patch,
    site: nextSite,
    massing: nextMassing,
    rooms: nextRooms,
    planLayoutType: nextLayout,
    corridorWidth: nextCorridor,
  };
  const metrics = computeCurrentMetrics(workingProject);

  // 8. Alternative Branching (대안 A/B/C 생성 또는 비교)
  const existingAlts = project.alternatives || [];
  let altSummary = '';
  if (/대안\s*(?:[A-Za-z0-9가-힣]+)?\s*(?:생성|만들|추가|저장|분기)/.test(text)) {
    const labelMatch = text.match(/대안\s*([A-Za-z0-9]+)/i);
    const nextLetter = String.fromCharCode(65 + (existingAlts.length % 26));
    const altName = labelMatch ? `대안 ${labelMatch[1].toUpperCase()}` : `대안 ${nextLetter}`;
    const newAlt: DesignAlternative = {
      id: `alt_${Date.now().toString(36)}`,
      name: altName,
      createdAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
      note: text.slice(0, 60),
      floorsAbove: nextSite.floorsAbove,
      massing: { ...nextMassing },
      layoutType: nextLayout,
      bcrPct: metrics.bcrPct,
      farPct: metrics.farPct,
      grossArea: metrics.grossArea,
    };
    patch.alternatives = [...existingAlts, newAlt];
    actionsApplied.push(`${altName} 스냅샷 저장`);
    switchDesignTab = 'board';
    altSummary = `✅ **${altName}** 저장 완료 — 지상 ${newAlt.floorsAbove}F · 건폐율 ${newAlt.bcrPct}% · 용적률 ${newAlt.farPct}% · 연면적 ${newAlt.grossArea.toLocaleString()}㎡ · 상층 후퇴 ${newAlt.massing.towerInset}m`;
  } else if (/대안\s*비교/.test(text)) {
    if (existingAlts.length === 0) {
      altSummary = '저장된 대안이 아직 없습니다. `"5층 테라스 대안 B 생성"`처럼 입력하면 현재 안을 대안으로 분기·비교할 수 있습니다.';
    } else {
      altSummary =
        '📊 **대안 비교 요약**\n' +
        existingAlts
          .map(
            (a) =>
              `- **${a.name}**: 지상 ${a.floorsAbove}F | 건폐율 ${a.bcrPct}% | 용적률 ${a.farPct}% | 연면적 ${a.grossArea.toLocaleString()}㎡ | 후퇴 ${a.massing.towerInset}m`
          )
          .join('\n');
      switchDesignTab = 'board';
    }
  }

  // 8.5 Local 3D Bridge / MCP commands (SketchUp / CAD / Revit — 100% offline loopback)
  let bridgeSummary = '';
  const wantsMoodboard =
    /무드보드|유사\s*(?:사진|이미지|미디어)|조형.*검색|도형.*검색|사진.*검색|웹.*(?:검색|레퍼런스)|축적.*(?:자료|이미지)|누적.*(?:자료|이미지)/.test(
      text
    );
  if (wantsMoodboard) {
    switchDesignTab = 'moodboard';
    actionsApplied.push('레퍼런스·무드보드 열기');
    bridgeSummary =
      '🖼️ **레퍼런스·무드보드** 탭을 열었습니다. 컨셉과 유사한 건축 사진·조형·도형·재료를 웹에서 바로 검색·다운로드하고, **[축적 자료에서 적합 이미지 선택]** 창에서 이전 프로젝트에 쌓인 이미지까지 적합도순으로 골라 디자인에 반영할 수 있습니다.';
  }
  const wantsSketchStudy = /스케치.*(?:벡터|변환|스터디)|사진.*벡터|벡터.*스터디/.test(text);
  if (wantsSketchStudy) {
    switchDesignTab = 'study';
    actionsApplied.push('스케치·벡터 스터디 열기');
    bridgeSummary =
      '✏️ **스케치·벡터 스터디** 탭을 열었습니다. 손스케치·사진·그림을 첨부하면 선과 매스 영역이 자동 벡터화되어 SketchUp·CAD·Revit으로 바로 보낼 수 있습니다.';
  }

  const hostSketchup = /스케치업|스캐치업|sketchup/i.test(text);
  const hostCad = /캐드|오토캐드|zwcad|bricscad|\bcad\b/i.test(text);
  const hostRevit = /레빗|revit/i.test(text);
  const hostAll = /모든\s*3d|전체\s*3d|3d\s*전송|3d\s*동기화|3d\s*빌드/i.test(text);
  const wantsBridgeStatus = /3d\s*(?:연동|연결|상태|브리지)|플러그인\s*(?:상태|설치)/i.test(text);
  const wantsBridgeClear = (hostSketchup || hostCad || hostRevit || hostAll) && /지워|삭제|정리|비워|clear/i.test(text);
  const wantsBridgeSend =
    (hostSketchup || hostCad || hostRevit || hostAll) &&
    !wantsBridgeClear &&
    /보내|전송|빌드|연동|동기화|반영|열어|생성|그려|만들|내보내|push|build|sync/i.test(text);

  if (wantsBridgeSend || wantsBridgeClear || wantsBridgeStatus) {
    const groups: SceneGroupId[] = [];
    if (/대지|지적|이격|사이트|site/i.test(text)) groups.push('site');
    if (/매스|볼륨|덩어리|mass/i.test(text)) groups.push('mass');
    if (/조닝|조능|영역|존|zoning/i.test(text)) groups.push('zoning');
    if (/스페이스|프로그램|실별|program/i.test(text)) groups.push('program');
    if (/평면|단선|plan/i.test(text)) groups.push('plan');
    if (/스케치(?!업)|스터디|벡터|study/i.test(text)) groups.push('study');
    const targetGroups: SceneGroupId[] =
      groups.length > 0 ? groups : ['site', 'mass', 'zoning', 'program', 'plan', 'study'];

    const targetHosts: (BridgeHost | 'all')[] = [];
    if (hostAll) targetHosts.push('all');
    else {
      if (hostSketchup) targetHosts.push('sketchup');
      if (hostCad) targetHosts.push('cad');
      if (hostRevit) targetHosts.push('revit');
    }

    const api = typeof window !== 'undefined' ? window.archplanAPI : undefined;
    if (wantsBridgeStatus && !wantsBridgeSend && !wantsBridgeClear) {
      switchDesignTab = 'bridge';
      if (api?.bridgeMcp) {
        try {
          const resp = (await api.bridgeMcp({
            jsonrpc: '2.0',
            id: Date.now(),
            method: 'tools/call',
            params: { name: 'list_hosts', arguments: {} },
          })) as { result?: { content?: { text?: string }[] } };
          const raw = resp?.result?.content?.[0]?.text;
          const hosts = raw ? (JSON.parse(raw) as Record<string, { connected: boolean; product?: string }>) : {};
          const lines = (['sketchup', 'cad', 'revit'] as BridgeHost[]).map((h) => {
            const st = hosts[h];
            const nm = h === 'sketchup' ? 'SketchUp' : h === 'cad' ? 'CAD (AutoCAD/ZWCAD/BricsCAD)' : 'Revit';
            return `- **${nm}**: ${st?.connected ? `연결됨 (${st.product || 'Live'})` : '대기 중 (플러그인 라이브 링크 ON 필요)'}`;
          });
          bridgeSummary = `🔌 **로컬 3D 브리지(MCP) 상태**\n${lines.join('\n')}`;
        } catch {
          bridgeSummary = '🔌 **3D 연동** 탭을 열었습니다. 연결 상태와 플러그인 설치를 확인하세요.';
        }
      } else {
        bridgeSummary = '🔌 **3D 연동** 탭을 열었습니다. Windows EXE에서 실행하면 로컬 MCP 브리지(127.0.0.1:47800)가 자동 활성화됩니다.';
      }
      actionsApplied.push('3D 브리지 상태 조회');
    } else if (targetHosts.length > 0) {
      const toolName = wantsBridgeClear ? 'clear_in_host' : 'build_in_host';
      const hostLabel = targetHosts
        .map((h) => (h === 'all' ? 'SketchUp·CAD·Revit 전체' : h === 'sketchup' ? 'SketchUp' : h === 'cad' ? 'CAD' : 'Revit'))
        .join(', ');
      const grpLabelMap: Record<SceneGroupId, string> = {
        site: '대지분석',
        mass: '매스',
        zoning: '조닝',
        program: '스페이스프로그램',
        plan: '단선평면',
        study: '스케치스터디',
      };
      const grpLabels = targetGroups.map((g) => grpLabelMap[g]).join('·');

      if (api?.bridgePublish && api?.bridgeMcp) {
        const scene = buildBridgeScene(workingProject, currentModel);
        await api.bridgePublish(scene);
        for (const h of targetHosts) {
          await api.bridgeMcp({
            jsonrpc: '2.0',
            id: Date.now(),
            method: 'tools/call',
            params: { name: toolName, arguments: { host: h, groups: targetGroups } },
          });
        }
        actionsApplied.push(`${hostLabel} ${wantsBridgeClear ? '정리' : 'MCP 전송'} (${grpLabels})`);
        bridgeSummary = wantsBridgeClear
          ? `🧹 **${hostLabel}**의 ArchPlan 요소 정리 명령을 로컬 MCP 브리지로 전송했습니다.`
          : `🚀 **${hostLabel}**에 **${grpLabels}** 3D 씬을 로컬 MCP 브리지로 전송했습니다.\n• 라이브 링크가 켜져 있으면 2초 내 자동 반영됩니다. (CAD는 \`APSYNC\`로 즉시 반영)`;
      } else {
        actionsApplied.push(`${hostLabel} 전송 대기 (3D 연동 탭)`);
        bridgeSummary = `🔌 **3D 연동** 탭으로 이동했습니다. Windows EXE에서 실행하면 **${hostLabel}**에 **${grpLabels}**가 로컬 MCP로 바로 전송되며, 지금도 통합 DXF·OBJ·scene.json을 내려받을 수 있습니다.`;
        switchDesignTab = 'bridge';
      }
    }
  }

  // 9. Local RAG lookup against uploaded ordinances / briefs / registry
  const ragDocs: RagDocument[] = [...(project.ragDocs || [])];
  if (project.brief?.rawText && !ragDocs.some((d) => d.kind === 'brief')) {
    ragDocs.push({
      id: 'active_brief',
      name: project.brief.sourceName || '요구서·지침서',
      kind: 'brief',
      text: project.brief.rawText,
      addedAt: '',
    });
  }
  const ragHits = searchRagDocs(text, ragDocs, 3);
  for (const h of ragHits) citations.push(h.citation);

  // 10. Built-in offline sketch precedent analysis & design advice (works WITHOUT Ollama) + mock jury critique
  const wantsPrecedentAdvice =
    /사례\s*분석|사례분서|유사\s*사례|건축\s*사례|레퍼런스\s*(?:분석|추천)|설계\s*제언|배치\s*제언|스케치.*(?:분석|제언|개선|추천|어때|검토|사례)/.test(
      text
    );
  const wantsCritique = /모의\s*심사|심사|크리틱|평가|검토|진단/.test(text) && !wantsPrecedentAdvice;
  const replyParts: string[] = [];

  if (actionsApplied.length > 0) {
    replyParts.push(
      `실시간 모델에 **${actionsApplied.join(', ')}** 을(를) 반영했습니다.\n현재 제원: 지상 **${nextSite.floorsAbove}층** · 건폐율 **${metrics.bcrPct}%** (한도 ${nextSite.bcrLimit}%) · 용적률 **${metrics.farPct}%** (한도 ${nextSite.farLimit}%) · 연면적 **${metrics.grossArea.toLocaleString()}㎡** · 법정 주차 약 **${metrics.reqParking}대**.`
    );
  }
  if (bridgeSummary) replyParts.push(bridgeSummary);
  if (altSummary) replyParts.push(altSummary);
  if (wantsPrecedentAdvice) {
    const studySources = workingProject.designStudy?.sources || [];
    const activeStudy =
      studySources.find((s) => s.id === workingProject.designStudy?.activeSourceId) || studySources[0] || null;
    const advice = runBuiltinSketchAdvisor(activeStudy, workingProject, currentModel, nextMassing);
    replyParts.push(formatAdviceForChat(advice));
    if (!switchDesignTab) switchDesignTab = 'study';
  }
  if (wantsCritique) replyParts.push(buildMockJuryCritique(workingProject, currentModel));

  if (ragHits.length > 0 && (/조례|법규|지침|검색|확인|규정|주차|일조|인증|기준|얼마|몇/.test(text) || replyParts.length === 0)) {
    replyParts.push(
      '📚 **로컬 문서 근거 검색 결과 (NotebookLM 방식 인용)**\n' +
        ragHits.map((h) => `- **[${h.citation}]**: ${h.snippet}`).join('\n')
    );
  }

  // 11. Optional local Ollama response (100% local, zero external cloud APIs)
  if (useLocalOllama && (replyParts.length === 0 || wantsCritique || /어떻게|제안|아이디어|컨셉|입면|조닝|개선/.test(text))) {
    const llmCfg = project.llmConfig || DEFAULT_LLM_CONFIG;
    const ragCtx = buildRagPromptContext(ragHits);
    const sysPrompt =
      '당신은 한국 건축사(계획설계·설계공모 전문)입니다. 오직 제공된 프로젝트 제원과 인용 문서를 근거로 5줄 이내의 명쾌한 한국어 설계 피드백을 제시하세요. 확인되지 않은 법령 수치는 지어내지 마세요.';
    const usrPrompt = [
      `프로젝트: ${project.projectName} (${currentModel.code} ${currentModel.title})`,
      `대지: ${siteSummary(workingProject, metrics)}`,
      ragCtx ? `인용 문서:\n${ragCtx}` : '',
      `사용자 요청: ${text}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const llmRes = await Promise.race([
        runLocalLlm(llmCfg, sysPrompt, usrPrompt),
        new Promise<{ ok: false; text: string }>((resolve) =>
          setTimeout(() => resolve({ ok: false, text: '' }), 4500)
        ),
      ]);
      if (llmRes.ok && llmRes.text.trim()) {
        replyParts.push(`🤖 **로컬 Ollama (${llmCfg.model}) 제안**\n${llmRes.text.trim()}`);
      }
    } catch {
      // Offline / Ollama not running -> deterministic response already covers it
    }
  }

  if (replyParts.length === 0) {
    replyParts.push(
      `현재 **${project.projectName}** (${currentModel.code} ${currentModel.title}) 기준 안내입니다.\n` +
        `• 대지 ${Math.round(nextSite.siteArea).toLocaleString()}㎡ · 지상 ${nextSite.floorsAbove}F · 건폐율 ${metrics.bcrPct}% · 용적률 ${metrics.farPct}% · 연면적 ${metrics.grossArea.toLocaleString()}㎡\n` +
        `• 다음과 같이 자연어로 바로 지시해 보세요:\n` +
        `  - \`5층 중정 테라스 대안 B 생성\`\n` +
        `  - \`편복도형으로 변경하고 복도폭 2.8m\`\n` +
        `  - \`전면 이격 3m, 층고 4.2m로 조정\`\n` +
        `  - \`설계공모 모의 심사 해줘\`\n` +
        `  - \`조례에서 주차·일조 기준 검색해줘\``
    );
  }

  return {
    reply: replyParts.join('\n\n'),
    patch,
    actionsApplied,
    citations,
    switchDesignTab,
  };
}

function siteSummary(
  project: ProjectState,
  m: { grossArea: number; bcrPct: number; farPct: number; reqParking: number }
) {
  return `위치 ${project.location || '미지정'}, 대지 ${Math.round(project.site.siteArea)}㎡, 지상 ${project.site.floorsAbove}층, 건폐율 ${m.bcrPct}%/${project.site.bcrLimit}%, 용적률 ${m.farPct}%/${project.site.farLimit}%, 연면적 ${m.grossArea}㎡, 주차 ${m.reqParking}대`;
}
