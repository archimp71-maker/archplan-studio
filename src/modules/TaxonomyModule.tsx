import React, { useMemo, useState } from 'react';
import { Search, Building2, ArrowRight, Scale, AlertTriangle, Shuffle } from 'lucide-react';
import { TaxonomyData } from '../types';

interface Props {
  data: TaxonomyData;
  onSelectModel: (midCode: string) => void;
}

export const TaxonomyModule: React.FC<Props> = ({ data, onSelectModel }) => {
  const [tab, setTab] = useState<'tree' | 'reverse' | 'threshold' | 'same'>('tree');
  const [query, setQuery] = useState('');
  const [majorFilter, setMajorFilter] = useState<string>('ALL');

  // Interactive area threshold checker state
  const [selectedThrIdx, setSelectedThrIdx] = useState<number>(0);
  const [testArea, setTestArea] = useState<number>(450);

  const filteredMajors = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.majors
      .filter((m) => majorFilter === 'ALL' || m.code === majorFilter)
      .map((m) => ({
        ...m,
        mids: m.mids
          .map((mid) => ({
            ...mid,
            subs: mid.subs.filter(
              (s) =>
                !q ||
                s.name.toLowerCase().includes(q) ||
                s.law.toLowerCase().includes(q) ||
                s.coreSpace.toLowerCase().includes(q) ||
                s.planningPoint.toLowerCase().includes(q) ||
                mid.name.toLowerCase().includes(q) ||
                mid.code.toLowerCase().includes(q)
            ),
          }))
          .filter((mid) => mid.subs.length > 0),
      }))
      .filter((m) => m.mids.length > 0);
  }, [data.majors, query, majorFilter]);

  const currentThr = data.areaThresholds[selectedThrIdx] || data.areaThresholds[0];
  const isExceeded = currentThr?.limitSqm != null && testArea >= currentThr.limitSqm;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-blue-600" />
            건축유형 · 법정용도 탐색기
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            대분류 {data.counts.majors} → 중분류 {data.counts.mids} → 소분류 {data.counts.subs}종 · 건축법 시행령 별표1 대응
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-lg text-xs font-medium">
          {[
            ['tree', '유형 분류표 (164종)'],
            ['threshold', '면적 기준 판별기'],
            ['reverse', '법정용도 → 유형 역방향'],
            ['same', '같은 종류·다른 용도'],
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

      {tab === 'tree' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="소분류명, 법정 용도, 핵심 공간 검색 (예: 데이터센터, 박물관, 오피스텔, 수장고)"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                onClick={() => setMajorFilter('ALL')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${majorFilter === 'ALL' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
              >
                전체
              </button>
              {data.majors.map((m) => (
                <button
                  key={m.code}
                  onClick={() => setMajorFilter(m.code)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${majorFilter === m.code ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                >
                  {m.code} {m.name.split(' ')[0]}
                </button>
              ))}
            </div>
          </div>

          {filteredMajors.map((major) => (
            <div key={major.code} className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] overflow-hidden shadow-xs">
              <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
                <h3 className="font-bold text-sm">
                  {major.code}. {major.name}
                </h3>
                <span className="text-xs text-slate-300">
                  {major.mids.length} 중분류 · {major.mids.reduce((a, b) => a + b.subs.length, 0)} 소분류
                </span>
              </div>
              <div className="divide-y divide-slate-200">
                {major.mids.map((mid) => (
                  <div key={mid.code} className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-xs font-bold">
                          {mid.code}
                        </span>
                        <span className="font-bold text-sm text-slate-800">{mid.name}</span>
                      </div>
                      <button
                        onClick={() => onSelectModel(mid.code)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white transition border border-blue-200"
                      >
                        스페이스 프로그램 열기
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-50 text-slate-600 text-left border-y border-slate-200">
                            <th className="py-2 px-2.5 w-1/4">소분류 (건축 종류)</th>
                            <th className="py-2 px-2.5 w-1/4">법정 용도 (별표1)</th>
                            <th className="py-2 px-2.5 w-1/4">핵심 공간</th>
                            <th className="py-2 px-2.5 w-1/4">계획 포인트</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {mid.subs.map((sub, i) => (
                            <tr key={i} className="hover:bg-slate-50/70">
                              <td className="py-2 px-2.5 font-semibold text-slate-800">{sub.name}</td>
                              <td className="py-2 px-2.5 text-blue-700">{sub.law}</td>
                              <td className="py-2 px-2.5 text-slate-600">{sub.coreSpace}</td>
                              <td className="py-2 px-2.5 text-slate-600">{sub.planningPoint}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'threshold' && (
        <div className="space-y-4">
          <div className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] p-5 shadow-xs space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Scale className="w-4 h-4 text-blue-600" />
              실시간 근린생활시설 ↔ 본 용도 면적 판별기
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">건축 종류 선택</label>
                <select
                  value={selectedThrIdx}
                  onChange={(e) => setSelectedThrIdx(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  {data.areaThresholds.map((t, idx) => (
                    <option key={idx} value={idx}>
                      {t.buildingType} ({t.criterion})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  동일 건축물 내 해당 용도 바닥면적 합계 (㎡)
                </label>
                <input
                  type="number"
                  min={0}
                  step={10}
                  value={testArea}
                  onChange={(e) => setTestArea(Math.max(0, Number(e.target.value)))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div
                className={`p-3 rounded-lg border ${
                  isExceeded
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                }`}
              >
                <div className="text-[11px] font-semibold">판정 결과 (참고용)</div>
                <div className="text-base font-bold mt-0.5">
                  {isExceeded ? currentThr.exceededUse : currentThr.neighborhoodUse}
                </div>
                <div className="text-[11px] opacity-80">기준: {currentThr.criterion}</div>
              </div>
            </div>
            <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50/70 border border-amber-200 rounded-lg p-3">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                바닥면적 합계 산정 예외(무도학원·배출시설 등)가 존재하며 별표1은 수시 개정되므로 인허가 전 반드시 현행 「건축법 시행령」 별표1 원문을 확인하세요.
              </span>
            </div>
          </div>

          <div className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] overflow-hidden shadow-xs">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-600 text-left border-b border-slate-200">
                  <th className="py-2.5 px-3">건축 종류</th>
                  <th className="py-2.5 px-3">근린생활시설</th>
                  <th className="py-2.5 px-3">면적 기준</th>
                  <th className="py-2.5 px-3">기준 초과 시 본 용도</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.areaThresholds.map((t, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-semibold text-slate-800">{t.buildingType}</td>
                    <td className="py-2.5 px-3 text-emerald-700 font-medium">{t.neighborhoodUse}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-700">{t.criterion}</td>
                    <td className="py-2.5 px-3 text-amber-800 font-semibold">{t.exceededUse}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'reverse' && (
        <div className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] overflow-hidden shadow-xs">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 text-left border-b border-slate-200">
                <th className="py-2.5 px-3">시설군 (9개)</th>
                <th className="py-2.5 px-3">별표1 법정 용도 (30개)</th>
                <th className="py-2.5 px-3">대응 건축유형 중분류 코드</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.reverseMap.map((r, i) => (
                <tr key={i} className="hover:bg-slate-50">
                  <td className="py-2 px-3 font-semibold text-slate-700">{r.facilityGroup}</td>
                  <td className="py-2 px-3 font-bold text-slate-900">{r.legalUse}</td>
                  <td className="py-2 px-3 text-blue-700 font-medium">{r.typeCodes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'same' && (
        <div className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] p-4 shadow-xs space-y-3">
          <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Shuffle className="w-4 h-4 text-blue-600" />
            같은 건축 종류인데 법정 용도가 갈리는 주요 사례
          </div>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 text-left border-y border-slate-200">
                <th className="py-2.5 px-3">건축 종류</th>
                <th className="py-2.5 px-3">갈리는 기준</th>
                <th className="py-2.5 px-3">법정 용도 결과</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.sameTypeDiffLaw.map((s, i) => (
                <tr key={i} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-bold text-slate-900">{s.buildingType}</td>
                  <td className="py-2.5 px-3 text-slate-600">{s.criterion}</td>
                  <td className="py-2.5 px-3 text-blue-700 font-medium">{s.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
