import React, { useMemo, useState } from 'react';
import {
  LayoutGrid,
  Network,
  Box,
  Grid,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Plus,
  Check,
  Trash2,
  MessageSquare,
  Lightbulb,
  ArrowRight,
  PenTool,
  Plug,
  Images,
} from 'lucide-react';
import {
  AppMode,
  BridgeHost,
  BridgeStatus,
  DesignAlternative,
  LocalLLMConfig,
  MassingSettings,
  ProgramModel,
  ProgramsData,
  ProjectState,
  SceneGroupId,
  StudySourceKind,
  TaxonomyData,
  ZoneCode,
} from '../types';
import { applySetbackToParcel, computePolygonArea, createRectParcel } from '../utils/cadastralVector';
import { getRelevantEnvFactors } from '../utils/briefEngine';
import { ZoningModule } from './ZoningModule';
import { MassingModule } from './MassingModule';
import { DesignStudyModule } from './DesignStudyModule';
import { BridgeLinkPanel } from './BridgeLinkPanel';
import { ConceptMediaModule } from './ConceptMediaModule';
import { ArchivePickerModal } from '../components/ArchivePickerModal';

export type DesignSubTab = 'board' | 'moodboard' | 'study' | 'zoning' | 'massing' | 'plan' | 'bridge';

interface Props {
  mode: AppMode;
  activeSubTab: DesignSubTab;
  onChangeSubTab: (t: DesignSubTab) => void;
  project: ProjectState;
  programsData: ProgramsData;
  taxonomyData: TaxonomyData;
  currentModel: ProgramModel;
  currentMassing: MassingSettings;
  currentLlm: LocalLLMConfig;
  bridgeStatus: BridgeStatus | null;
  onRefreshBridge: () => Promise<void>;
  onPushToHost: (host: BridgeHost | 'all', groups: SceneGroupId[]) => Promise<void>;
  onClearHost: (host: BridgeHost | 'all', groups: SceneGroupId[]) => Promise<void>;
  onSelectModel: (code: string) => void;
  onUpdateProject: (updater: (prev: ProjectState) => ProjectState) => void;
  onOpenChat: () => void;
  onNextStep: () => void;
}

const ZONE_BAR_COLORS: Record<ZoneCode, { label: string; cls: string }> = {
  Z1: { label: 'Z1 핵심', cls: 'bg-blue-600' },
  Z2: { label: 'Z2 공용', cls: 'bg-amber-500' },
  Z3: { label: 'Z3 지원', cls: 'bg-emerald-500' },
  Z4: { label: 'Z4 관리', cls: 'bg-violet-500' },
  Z5: { label: 'Z5 설비', cls: 'bg-slate-500' },
};

