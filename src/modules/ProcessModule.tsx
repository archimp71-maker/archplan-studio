import React, { useState } from 'react';
import { CheckCircle2, Circle, BookOpen, ClipboardCheck, Layers, Compass } from 'lucide-react';
import { AppMode, MindmapNode, ProcessData } from '../types';

interface Props {
  mode: AppMode;
  data: ProcessData;
  stepChecks: Record<string, boolean>;
  stepMemos: Record<string, string>;
  onToggleStep: (stepKey: string) => void;
  onChangeMemo: (stepKey: string, memo: string) => void;
}

const renderDetails = (d?: string | string[]) => {
  if (!d) return null;
  const arr = Array.isArray(d) ? d : [d];
  return (
    <ul className="mt-1.5 space-y-1 text-xs text-slate-600 list-disc pl-4">
      {arr.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  );
};

export const ProcessModule: React.FC<Props> = ({
  mode,
  data,
  stepChecks,
  stepMemos,
  onToggleStep,
  onChangeMemo,
}) => {
  const [tab, setTab] = useState<'master30' | 'research' | 'hierarchy'>('master30');

  const groups: MindmapNode[] = data.master30.c || [];
  const allSteps = groups.flatMap((g, gi) =>
    (g.c || []).map((st, si) => ({ key: `${gi}-${si}`, group: g.t, node: st }))
  );
  const doneCount = allSteps.filter((s) => stepChecks[s.key]).length;
  const pct = allSteps.length ? Math.round((doneCount / allSteps.length) * 100) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-blue-600" />
            통합 건축계획 프로세스 가이드 {mode === 'practice' ? '& 체크리스트' : '(스터디)'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            국내외 8개 기준 비교 · 6그룹 30단계 마스터 프로세스 · 7단계 개념 위계
          </p>
        </div>
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg text-xs font-medium">
          <button
            onClick={() => setTab('master30')}
            className={`px-3 py-1.5 rounded-md transition ${tab === 'master30' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
          >
            6그룹 30단계
          </button>
          <button
            onClick={() => setTab('research')}
            className={`px-3 py-1.5 rounded-md transition ${tab === 'research' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
          >
            국내외 8개 기준
          </button>
          <button
            onClick={() => setTab('hierarchy')}
            className={`px-3 py-1.5 rounded-md transition ${tab === 'hierarchy' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
          >
            개념 위계 7종
          </button>
        </div>
      </div>

      {tab === 'master30' && (
        <div className="space-y-4">
          {mode === 'practice' && (
            <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-slate-500">프로젝트 단계 진행률</div>
                <div className="text-2xl font-bold text-blue-700">
                  {doneCount} / {allSteps.length} 단계 <span className="text-sm font-medium text-slate-500">({pct}%)</span>
                </div>
              </div>
              <div className="flex-1 min-w-[220px] max-w-md">
                <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-600 transition-all" style={{ width: `${pct}%` }} />
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  각 단계를 클릭해 완료 체크하고, 게이트 승인 메모를 남겨 프로젝트 파일에 저장하세요.
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {groups.map((g, gi) => {
              const steps = g.c || [];
              const gDone = steps.filter((_, si) => stepChecks[`${gi}-${si}`]).length;
              return (
                <div key={gi} className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] overflow-hidden shadow-xs">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-800 text-sm">{g.t}</h3>
                      {g.d && (
                        <p className="text-xs text-slate-500 mt-0.5">
                          {Array.isArray(g.d) ? g.d.join(' · ') : g.d}
                        </p>
                      )}
                    </div>
                    {mode === 'practice' && (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                        {gDone}/{steps.length}
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100">
                    {steps.map((st, si) => {
                      const key = `${gi}-${si}`;
                      const checked = !!stepChecks[key];
                      const isGate = st.t.includes('✅') || (typeof st.d === 'string' && st.d.includes('게이트'));
                      return (
                        <div key={key} className={`p-3 transition ${checked && mode === 'practice' ? 'bg-emerald-50/40' : ''}`}>
                          <div className="flex items-start gap-2.5">
                            {mode === 'practice' ? (
                              <button
                                onClick={() => onToggleStep(key)}
                                className="mt-0.5 text-slate-400 hover:text-blue-600 shrink-0"
                                title="완료 체크"
                              >
                                {checked ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                ) : (
                                  <Circle className="w-4 h-4" />
                                )}
                              </button>
                            ) : (
                              <span className="mt-1 w-2 h-2 rounded-full bg-blue-400 shrink-0" />
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className={`text-sm font-medium ${checked && mode === 'practice' ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                                  {st.t}
                                </span>
                                {isGate && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                    승인 게이트
                                  </span>
                                )}
                              </div>
                              {renderDetails(st.d)}
                              {mode === 'practice' && (
                                <input
                                  type="text"
                                  value={stepMemos[key] || ''}
                                  onChange={(e) => onChangeMemo(key, e.target.value)}
                                  placeholder="실무 메모 / 검토 결과 입력..."
                                  className="mt-2 w-full text-xs px-2.5 py-1.5 rounded border border-slate-200 bg-white focus:outline-none focus:border-blue-400"
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'research' && (
        <div className="space-y-4">
          {(data.research.c || []).map((section, idx) => (
            <div key={idx} className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] p-4 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-600" />
                {section.t}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {(section.c || []).map((item, j) => (
                  <div key={j} className="p-3 rounded-lg border border-slate-200 bg-slate-50/70">
                    <div className="font-semibold text-sm text-slate-800">{item.t}</div>
                    {renderDetails(item.d)}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'hierarchy' && (
        <div className="space-y-4">
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-xs text-blue-900 flex items-start gap-2">
            <Compass className="w-4 h-4 mt-0.5 shrink-0 text-blue-600" />
            <div>
              <strong>개념 위계 7종 (방향설정 → 원리화 → 구체화):</strong> 추상적인 프로젝트 비전에서 시작해 컨셉·파르티·원칙·전략·요소·디테일까지 누락 없이 연결하는 설계 사고 구조입니다.
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(data.hierarchy7.c || []).map((grp, idx) => (
              <div key={idx} className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] p-4 shadow-xs">
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2 pb-2 border-b border-slate-100">
                  <Layers className="w-4 h-4 text-indigo-600" />
                  {grp.t}
                </h3>
                {grp.d && (
                  <p className="text-xs text-slate-500 mt-1.5">
                    {Array.isArray(grp.d) ? grp.d.join(' · ') : grp.d}
                  </p>
                )}
                <div className="mt-3 space-y-2.5">
                  {(grp.c || []).map((lvl, j) => (
                    <div key={j} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="font-semibold text-sm text-indigo-900">{lvl.t}</div>
                      {renderDetails(lvl.d)}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
