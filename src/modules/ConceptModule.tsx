import React, { useState } from 'react';
import { Lightbulb, Plus, Trash2, Sparkles, Grid } from 'lucide-react';
import { AppMode, ConceptWorksheet, DesignElementRow, ProcessData } from '../types';

interface Props {
  mode: AppMode;
  data: ProcessData;
  worksheet: ConceptWorksheet;
  onChangeWorksheet: (ws: ConceptWorksheet) => void;
}

const CONCEPT_TYPES = [
  '맥락·대지형',
  '프로그램·조직형',
  '구조·기술형',
  '환경·성능형',
  '경험·현상형',
  '은유·서사형',
];

const CATEGORIES: DesignElementRow['category'][] = ['대지', '매스', '외피', '공간', '세부'];

export const ConceptModule: React.FC<Props> = ({ mode, data, worksheet, onChangeWorksheet }) => {
  const [tab, setTab] = useState<'worksheet' | 'guide7' | 'types6' | 'derivation6'>(
    mode === 'practice' ? 'worksheet' : 'guide7'
  );

  const addPrinciple = () => {
    const nextIdx = worksheet.principles.length + 1;
    onChangeWorksheet({
      ...worksheet,
      principles: [
        ...worksheet.principles,
        { id: 'p_' + Date.now(), code: `P${nextIdx}`, title: '신규 디자인 원칙', description: '' },
      ],
    });
  };

  const addElement = () => {
    const nextIdx = worksheet.elements.length + 1;
    onChangeWorksheet({
      ...worksheet,
      elements: [
        ...worksheet.elements,
        {
          id: 'e_' + Date.now(),
          code: `E-${String(nextIdx).padStart(2, '0')}`,
          category: '공간',
          principleCode: worksheet.principles[0]?.code || 'P1',
          element: '신규 디자인 요소',
          spec: '',
        },
      ],
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Lightbulb className="w-5 h-5 text-blue-600" />
            컨셉 도출 · 디자인 요소 워크시트
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            더블 다이아몬드 7단계 · 컨셉 유형 6종 · Ching 어휘 번역 → 원칙 × 디자인 요소 추적성 매트릭스
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-lg text-xs font-medium">
          {[
            ['worksheet', '실무 워크시트'],
            ['guide7', '컨셉 도출 7단계'],
            ['types6', '컨셉 유형 6종'],
            ['derivation6', '디자인 요소 도출 6단계'],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id as typeof tab)}
              className={`px-3 py-1.5 rounded-md transition ${tab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'worksheet' && (
        <div className="space-y-5">
          {/* Step 1-3: Concept Core */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600" />
              A. 문제 정의 → 컨셉 문장 → 건축 어휘 번역
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">1. 핵심 이슈 수집 (대지·프로그램·예산·법규)</label>
                <textarea
                  rows={3}
                  value={worksheet.projectIssues}
                  onChange={(e) => onChangeWorksheet({ ...worksheet, projectIssues: e.target.value })}
                  placeholder="예: 경사지 단차 6m, 남측 숲 조망, 북측 마을 진입로, 주민 개방 요구"
                  className="w-full text-xs p-2.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">2. 문제 정의 (Problem Statement)</label>
                <textarea
                  rows={3}
                  value={worksheet.problemStatement}
                  onChange={(e) => onChangeWorksheet({ ...worksheet, problemStatement: e.target.value })}
                  placeholder="예: 단절된 마을과 숲을 경사지형을 훼손하지 않고 일상적 독서 공간으로 어떻게 연결할 것인가?"
                  className="w-full text-xs p-2.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">3. 핵심 컨셉 문장 (1~2문장)</label>
                <input
                  type="text"
                  value={worksheet.conceptStatement}
                  onChange={(e) => onChangeWorksheet({ ...worksheet, conceptStatement: e.target.value })}
                  placeholder="예: 마을에서 숲까지, 다섯 개의 책 테라스"
                  className="w-full text-sm font-semibold p-2.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">주 컨셉 유형</label>
                  <select
                    value={worksheet.primaryConceptType}
                    onChange={(e) => onChangeWorksheet({ ...worksheet, primaryConceptType: e.target.value })}
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-white"
                  >
                    {CONCEPT_TYPES.map((ct) => (
                      <option key={ct} value={ct}>{ct}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Ching 건축 어휘 키워드</label>
                  <input
                    type="text"
                    value={worksheet.chingKeywords}
                    onChange={(e) => onChangeWorksheet({ ...worksheet, chingKeywords: e.target.value })}
                    placeholder="예: 단차(레벨), 선형축, 투명성, 천창"
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Step 4: Design Principles */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900">B. 디자인 원칙 (Principles)</div>
              <button
                onClick={addPrinciple}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" /> 원칙 추가
              </button>
            </div>
            <div className="space-y-2">
              {worksheet.principles.map((p) => (
                <div key={p.id} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={p.code}
                    onChange={(e) =>
                      onChangeWorksheet({
                        ...worksheet,
                        principles: worksheet.principles.map((x) => (x.id === p.id ? { ...x, code: e.target.value } : x)),
                      })
                    }
                    className="col-span-2 sm:col-span-1 text-xs font-bold text-center p-2 rounded border border-slate-200 bg-blue-50 text-blue-800"
                  />
                  <input
                    type="text"
                    value={p.title}
                    onChange={(e) =>
                      onChangeWorksheet({
                        ...worksheet,
                        principles: worksheet.principles.map((x) => (x.id === p.id ? { ...x, title: e.target.value } : x)),
                      })
                    }
                    placeholder="원칙명"
                    className="col-span-4 sm:col-span-3 text-xs font-semibold p-2 rounded border border-slate-200"
                  />
                  <input
                    type="text"
                    value={p.description}
                    onChange={(e) =>
                      onChangeWorksheet({
                        ...worksheet,
                        principles: worksheet.principles.map((x) =>
                          x.id === p.id ? { ...x, description: e.target.value } : x
                        ),
                      })
                    }
                    placeholder="구체적 적용 규칙 (검증 가능하게 작성)"
                    className="col-span-5 sm:col-span-7 text-xs p-2 rounded border border-slate-200"
                  />
                  <button
                    onClick={() =>
                      onChangeWorksheet({
                        ...worksheet,
                        principles: worksheet.principles.filter((x) => x.id !== p.id),
                      })
                    }
                    className="col-span-1 flex justify-center text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Step 5: Design Elements Specification */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Grid className="w-4 h-4 text-blue-600" />
                C. 원칙 × 디자인 요소 사양표 (추적성 매트릭스)
              </div>
              <button
                onClick={addElement}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" /> 요소 추가
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 text-left border-y border-slate-200">
                    <th className="py-2 px-2 w-20">코드</th>
                    <th className="py-2 px-2 w-24">분류</th>
                    <th className="py-2 px-2 w-24">연결 원칙</th>
                    <th className="py-2 px-2 w-1/4">디자인 요소</th>
                    <th className="py-2 px-2">정량 사양 · 재료 · 치수</th>
                    <th className="py-2 px-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {worksheet.elements.map((el) => (
                    <tr key={el.id}>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          value={el.code}
                          onChange={(e) =>
                            onChangeWorksheet({
                              ...worksheet,
                              elements: worksheet.elements.map((x) => (x.id === el.id ? { ...x, code: e.target.value } : x)),
                            })
                          }
                          className="w-full font-mono font-bold text-center p-1.5 rounded border border-slate-200"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <select
                          value={el.category}
                          onChange={(e) =>
                            onChangeWorksheet({
                              ...worksheet,
                              elements: worksheet.elements.map((x) =>
                                x.id === el.id ? { ...x, category: e.target.value as DesignElementRow['category'] } : x
                              ),
                            })
                          }
                          className="w-full p-1.5 rounded border border-slate-200 bg-white"
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          value={el.principleCode}
                          onChange={(e) =>
                            onChangeWorksheet({
                              ...worksheet,
                              elements: worksheet.elements.map((x) =>
                                x.id === el.id ? { ...x, principleCode: e.target.value } : x
                              ),
                            })
                          }
                          className="w-full text-center font-semibold p-1.5 rounded border border-slate-200 text-blue-700"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          value={el.element}
                          onChange={(e) =>
                            onChangeWorksheet({
                              ...worksheet,
                              elements: worksheet.elements.map((x) =>
                                x.id === el.id ? { ...x, element: e.target.value } : x
                              ),
                            })
                          }
                          className="w-full font-medium p-1.5 rounded border border-slate-200"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          value={el.spec}
                          onChange={(e) =>
                            onChangeWorksheet({
                              ...worksheet,
                              elements: worksheet.elements.map((x) => (x.id === el.id ? { ...x, spec: e.target.value } : x)),
                            })
                          }
                          placeholder="예: 단차 1.2m × 5단, 목재 루버 간격 150mm"
                          className="w-full p-1.5 rounded border border-slate-200"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          onClick={() =>
                            onChangeWorksheet({
                              ...worksheet,
                              elements: worksheet.elements.filter((x) => x.id !== el.id),
                            })
                          }
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'guide7' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(data.concept7.c || []).map((sec, i) => (
            <div key={i} className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] p-4 shadow-xs">
              <h3 className="font-bold text-sm text-slate-900 pb-2 border-b border-slate-100">{sec.t}</h3>
              <div className="mt-3 space-y-2.5">
                {(sec.c || []).map((st, j) => (
                  <div key={j} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-semibold text-xs text-blue-900">{st.t}</div>
                    {st.d && (
                      <ul className="mt-1 space-y-0.5 text-xs text-slate-600 list-disc pl-4">
                        {(Array.isArray(st.d) ? st.d : [st.d]).map((line, k) => (
                          <li key={k}>{line}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'types6' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {(data.conceptTypes6.c || []).map((ct, i) => (
            <div key={i} className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] p-4 shadow-xs">
              <h3 className="font-bold text-sm text-slate-900">{ct.t}</h3>
              {ct.d && (
                <p className="text-xs text-blue-700 mt-1">
                  {Array.isArray(ct.d) ? ct.d.join(' · ') : ct.d}
                </p>
              )}
              <div className="mt-3 space-y-2">
                {(ct.c || []).map((g, j) => (
                  <div key={j} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="font-semibold text-xs text-slate-800">{g.t}</div>
                    {g.d && (
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        {Array.isArray(g.d) ? g.d.join(' · ') : g.d}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'derivation6' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {(data.designDerivation6.c || []).map((st, i) => (
            <div key={i} className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] p-4 shadow-xs">
              <h3 className="font-bold text-sm text-slate-900">{st.t}</h3>
              {st.d && (
                <ul className="mt-2 space-y-1 text-xs text-slate-600 list-disc pl-4">
                  {(Array.isArray(st.d) ? st.d : [st.d]).map((line, k) => (
                    <li key={k}>{line}</li>
                  ))}
                </ul>
              )}
              {(st.c || []).length > 0 && (
                <div className="mt-3 space-y-1.5">
                  {(st.c || []).map((sub, j) => (
                    <div key={j} className="p-2 rounded bg-slate-50 border border-slate-100 text-xs">
                      <span className="font-semibold text-slate-800">{sub.t}: </span>
                      <span className="text-slate-600">{Array.isArray(sub.d) ? sub.d.join(', ') : sub.d}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
