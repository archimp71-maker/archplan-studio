import React, { useMemo, useState } from 'react';
import { Calculator, Plus, Trash2, RotateCcw, Scaling, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { AppMode, ProgramModel, ProgramsData, RoomItem, SiteParams, TaxonomyData, ZoneCode } from '../types';

interface Props {
  mode: AppMode;
  programsData: ProgramsData;
  taxonomyData: TaxonomyData;
  selectedModelCode: string;
  onSelectModel: (code: string) => void;
  rooms: RoomItem[];
  onChangeRooms: (rooms: RoomItem[]) => void;
  grossingFactor: number;
  onChangeGrossingFactor: (factor: number) => void;
  site: SiteParams;
  onChangeSite: (site: SiteParams) => void;
  onResetModel: () => void;
}

const ZONE_META: Record<ZoneCode, { label: string; color: string; badge: string }> = {
  Z1: { label: 'Z1 핵심', color: 'bg-blue-600', badge: 'bg-blue-100 text-blue-800' },
  Z2: { label: 'Z2 공용·진입', color: 'bg-amber-500', badge: 'bg-amber-100 text-amber-800' },
  Z3: { label: 'Z3 지원', color: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-800' },
  Z4: { label: 'Z4 관리', color: 'bg-violet-500', badge: 'bg-violet-100 text-violet-800' },
  Z5: { label: 'Z5 서비스·설비', color: 'bg-slate-500', badge: 'bg-slate-200 text-slate-800' },
};

export const SpaceProgramModule: React.FC<Props> = ({
  mode,
  programsData,
  taxonomyData,
  selectedModelCode,
  onSelectModel,
  rooms,
  onChangeRooms,
  grossingFactor,
  onChangeGrossingFactor,
  site,
  onChangeSite,
  onResetModel,
}) => {
  const model: ProgramModel =
    programsData.models.find((m) => m.code === selectedModelCode) || programsData.models[0];

  const [targetGross, setTargetGross] = useState<string>('');

  const totals = useMemo(() => {
    const byZone: Record<ZoneCode, number> = { Z1: 0, Z2: 0, Z3: 0, Z4: 0, Z5: 0 };
    rooms.forEach((r) => {
      byZone[r.zone] = (byZone[r.zone] || 0) + r.qty * r.unitArea;
    });
    const net = Object.values(byZone).reduce((a, b) => a + b, 0);
    const gross = Math.round(net * grossingFactor);
    const core = Math.max(0, gross - net);
    const maxBcrArea = (site.siteArea * site.bcrLimit) / 100;
    const maxFarArea = (site.siteArea * site.farLimit) / 100;
    const avgFloorArea = site.floorsAbove > 0 ? gross / site.floorsAbove : gross;
    const reqParking = site.parkingPerSqm > 0 ? Math.ceil(gross / site.parkingPerSqm) : 0;
    return { byZone, net, core, gross, maxBcrArea, maxFarArea, avgFloorArea, reqParking };
  }, [rooms, grossingFactor, site]);

  const handleScaleToTarget = () => {
    const t = Number(targetGross);
    if (!t || t <= 0 || totals.gross <= 0) return;
    const ratio = t / totals.gross;
    const scaled = rooms.map((r) => ({
      ...r,
      unitArea: Math.max(1, Math.round(r.unitArea * ratio * 10) / 10),
    }));
    onChangeRooms(scaled);
    setTargetGross('');
  };

  const addRoom = () => {
    onChangeRooms([
      ...rooms,
      {
        id: 'room_' + Date.now(),
        zone: 'Z3',
        zoneLabel: 'Z3 지원',
        name: '신규 실',
        qty: 1,
        unitArea: 30,
        note: '사용자 추가',
      },
    ]);
  };

  const updateRoom = (id: string, patch: Partial<RoomItem>) => {
    onChangeRooms(rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRoom = (id: string) => {
    onChangeRooms(rooms.filter((r) => r.id !== id));
  };

  const farRatio = totals.maxFarArea > 0 ? (totals.gross / totals.maxFarArea) * 100 : 0;
  const isOverFar = totals.maxFarArea > 0 && totals.gross > totals.maxFarArea;
  const isOverBcr = totals.maxBcrArea > 0 && totals.avgFloorArea > totals.maxBcrArea;

  return (
    <div className="space-y-5">
      {/* Header & model selector */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Calculator className="w-5 h-5 text-blue-600" />
              3. 스페이스 프로그램 {mode === 'practice' ? '실시간 계산기' : '표준 모델 (51종)'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{model.baseModel}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
              onClick={onResetModel}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
              title="표준 모델 초기값으로 복원"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              표준 복원
            </button>
          </div>
        </div>
        <div className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-lg border border-slate-100">
          <strong className="text-slate-700">적용 소분류:</strong> {model.applicableSubs}
        </div>
      </div>

      {/* Practice Mode: Site & Legal Feasibility Bar */}
      {mode === 'practice' && (
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-800">대지 · 법규 검토 및 목표 연면적 스케일링</div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={10}
                placeholder="목표 연면적(㎡)"
                value={targetGross}
                onChange={(e) => setTargetGross(e.target.value)}
                className="w-36 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 font-mono"
              />
              <button
                onClick={handleScaleToTarget}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
              >
                <Scaling className="w-3.5 h-3.5" />
                비율 스케일 적용
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">대지면적 (㎡)</label>
              <input
                type="number"
                min={1}
                value={site.siteArea}
                onChange={(e) => onChangeSite({ ...site, siteArea: Math.max(1, Number(e.target.value)) })}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">건폐율 한도 (%)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={site.bcrLimit}
                onChange={(e) => onChangeSite({ ...site, bcrLimit: Math.max(1, Number(e.target.value)) })}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">용적률 한도 (%)</label>
              <input
                type="number"
                min={1}
                max={1500}
                value={site.farLimit}
                onChange={(e) => onChangeSite({ ...site, farLimit: Math.max(1, Number(e.target.value)) })}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">지상 층수 (층)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={site.floorsAbove}
                onChange={(e) => onChangeSite({ ...site, floorsAbove: Math.max(1, Number(e.target.value)) })}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">주차 기준 (㎡/대)</label>
              <input
                type="number"
                min={10}
                value={site.parkingPerSqm}
                onChange={(e) => onChangeSite({ ...site, parkingPerSqm: Math.max(10, Number(e.target.value)) })}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">계획 순면적 / 연면적</div>
              <div className="text-base font-bold text-slate-900 font-mono">
                {Math.round(totals.net).toLocaleString()} / {totals.gross.toLocaleString()} ㎡
              </div>
              <div className="text-[11px] text-slate-500">그로싱 ×{grossingFactor.toFixed(2)} (효율 {totals.gross ? Math.round((totals.net / totals.gross) * 100) : 0}%)</div>
            </div>
            <div className={`p-3 rounded-lg border ${isOverFar ? 'bg-rose-50 border-rose-300' : 'bg-emerald-50 border-emerald-200'}`}>
              <div className="text-[11px] text-slate-600 flex items-center gap-1">
                {isOverFar ? <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                허용 연면적 (용적률)
              </div>
              <div className={`text-base font-bold font-mono ${isOverFar ? 'text-rose-700' : 'text-emerald-800'}`}>
                {Math.round(totals.maxFarArea).toLocaleString()} ㎡ ({farRatio.toFixed(1)}%)
              </div>
              <div className="text-[11px] text-slate-500">{isOverFar ? '용적률 초과 — 규모 축소 필요' : '법정 용적률 범위 내'}</div>
            </div>
            <div className={`p-3 rounded-lg border ${isOverBcr ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200'}`}>
              <div className="text-[11px] text-slate-500">평균 층면적 / 허용 건축면적</div>
              <div className={`text-base font-bold font-mono ${isOverBcr ? 'text-amber-800' : 'text-slate-900'}`}>
                {Math.round(totals.avgFloorArea).toLocaleString()} / {Math.round(totals.maxBcrArea).toLocaleString()} ㎡
              </div>
              <div className="text-[11px] text-slate-500">{isOverBcr ? '층수 상향 또는 건축면적 검토' : '건폐율 여유'}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">예상 법정 주차대수 (기준값)</div>
              <div className="text-base font-bold text-slate-900 font-mono">
                {totals.reqParking.toLocaleString()} 대
              </div>
              <div className="text-[11px] text-slate-500">주차면적 약 {(totals.reqParking * 32).toLocaleString()} ㎡</div>
            </div>
          </div>
        </div>
      )}

      {/* Zone Distribution Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-800">존별 면적 배분 (연면적 {totals.gross.toLocaleString()}㎡ 기준)</div>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 font-medium">그로싱 계수:</span>
            <input
              type="range"
              min={1.05}
              max={2.1}
              step={0.05}
              value={grossingFactor}
              onChange={(e) => onChangeGrossingFactor(Number(e.target.value))}
              className="w-28 accent-blue-600"
            />
            <span className="font-mono font-bold text-blue-700">×{grossingFactor.toFixed(2)}</span>
          </div>
        </div>
        <div className="h-5 rounded-full overflow-hidden flex bg-slate-100">
          {(['Z1', 'Z2', 'Z3', 'Z4', 'Z5'] as ZoneCode[]).map((z) => {
            const p = totals.gross > 0 ? (totals.byZone[z] / totals.gross) * 100 : 0;
            if (p <= 0) return null;
            return (
              <div
                key={z}
                className={`${ZONE_META[z].color} h-full transition-all`}
                style={{ width: `${p}%` }}
                title={`${ZONE_META[z].label}: ${Math.round(totals.byZone[z]).toLocaleString()}㎡ (${p.toFixed(1)}%)`}
              />
            );
          })}
          {totals.gross > 0 && (
            <div
              className="bg-slate-300 h-full transition-all"
              style={{ width: `${(totals.core / totals.gross) * 100}%` }}
              title={`공용·코어: ${Math.round(totals.core).toLocaleString()}㎡`}
            />
          )}
        </div>
        <div className="flex flex-wrap gap-3 text-xs">
          {(['Z1', 'Z2', 'Z3', 'Z4', 'Z5'] as ZoneCode[]).map((z) => {
            const p = totals.gross > 0 ? (totals.byZone[z] / totals.gross) * 100 : 0;
            return (
              <span key={z} className="inline-flex items-center gap-1.5 text-slate-700">
                <span className={`w-2.5 h-2.5 rounded-full ${ZONE_META[z].color}`} />
                {ZONE_META[z].label} <strong className="font-mono">{p.toFixed(1)}%</strong>
              </span>
            );
          })}
          <span className="inline-flex items-center gap-1.5 text-slate-700">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
            공용·코어 <strong className="font-mono">{totals.gross > 0 ? ((totals.core / totals.gross) * 100).toFixed(1) : '0.0'}%</strong>
          </span>
        </div>
      </div>

      {/* Room Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="text-sm font-bold text-slate-800">실별 스페이스 프로그램 표</div>
          {mode === 'practice' && (
            <button
              onClick={addRoom}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            >
              <Plus className="w-3.5 h-3.5" />
              실 추가
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 text-left border-b border-slate-200">
                <th className="py-2.5 px-3 w-32">존</th>
                <th className="py-2.5 px-3">실명</th>
                <th className="py-2.5 px-3 w-20 text-right">수량</th>
                <th className="py-2.5 px-3 w-24 text-right">실당 (㎡)</th>
                <th className="py-2.5 px-3 w-28 text-right">소계 (㎡)</th>
                <th className="py-2.5 px-3">산정 근거 · 비고</th>
                {mode === 'practice' && <th className="py-2.5 px-2 w-10"></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rooms.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="py-2 px-3">
                    {mode === 'practice' ? (
                      <select
                        value={r.zone}
                        onChange={(e) => {
                          const z = e.target.value as ZoneCode;
                          updateRoom(r.id, { zone: z, zoneLabel: ZONE_META[z].label });
                        }}
                        className="px-2 py-1 rounded border border-slate-200 bg-white text-xs font-semibold"
                      >
                        {(['Z1', 'Z2', 'Z3', 'Z4', 'Z5'] as ZoneCode[]).map((z) => (
                          <option key={z} value={z}>{ZONE_META[z].label}</option>
                        ))}
                      </select>
                    ) : (
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${ZONE_META[r.zone].badge}`}>
                        {r.zoneLabel}
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3">
                    {mode === 'practice' ? (
                      <input
                        type="text"
                        value={r.name}
                        onChange={(e) => updateRoom(r.id, { name: e.target.value })}
                        className="w-full px-2 py-1 rounded border border-slate-200 focus:border-blue-400 focus:outline-none font-medium"
                      />
                    ) : (
                      <span className="font-semibold text-slate-800">{r.name}</span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-right font-mono">
                    {mode === 'practice' ? (
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={r.qty}
                        onChange={(e) => updateRoom(r.id, { qty: Math.max(0, Number(e.target.value)) })}
                        className="w-16 text-right px-1.5 py-1 rounded border border-slate-200 font-mono"
                      />
                    ) : (
                      r.qty.toLocaleString()
                    )}
                  </td>
                  <td className="py-2 px-3 text-right font-mono">
                    {mode === 'practice' ? (
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={r.unitArea}
                        onChange={(e) => updateRoom(r.id, { unitArea: Math.max(0, Number(e.target.value)) })}
                        className="w-20 text-right px-1.5 py-1 rounded border border-slate-200 font-mono"
                      />
                    ) : (
                      r.unitArea.toLocaleString()
                    )}
                  </td>
                  <td className="py-2 px-3 text-right font-mono font-bold text-slate-800">
                    {Math.round(r.qty * r.unitArea).toLocaleString()}
                  </td>
                  <td className="py-2 px-3 text-slate-600">
                    {mode === 'practice' ? (
                      <input
                        type="text"
                        value={r.note}
                        onChange={(e) => updateRoom(r.id, { note: e.target.value })}
                        className="w-full px-2 py-1 rounded border border-slate-200 focus:border-blue-400 focus:outline-none text-xs"
                      />
                    ) : (
                      r.note
                    )}
                  </td>
                  {mode === 'practice' && (
                    <td className="py-2 px-2 text-center">
                      <button
                        onClick={() => removeRoom(r.id)}
                        className="text-slate-400 hover:text-rose-600 p-1"
                        title="행 삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              <tr className="bg-slate-50 font-bold border-t-2 border-slate-200">
                <td className="py-2.5 px-3" colSpan={4}>순면적 합계 (Net Area)</td>
                <td className="py-2.5 px-3 text-right font-mono">{Math.round(totals.net).toLocaleString()}</td>
                <td className="py-2.5 px-3 text-slate-500 font-normal" colSpan={mode === 'practice' ? 2 : 1}>실별 전용 면적 합</td>
              </tr>
              <tr className="bg-slate-50/50">
                <td className="py-2 px-3 font-medium" colSpan={4}>공용 · 코어 · 벽체 (그로싱 계수 ×{grossingFactor.toFixed(2)})</td>
                <td className="py-2 px-3 text-right font-mono font-semibold">{Math.round(totals.core).toLocaleString()}</td>
                <td className="py-2 px-3 text-slate-500" colSpan={mode === 'practice' ? 2 : 1}>복도 · 계단 · EV · 벽체 · 샤프트</td>
              </tr>
              <tr className="bg-blue-50 font-bold text-blue-900 border-t border-blue-200">
                <td className="py-3 px-3" colSpan={4}>계획 연면적 (Gross Area)</td>
                <td className="py-3 px-3 text-right font-mono text-sm">{totals.gross.toLocaleString()} ㎡</td>
                <td className="py-3 px-3 text-blue-700 font-normal" colSpan={mode === 'practice' ? 2 : 1}>
                  약 {(totals.gross / 3.3058).toFixed(0)} 평
                </td>
              </tr>
              <tr className="bg-slate-50 text-slate-600">
                <td className="py-2 px-3 font-semibold">Z6 외부 (별도)</td>
                <td className="py-2 px-3" colSpan={3}>{model.externalNote || '주차 및 옥외 공간'}</td>
                <td className="py-2 px-3 text-right font-mono">({Math.round(model.externalArea).toLocaleString()})</td>
                <td className="py-2 px-3" colSpan={mode === 'practice' ? 2 : 1}>연면적 제외</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Subtype Variants */}
      {model.variants.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-sm font-bold text-slate-800">
            소분류별 변형 가이드 ({model.variants.length}종)
          </div>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 text-left border-b border-slate-200">
                <th className="py-2 px-3 w-1/4">소분류</th>
                <th className="py-2 px-3 w-3/8">스페이스 프로그램 변화</th>
                <th className="py-2 px-3 w-3/8">조닝 변화</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {model.variants.map((v, i) => (
                <tr key={i} className="hover:bg-slate-50/70">
                  <td className="py-2 px-3 font-semibold text-slate-800">{v.sub}</td>
                  <td className="py-2 px-3 text-slate-600">{v.programChange}</td>
                  <td className="py-2 px-3 text-slate-600">{v.zoningChange}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
