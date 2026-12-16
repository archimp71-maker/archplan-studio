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

  const isBriefPriority = (project.brief?.requestedRooms?.length || 0) > 0;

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
    <div className="space-y-4">
      {/* Adaptive Synthesis Priority Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 text-xs font-extrabold px-2.5 py-0.5 rounded-full border ${
                isBriefPriority
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-blue-50 text-blue-800 border-blue-200'
              }`}
            >
              {isBriefPriority ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" /> 요구서 우선 적용 중
                </>
              ) : (
                <>
                  <SlidersHorizontal className="w-3.5 h-3.5" /> 각론 · 계획지 자동 보정 중
                </>
              )}
            </span>
            <h2 className="text-sm font-extrabold text-slate-900">
              2단계 · 맞춤형 스페이스 프로그램 & 법규 검토
            </h2>
          </div>
          <p className="text-xs text-slate-600">
            {project.programSourceNote ||
              '요구서 실 목록이 있으면 최우선 반영하고, 없을 경우 건축계획 각론(51개 모델)을 계획지 대지·용적률·층수에 맞게 자동 조정합니다.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleResynthesize(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {isBriefPriority ? '요구서 원안 복원' : '계획지 기준 자동 보정'}
          </button>
          {isBriefPriority && (
            <button
              onClick={() => handleResynthesize(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 text-blue-800 text-xs font-bold hover:bg-blue-100"
            >
              각론·계획지 규모로 전환
            </button>
          )}
          <button
            onClick={onNextStep}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 shadow-xs"
          >
            3단계 대화형 디자인 보드 <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Compact Local RAG Citation Query Bar (NotebookLM style) */}
      {(project.ragDocs?.length || 0) > 0 && (
        <div className="bg-white rounded-2xl border border-teal-200 p-4 shadow-2xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-teal-900 flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-teal-600" />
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
                  className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-800 hover:bg-teal-100 border border-teal-200"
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
              className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-teal-500"
            />
            <button
              onClick={handleSearchRag}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700"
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
                  <div key={i} className="text-xs bg-teal-50/60 border border-teal-100 rounded-xl px-3 py-2">
                    <div className="font-bold text-teal-900">[{h.citation}]</div>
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
      />
    </div>
  );
};
