import React from 'react';
import { Network, RotateCcw } from 'lucide-react';
import { AppMode, ProgramModel, ProgramsData, TaxonomyData, ZoningInfo } from '../types';
import { MermaidBox } from '../components/MermaidBox';

interface Props {
  mode: AppMode;
  programsData: ProgramsData;
  taxonomyData: TaxonomyData;
  selectedModelCode: string;
  onSelectModel: (code: string) => void;
  zoning: ZoningInfo;
  onChangeZoning: (z: ZoningInfo) => void;
  onResetZoning: () => void;
}

export const ZoningModule: React.FC<Props> = ({
  mode,
  programsData,
  taxonomyData,
  selectedModelCode,
  onSelectModel,
  zoning,
  onChangeZoning,
  onResetZoning,
}) => {
  const model: ProgramModel =
    programsData.models.find((m) => m.code === selectedModelCode) || programsData.models[0];

  return (
    <div className="space-y-5">
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Network className="w-5 h-5 text-blue-600" />
            4. 조닝 계획 {mode === 'practice' ? '에디터' : '(수평·수직·동선·인접)'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {model.code} {model.title} — {model.baseModel}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selectedModelCode}
            onChange={(e) => onSelectModel(e.target.value)}
            className="px-3 py-2 text-sm font-semibold rounded-lg border border-slate-300 bg-white text-slate-800 max-w-xs"
          >
            {taxonomyData.majors.map((maj) => (
              <optgroup key={maj.code} label={`${maj.code}. ${maj.name}`}>
                {maj.mids.map((mid) => (
                  <option key={mid.code} value={mid.code}>
                    {mid.code} {mid.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            onClick={onResetZoning}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            표준 조닝 복원
          </button>
        </div>
      </div>

      {/* 4-Axis Zoning Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[
          { key: 'horizontal', label: '수평 조닝 (평면 영역 배분)', color: 'border-l-blue-600' },
          { key: 'vertical', label: '수직 조닝 (층별 적층 계획)', color: 'border-l-emerald-600' },
          { key: 'circulation', label: '동선 분리 (이용자 · 직원 · 서비스)', color: 'border-l-amber-500' },
          { key: 'adjacency', label: '인접 관계 (⇔ 필수 · ↔ 근접 · ✕ 분리)', color: 'border-l-violet-600' },
        ].map(({ key, label, color }) => {
          const k = key as keyof Omit<ZoningInfo, 'mermaid'>;
          return (
            <div key={key} className={`bg-white p-4 rounded-xl border border-slate-200 border-l-4 ${color} shadow-xs`}>
              <div className="text-xs font-bold text-slate-700 mb-2">{label}</div>
              {mode === 'practice' ? (
                <textarea
                  rows={3}
                  value={zoning[k]}
                  onChange={(e) => onChangeZoning({ ...zoning, [k]: e.target.value })}
                  className="w-full text-xs leading-relaxed p-2.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-400"
                />
              ) : (
                <p className="text-sm text-slate-700 leading-relaxed">{zoning[k]}</p>
              )}
            </div>
          );
        })}
      </div>

      {/* Diagram & Editor */}
      <div className={`grid grid-cols-1 ${mode === 'practice' ? 'lg:grid-cols-2' : ''} gap-4`}>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-slate-800">조닝 다이어그램 (실시간 렌더링)</div>
            <span className="text-[11px] text-slate-500">굵은 화살표(==&gt;) 주동선 · 실선(---) 인접 · 점선(-.-) 통제</span>
          </div>
          <MermaidBox code={zoning.mermaid} className="min-h-[260px]" />
        </div>

        {mode === 'practice' && (
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-2.5 flex flex-col">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-slate-800">다이어그램 소스 편집 (Mermaid)</div>
              <span className="text-[11px] text-slate-500">수정 즉시 왼쪽 다이어그램 갱신</span>
            </div>
            <textarea
              value={zoning.mermaid}
              onChange={(e) => onChangeZoning({ ...zoning, mermaid: e.target.value })}
              spellCheck={false}
              className="flex-1 min-h-[260px] w-full font-mono text-xs p-3 rounded-lg border border-slate-200 bg-slate-900 text-slate-100 focus:outline-none focus:border-blue-400 leading-relaxed"
            />
          </div>
        )}
      </div>
    </div>
  );
};
