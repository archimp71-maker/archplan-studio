import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AppMode,
  ProgramModel,
  ProgramsData,
  ProjectState,
  TaxonomyData,
} from '../types';
import { synthesizeAdaptiveProgram } from '../utils/briefEngine';
import { RagHit, searchRagDocs } from '../utils/localRag';
import { SpaceProgramModule } from './SpaceProgramModule';

interface Props {
  mode: AppMode;
  project: ProjectState;
  programsData: ProgramsData;
  taxonomyData: TaxonomyData;
  currentModel: ProgramModel;
  onSelectModel: (code: string) => void;
  onUpdateProject: (updater: (prev: ProjectState) => ProjectState) => void;
  onNextStep: () => void;
}

export const AdaptivePlanStep: React.FC<Props> = ({
  mode,
  project,
  programsData,
  taxonomyData,
  currentModel,
  onSelectModel,
  onUpdateProject,
  onNextStep,
}) => {
  const [ragQuery, setRagQuery] = useState('');
  const [ragHits, setRagHits] = useState<RagHit[]>([]);
  const [ragSearched, setRagSearched] = useState(false);

  // Follow the program source that is actually applied (note prefix set by synthesizeAdaptiveProgram),
  // so switching to 각론·계획지 자동보정 is reflected even when the brief still lists rooms.
  const hasBriefRooms = (project.brief?.requestedRooms?.length || 0) > 0;
  const isBriefPriority = project.programSourceNote
    ? project.programSourceNote.startsWith('[요구서 우선')
    : hasBriefRooms;

  const handleResynthesize = (forceSiteAdapt = false) => {
    onUpdateProject((prev) => {
      const effectiveBrief = forceSiteAdapt
        ? prev.brief
          ? { ...prev.brief, requestedRooms: [] }
          : undefined
        : prev.brief;
      const synth = synthesizeAdaptiveProgram(
        effectiveBrief,
        currentModel,
        prev.site,
        prev.grossingFactor
      );
      return {
        ...prev,
        rooms: synth.rooms,
        programSourceNote: synth.summaryNote,
      };
    });
  };

  const handleSearchRag = () => {
    const q = ragQuery.trim();
    if (!q) return;
    const docs = [...(project.ragDocs || [])];
    if (project.brief?.rawText && !docs.some((d) => d.kind === 'brief')) {
      docs.push({
        id: 'brief_inline',
        name: project.brief.sourceName || '요구서·지침서',
        kind: 'brief',
        text: project.brief.rawText,
        addedAt: '',
      });
    }
    setRagHits(searchRagDocs(q, docs, 4));
    setRagSearched(true);
  };

  return (
    <div className="space-y-5">
      {/* Editorial title + adaptive synthesis priority */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-1">
        <div className="min-w-0 flex-1">
          <div className="eyebrow">Step 02 · Adaptive Plan</div>
          <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.03em] text-slate-900 mt-1.5">
            맞춤형 스페이스 프로그램
          </h2>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span
              data-priority={isBriefPriority ? 'brief' : 'adapt'}
              className={`inline-flex items-center gap-2 pl-2.5 pr-3 py-1 rounded-full text-[12px] font-medium ${
                isBriefPriority ? 'bg-emerald-50 text-emerald-800' : 'bg-blue-50 text-blue-800'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${isBriefPriority ? 'bg-emerald-500' : 'bg-blue-500'}`} />
              {isBriefPriority ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 hidden" /> 요구서 우선 적용 중
                </>
              ) : (
                <>
                  <SlidersHorizontal className="w-3.5 h-3.5 hidden" /> 각론 · 계획지 자동 보정 중
                </>
              )}
            </span>
            <p className="text-[13px] text-slate-500 leading-relaxed max-w-2xl">
              {project.programSourceNote ||
                '요구서 실 목록이 있으면 최우선 반영하고, 없을 경우 건축계획 각론(51개 모델)을 계획지 대지·용적률·층수에 맞게 자동 조정합니다.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleResynthesize(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-black/[0.1] bg-white text-slate-700 text-[12.5px] font-medium hover:border-slate-400"
          >
            <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.8} />
            {isBriefPriority ? '요구서 원안 복원' : hasBriefRooms ? '요구서 우선으로 복원' : '계획지 기준 자동 보정'}
          </button>
          {isBriefPriority && (
            <button
              onClick={() => handleResynthesize(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-black/[0.1] bg-white text-slate-700 text-[12.5px] font-medium hover:border-slate-400"
            >
              각론·계획지 규모로 전환
            </button>
          )}
          <button
            onClick={onNextStep}
            className="inline-flex items-center gap-2 pl-4 pr-3.5 py-2 rounded-full bg-slate-900 text-[#f6f4f0] text-[12.5px] font-medium hover:bg-slate-800 shadow-sm lift"
          >
            디자인 보드로 <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Brief Auto-Extraction Continuity Banner */}
      {project.brief && (
        <div className="bg-[#fdfcfa] rounded-2xl border border-emerald-200/80 px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              요구서 반영 중: {project.brief.sourceName}
            </span>
            <span className="text-slate-600">
              유형 <strong className="text-slate-900">{currentModel.code} {currentModel.title}</strong>
            </span>
            <span className="text-slate-600 font-mono">
              대지 <strong className="text-slate-900">{Math.round(project.site.siteArea).toLocaleString()}㎡</strong>
            </span>
            {project.brief.targetGrossArea && (
              <span className="text-slate-600 font-mono">
                목표 연면적 <strong className="text-slate-900">{Math.round(project.brief.targetGrossArea).toLocaleString()}㎡</strong>
              </span>
            )}
            <span className="text-slate-600 font-mono">
              {project.site.floorsAbove}F
              {project.brief.targetBasementFloors ? ` / B${project.brief.targetBasementFloors}` : ''}
              {' · '}건폐 {project.site.bcrLimit}% / 용적 {project.site.farLimit}%
            </span>
          </div>
          {project.brief.certifications.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {project.brief.certifications.slice(0, 3).map((c) => (
                <span key={c} className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 text-[10.5px] font-medium">
                  {c}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Compact Local RAG Citation Query Bar (NotebookLM style) */}
      {(project.ragDocs?.length || 0) > 0 && (
        <div className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[13px] font-semibold text-slate-800 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-slate-400" strokeWidth={1.8} />
              로컬 조례 · 공모지침서 근거 검색 (등록 문서 {project.ragDocs?.length}건 · 출처 조항 인용)
            </div>
            <div className="flex flex-wrap gap-1">
              {['일조권', '주차대수', '필수인증', '동선분리'].map((kw) => (
                <button
                  key={kw}
                  onClick={() => {
                    setRagQuery(kw);
                    const docs = project.ragDocs || [];
                    setRagHits(searchRagDocs(kw, docs, 4));
                    setRagSearched(true);
                  }}
                  className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-black/[0.04] text-slate-600 hover:bg-black/[0.07]"
                >
                  #{kw}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={ragQuery}
              onChange={(e) => setRagQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSearchRag();
              }}
              placeholder="업로드한 지자체 조례·설계공모지침서에서 조항 검색 (예: 건폐율, 정북 일조, 어린이실, ZEB)"
              className="flex-1 px-3 py-1.5 rounded-full border border-black/[0.1] bg-white text-xs focus:outline-none focus:border-slate-400"
            />
            <button
              onClick={handleSearchRag}
              disabled={!ragQuery.trim()}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-slate-900 text-[#f6f4f0] text-xs font-medium hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Search className="w-3.5 h-3.5" /> 인용 검색
            </button>
          </div>

          {ragSearched && (
            <div className="space-y-1.5 pt-1">
              {ragHits.length === 0 ? (
                <div className="text-xs text-slate-500">일치하는 조항을 찾지 못했습니다. 다른 키워드로 검색해 보세요.</div>
              ) : (
                ragHits.map((h, i) => (
                  <div key={i} className="text-xs bg-white border border-black/[0.07] rounded-xl px-3 py-2">
                    <div className="font-mono text-[11px] text-blue-700">[{h.citation}]</div>
                    <div className="text-slate-700 mt-0.5 leading-relaxed">{h.snippet}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Full Space Program & Statutory Regulation Engine */}
      <SpaceProgramModule
        mode={mode}
        programsData={programsData}
        taxonomyData={taxonomyData}
        selectedModelCode={project.selectedModelCode}
        onSelectModel={onSelectModel}
        rooms={project.rooms}
        onChangeRooms={(rooms) => onUpdateProject((p) => ({ ...p, rooms }))}
        grossingFactor={project.grossingFactor}
        onChangeGrossingFactor={(grossingFactor) => onUpdateProject((p) => ({ ...p, grossingFactor }))}
        site={project.site}
        onChangeSite={(site) => onUpdateProject((p) => ({ ...p, site }))}
        onResetModel={() => handleResynthesize(false)}
        briefTargetGrossArea={project.brief?.targetGrossArea ?? null}
        resetLabel={isBriefPriority ? '요구서 원안 복원' : '각론·계획지 재보정'}
      />
    </div>
  );
};
