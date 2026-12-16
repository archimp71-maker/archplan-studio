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
} from 'lucide-react';
import {
  AppMode,
  DesignAlternative,
  LocalLLMConfig,
  MassingSettings,
  ProgramModel,
  ProgramsData,
  ProjectState,
  TaxonomyData,
  ZoneCode,
} from '../types';
import { applySetbackToParcel, computePolygonArea, createRectParcel } from '../utils/cadastralVector';
import { getRelevantEnvFactors } from '../utils/briefEngine';
import { ZoningModule } from './ZoningModule';
import { MassingModule } from './MassingModule';

export type DesignSubTab = 'board' | 'zoning' | 'massing' | 'plan';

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
  onSelectModel,
  onUpdateProject,
  onOpenChat,
  onNextStep,
}) => {
  const [zoom, setZoom] = useState<number>(1);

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

  return (
    <div className="space-y-4">
      {/* Clean Sub-Workspace Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-bold">
          <button
            onClick={() => onChangeSubTab('board')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
              activeSubTab === 'board' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" /> Miro 통합 보드
          </button>
          <button
            onClick={() => onChangeSubTab('zoning')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
              activeSubTab === 'zoning' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Network className="w-3.5 h-3.5" /> 조닝 드래그
          </button>
          <button
            onClick={() => onChangeSubTab('massing')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
              activeSubTab === 'massing' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Box className="w-3.5 h-3.5" /> 3D 법규 매스
          </button>
          <button
            onClick={() => onChangeSubTab('plan')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
              activeSubTab === 'plan' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Grid className="w-3.5 h-3.5" /> 단선 CAD 평면
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenChat}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-800 border border-indigo-200 text-xs font-bold hover:bg-indigo-100"
          >
            <MessageSquare className="w-3.5 h-3.5" /> AI 대화 수정
          </button>
          <button
            onClick={onNextStep}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
          >
            4단계 출력·자료실 <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* SUBTAB 1: MIRO-STYLE VISUAL DESIGN BOARD */}
      {activeSubTab === 'board' && (
        <div className="space-y-4">
          <div
            className="rounded-2xl border border-slate-200 overflow-hidden shadow-xs"
            style={{
              backgroundColor: '#f8fafc',
              backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            {/* Miro Canvas Toolbar */}
            <div className="bg-white/90 backdrop-blur-xs border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-slate-800">
                  🧩 {project.projectName} — 통합 건축 디자인 보드
                </span>
                <span className="text-[11px] text-slate-500 hidden sm:inline">
                  우측 AI 대화로 층수·이격·평면·대안을 지시하면 6개 프레임이 즉시 연동됩니다.
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.1) * 100) / 100))}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100"
                  title="축소"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[11px] w-11 text-center font-bold text-slate-700">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  onClick={() => setZoom((z) => Math.min(1.25, Math.round((z + 0.1) * 100) / 100))}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100"
                  title="확대"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setZoom(1)}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100"
                  title="100% 초기화"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={handleSaveAlternative}
                  className="ml-1 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold hover:bg-blue-700"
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
                <div className="bg-white rounded-2xl border-2 border-emerald-200 p-4 shadow-sm space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                      FRAME 01 · 대지 & 맞춤 환경
                    </span>
                    <span className="text-[11px] font-mono font-bold text-slate-600">
                      {Math.round(project.site.siteArea).toLocaleString()}㎡
                    </span>
                  </div>
                  <div className="flex gap-3 items-center">
                    <svg
                      viewBox={parcelSvg.viewBox}
                      className="w-24 h-24 rounded-xl bg-slate-900 border border-slate-700 shrink-0 p-1"
                    >
                      <polygon
                        points={parcelSvg.parcelStr}
                        fill="rgba(16,185,129,0.18)"
                        stroke="#34d399"
                        strokeWidth="0.6"
                      />
                      <polygon
                        points={parcelSvg.insetStr}
                        fill="rgba(59,130,246,0.35)"
                        stroke="#60a5fa"
                        strokeWidth="0.5"
                        strokeDasharray="1.2,0.8"
                      />
                    </svg>
                    <div className="text-xs space-y-1 min-w-0">
                      <div className="font-bold text-slate-900 truncate">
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
                  <div className="space-y-1 pt-1 border-t border-slate-100">
                    {envVisible.slice(0, 3).map((ev) => (
                      <div key={ev.id} className="text-[11px] text-slate-700 truncate">
                        <span className="font-bold text-emerald-700">• {ev.label.split('·')[0]}:</span>{' '}
                        {project.envInputs?.[ev.id] || <span className="text-slate-400">미입력</span>}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Frame 2: 요구서 · 지침 · 인증 */}
                <div className="bg-white rounded-2xl border-2 border-blue-200 p-4 shadow-sm space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-blue-100 text-blue-800">
                      FRAME 02 · 요구서 & 법규·인증
                    </span>
                    <span className="text-[11px] font-bold text-blue-700">{currentModel.code}</span>
                  </div>
                  <div className="text-xs font-bold text-slate-900">
                    {project.brief?.sourceName || `${currentModel.code} ${currentModel.title} (각론 기본)`}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(project.brief?.certifications || ['건축법·주차장법 기준']).slice(0, 4).map((c) => (
                      <span
                        key={c}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                  <div className="space-y-1 text-[11px] text-slate-600 pt-1 border-t border-slate-100">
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
                <div className="bg-white rounded-2xl border-2 border-amber-200 p-4 shadow-sm space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800">
                      FRAME 03 · 스페이스 프로그램
                    </span>
                    <span className="text-[11px] font-mono font-bold text-slate-800">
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
                        className="flex items-center justify-between bg-slate-50 px-2 py-1 rounded-lg border border-slate-100"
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
                <div className="bg-white rounded-2xl border-2 border-teal-200 p-4 shadow-sm space-y-2.5 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-teal-100 text-teal-800">
                        FRAME 04 · 조닝 & 동선 전략
                      </span>
                      <button
                        onClick={() => onChangeSubTab('zoning')}
                        className="text-[11px] font-bold text-teal-700 hover:underline"
                      >
                        드래그 보드 열기 →
                      </button>
                    </div>
                    <div className="space-y-1.5 text-[11px] text-slate-700">
                      <div className="bg-teal-50/60 p-2 rounded-lg">
                        <strong className="text-teal-900">수평:</strong> {project.zoning.horizontal}
                      </div>
                      <div className="bg-slate-50 p-2 rounded-lg">
                        <strong className="text-slate-900">수직:</strong> {project.zoning.vertical}
                      </div>
                      <div className="bg-slate-50 p-2 rounded-lg line-clamp-2">
                        <strong className="text-slate-900">동선:</strong> {project.zoning.circulation}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Frame 5: 3D 매스 & 단선 CAD 평면 */}
                <div className="bg-white rounded-2xl border-2 border-indigo-200 p-4 shadow-sm space-y-2.5 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800">
                        FRAME 05 · 3D 매스 & 단선 평면
                      </span>
                      <span className="text-[11px] font-mono font-bold text-indigo-700">
                        {project.site.floorsAbove}F / H {metrics.maxHeight}m
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
                        <div className="text-slate-400 text-[10px]">이격 (전/측/북)</div>
                        <div className="font-mono font-bold text-slate-800">
                          {currentMassing.frontSetback} / {currentMassing.sideSetback} / {currentMassing.rearSetback}m
                        </div>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
                        <div className="text-slate-400 text-[10px]">포디엄 / 후퇴</div>
                        <div className="font-mono font-bold text-slate-800">
                          {currentMassing.podiumFloors}F / {currentMassing.towerInset}m
                        </div>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
                        <div className="text-slate-400 text-[10px]">정북 일조권 사선</div>
                        <div className="font-bold text-orange-700">
                          {currentMassing.applySolarSetback ? '적용 중' : '해제'}
                        </div>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
                        <div className="text-slate-400 text-[10px]">단선 평면 / 복도</div>
                        <div className="font-bold text-slate-800">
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
                      className="flex-1 py-1.5 rounded-lg bg-indigo-50 text-indigo-800 font-bold text-[11px] hover:bg-indigo-100"
                    >
                      3D 매스 열기
                    </button>
                    <button
                      onClick={() => onChangeSubTab('plan')}
                      className="flex-1 py-1.5 rounded-lg bg-slate-900 text-white font-bold text-[11px] hover:bg-slate-800"
                    >
                      CAD 단선평면
                    </button>
                  </div>
                </div>

                {/* Frame 6: 컨셉 & 스케치 포스트잇 */}
                <div className="bg-amber-50/70 rounded-2xl border-2 border-violet-200 p-4 shadow-sm space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-violet-100 text-violet-800 inline-flex items-center gap-1">
                      <Lightbulb className="w-3 h-3" /> FRAME 06 · 컨셉 & 스케치
                    </span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 bg-white/80 rounded-xl p-2.5 border border-amber-200">
                    “{project.concept.conceptStatement || '핵심 컨셉 문장을 입력하세요'}”
                  </div>
                  {currentMassing.sketchImageDataUrl ? (
                    <img
                      src={currentMassing.sketchImageDataUrl}
                      alt="컨셉 스케치"
                      className="w-full h-28 object-cover rounded-xl border border-slate-200 bg-white"
                    />
                  ) : (
                    <div className="h-24 rounded-xl border border-dashed border-amber-300 bg-white/60 flex items-center justify-center text-[11px] text-slate-500 text-center px-3">
                      1단계에서 손스케치 또는 내장 컨셉 보드를 선택하면 여기에 핀 고정됩니다.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Alternative Branch Comparison Track (대안 A / B / C) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  대안 A / B / C 비교 트랙 ({(project.alternatives || []).length}개 저장됨)
                </h3>
                <p className="text-xs text-slate-500">
                  우측 AI 채팅에서 “5층 테라스 대안 B 생성”을 입력하거나 위 버튼으로 현재 안을 스냅샷 저장해 비교하세요.
                </p>
              </div>
              <button
                onClick={handleSaveAlternative}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-xs font-bold hover:bg-blue-100"
              >
                <Plus className="w-3.5 h-3.5" /> 대안 스냅샷 추가
              </button>
            </div>

            {(project.alternatives || []).length === 0 ? (
              <div className="text-xs text-slate-400 bg-slate-50 rounded-xl p-4 text-center border border-dashed border-slate-200">
                아직 저장된 비교 대안이 없습니다. 층수·이격·평면 유형을 바꿔가며 대안 A/B/C를 저장하고 한눈에 비교해 보세요.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(project.alternatives || []).map((alt) => (
                  <div
                    key={alt.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2 hover:border-blue-300 transition"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-blue-800">{alt.name}</span>
                      <span className="text-[10px] text-slate-400">{alt.createdAt}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">{alt.note}</div>
                    <div className="grid grid-cols-3 gap-1 text-center text-[11px] bg-white rounded-lg p-1.5 border border-slate-100 font-mono">
                      <div>
                        <div className="text-[9px] text-slate-400">층수</div>
                        <div className="font-bold">{alt.floorsAbove}F</div>
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400">건폐/용적</div>
                        <div className="font-bold">
                          {alt.bcrPct}/{alt.farPct}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400">연면적</div>
                        <div className="font-bold">{alt.grossArea.toLocaleString()}</div>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => handleApplyAlternative(alt)}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold hover:bg-blue-700"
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
                        className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-rose-600"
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

      {/* SUBTAB 4: SINGLE-LINE CAD PLAN */}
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
    </div>
  );
};