export const InteractiveDesignBoard: React.FC<Props> = ({
  mode,
  activeSubTab,
  onChangeSubTab,
  project,
  programsData,
  taxonomyData,
  currentModel,
  currentMassing,
  currentLlm,
  bridgeStatus,
  onRefreshBridge,
  onPushToHost,
  onClearHost,
  onSelectModel,
  onUpdateProject,
  onOpenChat,
  onNextStep,
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [archiveOpen, setArchiveOpen] = useState<boolean>(false);
  const [pendingVectorImage, setPendingVectorImage] = useState<{
    dataUrl: string;
    title: string;
    kind: StudySourceKind;
  } | null>(null);

  const handleSendRefToVector = (dataUrl: string, title: string, category: string) => {
    const kind: StudySourceKind = category === 'geometry' ? 'drawing' : 'photo';
    setPendingVectorImage({ dataUrl, title, kind });
    onChangeSubTab('study');
  };

  const metrics = useMemo(() => {
    const parcel =
      project.cadastral?.parcelMeters && project.cadastral.parcelMeters.length >= 3
        ? project.cadastral.parcelMeters
        : createRectParcel(project.site.siteArea);
    const inset = applySetbackToParcel(
      parcel,
      currentMassing.frontSetback,
      currentMassing.sideSetback,
      currentMassing.rearSetback
    );
    const footArea = Math.min(
      computePolygonArea(inset),
      project.site.siteArea * (project.site.bcrLimit / 100)
    );
    const netArea = project.rooms.reduce((s, r) => s + r.qty * r.unitArea, 0);
    const grossArea = Math.round(netArea * project.grossingFactor);
    const bcrPct = Math.round((footArea / Math.max(1, project.site.siteArea)) * 1000) / 10;
    const farPct = Math.round((grossArea / Math.max(1, project.site.siteArea)) * 1000) / 10;
    const reqParking = Math.ceil(grossArea / Math.max(1, project.site.parkingPerSqm));
    const maxHeight = Math.round(project.site.floorsAbove * currentMassing.floorHeight * 10) / 10;

    const zoneTotals: Record<ZoneCode, number> = { Z1: 0, Z2: 0, Z3: 0, Z4: 0, Z5: 0 };
    for (const r of project.rooms) {
      zoneTotals[r.zone] = (zoneTotals[r.zone] || 0) + r.qty * r.unitArea;
    }

    return { parcel, inset, footArea, netArea, grossArea, bcrPct, farPct, reqParking, maxHeight, zoneTotals };
  }, [project, currentMassing]);

  const envVisible = useMemo(
    () =>
      getRelevantEnvFactors(
        currentModel.majorCode,
        project.brief?.rawText || '',
        project.extraEnvIds || []
      ).visible,
    [currentModel.majorCode, project.brief?.rawText, project.extraEnvIds]
  );

  const handleSaveAlternative = () => {
    const alts = project.alternatives || [];
    const letter = String.fromCharCode(65 + (alts.length % 26));
    const nextAlt: DesignAlternative = {
      id: `alt_${Date.now().toString(36)}`,
      name: `대안 ${letter}`,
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
      bcrPct: metrics.bcrPct,
      farPct: metrics.farPct,
      grossArea: metrics.grossArea,
    };
    onUpdateProject((p) => ({ ...p, alternatives: [...(p.alternatives || []), nextAlt] }));
  };

  const handleApplyAlternative = (alt: DesignAlternative) => {
    onUpdateProject((p) => ({
      ...p,
      site: { ...p.site, floorsAbove: alt.floorsAbove },
      massing: { ...alt.massing },
      planLayoutType: alt.layoutType,
    }));
  };

  // Compute SVG bounding box for mini parcel preview
  const parcelSvg = useMemo(() => {
    const pts = metrics.parcel;
    const minX = Math.min(...pts.map((p) => p.x)) - 2;
    const maxX = Math.max(...pts.map((p) => p.x)) + 2;
    const minY = Math.min(...pts.map((p) => p.y)) - 2;
    const maxY = Math.max(...pts.map((p) => p.y)) + 2;
    const toStr = (arr: { x: number; y: number }[]) =>
      arr.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    return {
      viewBox: `${minX} ${minY} ${maxX - minX} ${maxY - minY}`,
      parcelStr: toStr(pts),
      insetStr: toStr(metrics.inset),
    };
  }, [metrics]);

  const pinnedMood = project.conceptMoodboard || [];

  return (
    <div className="space-y-5">
      {/* Editorial title */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Step 03 · Design Board</div>
          <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.03em] text-slate-900 mt-1.5">
            디자인 보드
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setArchiveOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white text-slate-700 border border-black/[0.1] text-[12.5px] font-medium hover:border-slate-900"
          >
            <Images className="w-3.5 h-3.5" strokeWidth={1.8} /> 축적 자료 선택
          </button>
          <button
            onClick={onOpenChat}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white text-slate-700 border border-black/[0.1] text-[12.5px] font-medium hover:border-slate-400"
          >
            <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.8} /> AI 대화로 수정
          </button>
          <button
            onClick={onNextStep}
            className="inline-flex items-center gap-2 pl-4 pr-3.5 py-2 rounded-full bg-slate-900 text-[#f6f4f0] text-[12.5px] font-medium hover:bg-slate-800 shadow-sm lift"
          >
            출력·자료실로 <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Underline sub-workspace tabs */}
      <div className="flex flex-wrap items-center gap-5 border-b border-black/[0.08] text-[13px] overflow-x-auto">
        {(
          [
            ['board', LayoutGrid, '통합 보드'],
            ['moodboard', Images, '레퍼런스·무드보드'],
            ['study', PenTool, '스케치·벡터'],
            ['zoning', Network, '조닝'],
            ['massing', Box, '3D 법규 매스'],
            ['plan', Grid, '단선 평면'],
            ['bridge', Plug, '3D 연동'],
          ] as [DesignSubTab, React.ComponentType<{ className?: string; strokeWidth?: number }>, string][]
        ).map(([id, Icon, label]) => {
          const anyOnline =
            id === 'bridge' &&
            (['sketchup', 'cad', 'revit'] as BridgeHost[]).some((h) => bridgeStatus?.hosts?.[h]?.connected);
          return (
            <button
              key={id}
              onClick={() => onChangeSubTab(id)}
              className={`relative inline-flex items-center gap-1.5 pb-2.5 -mb-px border-b-[1.5px] whitespace-nowrap transition ${
                activeSubTab === id
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 font-medium'
              }`}
            >
              <Icon className="w-3.5 h-3.5" strokeWidth={1.8} /> {label}
              {id === 'moodboard' && pinnedMood.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-black/[0.06] text-[10px] font-mono text-slate-700">
                  {pinnedMood.length}
                </span>
              )}
              {id === 'bridge' && (
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    anyOnline ? 'bg-emerald-500' : bridgeStatus?.ok ? 'bg-amber-400' : 'bg-slate-300'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* SUBTAB 1: MIRO-STYLE VISUAL DESIGN BOARD */}
      {activeSubTab === 'board' && (
        <div className="space-y-4">
          {pinnedMood.length > 0 && (
            <div className="surface px-4 py-3 flex items-center gap-3 overflow-x-auto">
              <div className="shrink-0 text-xs space-y-0.5 pr-2 border-r border-black/[0.07]">
                <div className="font-semibold text-slate-900">참고 무드보드 ({pinnedMood.length})</div>
                <button
                  onClick={() => onChangeSubTab('moodboard')}
                  className="text-[11px] text-blue-700 hover:underline"
                >
                  검색·관리 열기
                </button>
              </div>
              {pinnedMood.slice(0, 8).map((m) => (
                <button
                  key={m.id}
                  onClick={() => handleSendRefToVector(m.imageDataUrl, m.title, m.category)}
                  title={`${m.title} — 클릭해 조형·도형 벡터화`}
                  className="shrink-0 flex items-center gap-2 pr-2.5 rounded-xl bg-[#f6f4f0] border border-black/[0.07] hover:border-slate-900 overflow-hidden transition"
                >
                  <img src={m.imageDataUrl} alt={m.title} className="w-12 h-10 object-cover" />
                  <div className="text-left max-w-[120px]">
                    <div className="text-[11px] font-semibold text-slate-800 truncate">{m.title}</div>
                    {m.analysis?.palette && (
                      <div className="flex gap-0.5 mt-1">
                        {m.analysis.palette.slice(0, 4).map((sw, i) => (
                          <span
                            key={i}
                            className="w-3 h-1.5 rounded-xs"
                            style={{ backgroundColor: sw.hex }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
          <div className="paper-canvas rounded-2xl border border-black/[0.07] overflow-hidden shadow-xs">
            {/* Canvas Toolbar */}
            <div className="bg-[#fdfcfa]/80 backdrop-blur-sm border-b border-black/[0.06] px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-semibold text-[13px] text-slate-800 truncate">
                  {project.projectName}
                </span>
                <span className="text-[11.5px] text-slate-400 hidden sm:inline">
                  대화로 층수·이격·평면·대안을 지시하면 6개 프레임이 함께 바뀝니다
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.1) * 100) / 100))}
                  className="p-1.5 rounded-full border border-black/[0.08] bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900"
                  title="축소"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[11px] w-11 text-center font-semibold text-slate-700">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  onClick={() => setZoom((z) => Math.min(1.25, Math.round((z + 0.1) * 100) / 100))}
                  className="p-1.5 rounded-full border border-black/[0.08] bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900"
                  title="확대"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setZoom(1)}
                  className="p-1.5 rounded-full border border-black/[0.08] bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900"
                  title="100% 초기화"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={handleSaveAlternative}
                  className="ml-1 inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-slate-900 text-[#f6f4f0] font-medium hover:bg-slate-800"
                >
                  <Plus className="w-3.5 h-3.5" /> 현재 안 대안 저장
                </button>
              </div>
            </div>

            {/* 6 Linked Miro Frames */}
            <div className="p-5 overflow-auto">
              <div
                style={{ transform: `scale(${zoom})`, transformOrigin: 'top left', width: `${100 / zoom}%` }}
                className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 transition-transform"
              >
                {/* Frame 1: 대지 · 맞춤 주변환경 */}
                <div className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-5 shadow-xs space-y-2.5 lift">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-mono font-medium tracking-[0.08em] uppercase text-slate-500">
                      FRAME 01 · 대지 & 맞춤 환경
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-slate-600">
                      {Math.round(project.site.siteArea).toLocaleString()}㎡
                    </span>
                  </div>
                  <div className="flex gap-3 items-center">
                    <svg
                      viewBox={parcelSvg.viewBox}
                      className="w-24 h-24 rounded-xl bg-[#f3f1ed] border border-black/[0.06] shrink-0 p-1.5"
                    >
                      <polygon
                        points={parcelSvg.parcelStr}
                        fill="rgba(30,28,26,0.04)"
                        stroke="#46423e"
                        strokeWidth="0.6"
                      />
                      <polygon
                        points={parcelSvg.insetStr}
                        fill="rgba(50,94,107,0.22)"
                        stroke="#325e6b"
                        strokeWidth="0.5"
                        strokeDasharray="1.2,0.8"
                      />
                    </svg>
                    <div className="text-xs space-y-1 min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        {project.location || '지번 미입력 (직사각 대지 기준)'}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        건폐율 <strong className="font-mono">{metrics.bcrPct}%</strong>/{project.site.bcrLimit}% · 용적률{' '}
                        <strong className="font-mono">{metrics.farPct}%</strong>/{project.site.farLimit}%
                      </div>
                      <div className="text-[11px] text-slate-500">
                        법정 주차 약 <strong className="font-mono">{metrics.reqParking}대</strong>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-1 pt-1 border-t border-black/[0.06]">
                    {envVisible.slice(0, 3).map((ev) => (
                      <div key={ev.id} className="text-[11px] text-slate-700 truncate">
                        <span className="font-semibold text-emerald-700">• {ev.label.split('·')[0]}:</span>{' '}
                        {project.envInputs?.[ev.id] || <span className="text-slate-400">미입력</span>}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Frame 2: 요구서 · 지침 · 인증 */}
                <div className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-5 shadow-xs space-y-2.5 lift">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-mono font-medium tracking-[0.08em] uppercase text-slate-500">
                      FRAME 02 · 요구서 & 법규·인증
                    </span>
                    <span className="text-[11px] font-semibold text-blue-700">{currentModel.code}</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900">
                    {project.brief?.sourceName || `${currentModel.code} ${currentModel.title} (각론 기본)`}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(project.brief?.certifications || ['건축법·주차장법 기준']).slice(0, 4).map((c) => (
                      <span
                        key={c}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 "
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                  <div className="space-y-1 text-[11px] text-slate-600 pt-1 border-t border-black/[0.06]">
                    {(project.brief?.keyGuidelines || ['요구서/지침서 미첨부 — 1단계에서 샘플 또는 PDF 추가 가능'])
                      .slice(0, 2)
                      .map((g, i) => (
                        <div key={i} className="line-clamp-2">
                          ▪ {g}
                        </div>
                      ))}
                  </div>
                </div>

                {/* Frame 3: 스페이스 프로그램 비율 */}
                <div className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-5 shadow-xs space-y-2.5 lift">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-mono font-medium tracking-[0.08em] uppercase text-slate-500">
                      FRAME 03 · 스페이스 프로그램
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-slate-800">
                      연면적 {metrics.grossArea.toLocaleString()}㎡
                    </span>
                  </div>
                  <div className="w-full h-3.5 rounded-full overflow-hidden flex bg-slate-100">
                    {(['Z1', 'Z2', 'Z3', 'Z4', 'Z5'] as ZoneCode[]).map((z) => {
                      const pct = metrics.netArea > 0 ? (metrics.zoneTotals[z] / metrics.netArea) * 100 : 0;
                      if (pct <= 0) return null;
                      return (
                        <div
                          key={z}
                          style={{ width: `${pct}%` }}
                          className={ZONE_BAR_COLORS[z].cls}
                          title={`${ZONE_BAR_COLORS[z].label}: ${Math.round(metrics.zoneTotals[z])}㎡ (${pct.toFixed(0)}%)`}
                        />
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    {project.rooms.slice(0, 6).map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between bg-black/[0.03] px-2 py-1 rounded-lg"
                      >
                        <span className="truncate font-semibold text-slate-700">{r.name}</span>
                        <span className="font-mono text-slate-500 ml-1 shrink-0">
                          {Math.round(r.qty * r.unitArea)}㎡
                        </span>
                      </div>
                    ))}
                  </div>
                  {project.rooms.length > 6 && (
                    <div className="text-[10px] text-slate-400 text-right">
                      외 {project.rooms.length - 6}개 실 · 공용률 {Math.round((project.grossingFactor - 1) * 100)}%
                    </div>
                  )}
                </div>

                {/* Frame 4: 조닝 & 동선 전략 */}
                <div className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-5 shadow-xs space-y-2.5 lift flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-mono font-medium tracking-[0.08em] uppercase text-slate-500">
                        FRAME 04 · 조닝 & 동선 전략
                      </span>
                      <button
                        onClick={() => onChangeSubTab('zoning')}
                        className="text-[11px] font-semibold text-teal-700 hover:underline"
                      >
                        드래그 보드 열기 →
                      </button>
                    </div>
                    <div className="space-y-1.5 text-[11px] text-slate-700">
                      <div className="bg-emerald-50 p-2 rounded-lg">
                        <strong className="text-teal-900">수평:</strong> {project.zoning.horizontal}
                      </div>
                      <div className="bg-black/[0.03] p-2 rounded-lg">
                        <strong className="text-slate-900">수직:</strong> {project.zoning.vertical}
                      </div>
                      <div className="bg-black/[0.03] p-2 rounded-lg line-clamp-2">
                        <strong className="text-slate-900">동선:</strong> {project.zoning.circulation}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Frame 5: 3D 매스 & 단선 CAD 평면 */}
                <div className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-5 shadow-xs space-y-2.5 lift flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-mono font-medium tracking-[0.08em] uppercase text-slate-500">
                        FRAME 05 · 3D 매스 & 단선 평면
                      </span>
                      <span className="text-[11px] font-mono font-semibold text-indigo-700">
                        {project.site.floorsAbove}F / H {metrics.maxHeight}m
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="bg-black/[0.03] rounded-lg p-2">
                        <div className="text-slate-400 text-[10px]">이격 (전/측/북)</div>
                        <div className="font-mono font-semibold text-slate-800">
                          {currentMassing.frontSetback} / {currentMassing.sideSetback} / {currentMassing.rearSetback}m
                        </div>
                      </div>
                      <div className="bg-black/[0.03] rounded-lg p-2">
                        <div className="text-slate-400 text-[10px]">포디엄 / 후퇴</div>
                        <div className="font-mono font-semibold text-slate-800">
                          {currentMassing.podiumFloors}F / {currentMassing.towerInset}m
                        </div>
                      </div>
                      <div className="bg-black/[0.03] rounded-lg p-2">
                        <div className="text-slate-400 text-[10px]">정북 일조권 사선</div>
                        <div className="font-semibold text-orange-700">
                          {currentMassing.applySolarSetback ? '적용 중' : '해제'}
                        </div>
                      </div>
                      <div className="bg-black/[0.03] rounded-lg p-2">
                        <div className="text-slate-400 text-[10px]">단선 평면 / 복도</div>
                        <div className="font-semibold text-slate-800">
                          {project.planLayoutType === 'single_loaded'
                            ? '편복도'
                            : project.planLayoutType === 'central_core'
                            ? '중앙코어'
                            : '중복도'}{' '}
                          ({(project.corridorWidth || 2.4).toFixed(1)}m)
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => onChangeSubTab('massing')}
                      className="flex-1 py-1.5 rounded-full border border-black/[0.1] bg-white text-slate-700 font-medium text-[11px] hover:border-slate-400"
                    >
                      3D 매스 열기
                    </button>
                    <button
                      onClick={() => onChangeSubTab('plan')}
                      className="flex-1 py-1.5 rounded-full bg-slate-900 text-[#f6f4f0] font-medium text-[11px] hover:bg-slate-800"
                    >
                      CAD 단선평면
                    </button>
                  </div>
                </div>

                {/* Frame 6: 컨셉 & 스케치 포스트잇 */}
                <div className="bg-[#fbf6ef] rounded-2xl border border-black/[0.07] p-5 shadow-xs space-y-2.5 lift">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-mono font-medium tracking-[0.08em] uppercase text-slate-500 inline-flex items-center gap-1">
                      <Lightbulb className="w-3 h-3" /> FRAME 06 · 컨셉 & 스케치
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 bg-white/80 rounded-xl p-2.5 border border-black/[0.06]">
                    “{project.concept.conceptStatement || '핵심 컨셉 문장을 입력하세요'}”
                  </div>
                  {currentMassing.sketchImageDataUrl ? (
                    <img
                      src={currentMassing.sketchImageDataUrl}
                      alt="컨셉 스케치"
                      className="w-full h-28 object-cover rounded-xl border border-black/[0.08] bg-white"
                    />
                  ) : (
                    <div className="h-24 rounded-xl border border-dashed border-black/[0.15] bg-white/60 flex items-center justify-center text-[11px] text-slate-500 text-center px-3">
                      1단계에서 손스케치 또는 내장 컨셉 보드를 선택하면 여기에 핀 고정됩니다.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Alternative Branch Comparison Track (대안 A / B / C) */}
          <div className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900">
                  대안 A / B / C 비교 트랙 ({(project.alternatives || []).length}개 저장됨)
                </h3>
                <p className="text-xs text-slate-500">
                  우측 AI 채팅에서 “5층 테라스 대안 B 생성”을 입력하거나 위 버튼으로 현재 안을 스냅샷 저장해 비교하세요.
                </p>
              </div>
              <button
                onClick={handleSaveAlternative}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full border border-black/[0.1] bg-white text-slate-700 text-xs font-medium hover:border-slate-400"
              >
                <Plus className="w-3.5 h-3.5" /> 대안 스냅샷 추가
              </button>
            </div>

            {(project.alternatives || []).length === 0 ? (
              <div className="text-xs text-slate-400 bg-black/[0.02] rounded-xl p-5 text-center border border-dashed border-black/[0.12]">
                아직 저장된 비교 대안이 없습니다. 층수·이격·평면 유형을 바꿔가며 대안 A/B/C를 저장하고 한눈에 비교해 보세요.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(project.alternatives || []).map((alt) => (
                  <div
                    key={alt.id}
                    className="rounded-xl border border-black/[0.08] bg-white p-4 space-y-2 hover:border-slate-400 transition lift"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold text-slate-900">{alt.name}</span>
                      <span className="text-[10px] text-slate-400">{alt.createdAt}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">{alt.note}</div>
                    <div className="grid grid-cols-3 gap-1 text-center text-[11px] bg-white rounded-lg p-1.5 border border-black/[0.05] font-mono">
                      <div>
                        <div className="text-[9px] text-slate-400">층수</div>
                        <div className="font-semibold">{alt.floorsAbove}F</div>
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400">건폐/용적</div>
                        <div className="font-semibold">
                          {alt.bcrPct}/{alt.farPct}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400">연면적</div>
                        <div className="font-semibold">{alt.grossArea.toLocaleString()}</div>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => handleApplyAlternative(alt)}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-slate-900 text-[#f6f4f0] text-[11px] font-medium hover:bg-slate-800"
                      >
                        <Check className="w-3 h-3" /> 이 대안 적용
                      </button>
                      <button
                        onClick={() =>
                          onUpdateProject((p) => ({
                            ...p,
                            alternatives: (p.alternatives || []).filter((x) => x.id !== alt.id),
                          }))
                        }
                        className="px-2 py-1 rounded-lg border border-black/[0.08] bg-white text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: DRAG ZONING BOARD */}
      {activeSubTab === 'zoning' && (
        <ZoningModule
          mode={mode}
          programsData={programsData}
          taxonomyData={taxonomyData}
          selectedModelCode={project.selectedModelCode}
          onSelectModel={onSelectModel}
          zoning={project.zoning}
          onChangeZoning={(zoning) => onUpdateProject((p) => ({ ...p, zoning }))}
          onResetZoning={() => onUpdateProject((p) => ({ ...p, zoning: { ...currentModel.zoning } }))}
        />
      )}

      {/* SUBTAB 3: 3D MASSING */}
      {activeSubTab === 'massing' && (
        <MassingModule
          projectName={project.projectName}
          currentModel={currentModel}
          site={project.site}
          cadastral={project.cadastral}
          massing={currentMassing}
          rooms={project.rooms}
          concept={project.concept}
          llmConfig={currentLlm}
          onChangeMassing={(massing) => onUpdateProject((p) => ({ ...p, massing }))}
          forcedViewTab="3d"
        />
      )}

      {/* SUBTAB 2: CONCEPT WEB MEDIA SEARCH & MOODBOARD */}
      {activeSubTab === 'moodboard' && (
        <ConceptMediaModule
          project={project}
          currentModel={currentModel}
          onUpdateProject={onUpdateProject}
          onSendToVectorStudy={handleSendRefToVector}
          onOpenArchivePicker={() => setArchiveOpen(true)}
        />
      )}

      {/* SUBTAB 3: DESIGN STUDY (SKETCH / PHOTO / DRAWING -> VECTOR -> 3D MODEL STUDIO) */}
      {activeSubTab === 'study' && (
        <DesignStudyModule
          project={project}
          currentModel={currentModel}
          currentMassing={currentMassing}
          currentLlm={currentLlm}
          bridgeStatus={bridgeStatus}
          onUpdateProject={onUpdateProject}
          onPushToHost={(host, groups) => onPushToHost(host, groups)}
          onOpenBridgeTab={() => onChangeSubTab('bridge')}
          pendingImage={pendingVectorImage}
          onClearPendingImage={() => setPendingVectorImage(null)}
        />
      )}

      {/* SUBTAB 5: SINGLE-LINE CAD PLAN */}
      {activeSubTab === 'plan' && (
        <MassingModule
          projectName={project.projectName}
          currentModel={currentModel}
          site={project.site}
          cadastral={project.cadastral}
          massing={currentMassing}
          rooms={project.rooms}
          concept={project.concept}
          llmConfig={currentLlm}
          onChangeMassing={(massing) => onUpdateProject((p) => ({ ...p, massing }))}
          forcedViewTab="plan"
          planLayoutType={project.planLayoutType || 'double_loaded'}
          onChangePlanLayoutType={(planLayoutType) => onUpdateProject((p) => ({ ...p, planLayoutType }))}
          corridorWidth={project.corridorWidth || 2.4}
          onChangeCorridorWidth={(corridorWidth) => onUpdateProject((p) => ({ ...p, corridorWidth }))}
        />
      )}

      {/* SUBTAB 6: 3D BRIDGE (SKETCHUP / CAD / REVIT + PLUGIN INSTALLER) */}
      {activeSubTab === 'bridge' && (
        <BridgeLinkPanel
          project={project}
          currentModel={currentModel}
          bridgeStatus={bridgeStatus}
          onRefreshBridge={onRefreshBridge}
          onPushToHost={onPushToHost}
          onClearHost={onClearHost}
          onUpdateProject={onUpdateProject}
          onJumpToStudy={() => onChangeSubTab('study')}
        />
      )}

      {/* CROSS-PROJECT ARCHIVE PICKER MODAL */}
      <ArchivePickerModal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        project={project}
        currentModel={currentModel}
        onUpdateProject={onUpdateProject}
        onSendToVectorStudy={handleSendRefToVector}
      />
    </div>
  );
};
