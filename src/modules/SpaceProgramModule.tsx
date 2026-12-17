import React, { useMemo, useState } from 'react';
import {
  Calculator,
  Plus,
  Trash2,
  RotateCcw,
  Scaling,
  AlertTriangle,
  CheckCircle2,
  Scale,
  Users,
  BookMarked,
} from 'lucide-react';
import regulationsJson from '../data/regulations.json';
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
  briefTargetGrossArea?: number | null;
  resetLabel?: string;
}

const ZONE_META: Record<ZoneCode, { label: string; color: string; badge: string }> = {
  Z1: { label: 'Z1 핵심', color: 'bg-blue-600', badge: 'bg-blue-100 text-blue-800' },
  Z2: { label: 'Z2 공용·진입', color: 'bg-amber-500', badge: 'bg-amber-100 text-amber-800' },
  Z3: { label: 'Z3 지원', color: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-800' },
  Z4: { label: 'Z4 관리', color: 'bg-violet-500', badge: 'bg-violet-100 text-violet-800' },
  Z5: { label: 'Z5 서비스·설비', color: 'bg-slate-500', badge: 'bg-slate-200 text-slate-800' },
};

const { zoningDistricts, parkingStandards, occupancyAreaRules } = regulationsJson;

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
  briefTargetGrossArea,
  resetLabel,
}) => {
  const model: ProgramModel =
    programsData.models.find((m) => m.code === selectedModelCode) || programsData.models[0];

  const [targetGross, setTargetGross] = useState<string>('');
  const [scaleNotice, setScaleNotice] = useState<string>('');
  const [selectedOccId, setSelectedOccId] = useState<string>(occupancyAreaRules[0].id);
  const [occPersonsInput, setOccPersonsInput] = useState<number>(occupancyAreaRules[0].defaultPersons);
  const [showLawTable, setShowLawTable] = useState<boolean>(false);

  const selectedDistrict =
    zoningDistricts.find((d) => d.id === site.zoningDistrictId) || zoningDistricts[3]; // default 제2종 일반주거
  const selectedParking =
    parkingStandards.find((p) => p.id === site.parkingStandardId) ||
    parkingStandards.find((p) => p.majorCodes.includes(model.majorCode)) ||
    parkingStandards[1];

  const totals = useMemo(() => {
    const byZone: Record<ZoneCode, number> = { Z1: 0, Z2: 0, Z3: 0, Z4: 0, Z5: 0 };
    let totalPersons = 0;
    let legalViolations = 0;

    rooms.forEach((r) => {
      const unitA =
        r.calcMode === 'per_person' && r.persons != null && r.sqmPerPerson != null
          ? r.persons * r.sqmPerPerson
          : r.unitArea;
      byZone[r.zone] = (byZone[r.zone] || 0) + r.qty * unitA;
      if (r.calcMode === 'per_person' && r.persons) {
        totalPersons += r.qty * r.persons;
      }
      if (
        r.calcMode === 'per_person' &&
        r.legalMinSqmPerPerson != null &&
        r.sqmPerPerson != null &&
        r.sqmPerPerson < r.legalMinSqmPerPerson
      ) {
        legalViolations += 1;
      }
    });

    const net = Object.values(byZone).reduce((a, b) => a + b, 0);
    const gross = Math.round(net * grossingFactor);
    const core = Math.max(0, gross - net);
    const maxBcrArea = (site.siteArea * site.bcrLimit) / 100;
    const maxFarArea = (site.siteArea * site.farLimit) / 100;
    const avgFloorArea = site.floorsAbove > 0 ? gross / site.floorsAbove : gross;
    const reqParking = site.parkingPerSqm > 0 ? Math.ceil(gross / site.parkingPerSqm) : 0;
    return {
      byZone,
      net,
      core,
      gross,
      maxBcrArea,
      maxFarArea,
      avgFloorArea,
      reqParking,
      totalPersons,
      legalViolations,
    };
  }, [rooms, grossingFactor, site]);

  // Dynamic building law checklist based on site, gross area, and district
  const legalChecks = useMemo(() => {
    const list: { title: string; status: 'required' | 'check'; desc: string }[] = [];
    if (site.siteArea >= 200) {
      list.push({
        title: '조경면적 의무 (건축법 제42조)',
        status: 'required',
        desc: `대지 200㎡ 이상 → 지자체 조례 기준(통상 대지의 5~15%, 약 ${Math.round(site.siteArea * 0.1).toLocaleString()}㎡ 내외) 확보 필요`,
      });
    }
    if (selectedDistrict.group === '주거지역') {
      list.push({
        title: '정북방향 일조권 사선제한 (건축법 제61조)',
        status: 'required',
        desc: '전용·일반주거지역: 높이 10m 이하 정북 인접대지경계선 1.5m 이상, 10m 초과 시 높이의 1/2 이상 이격 (2023 개정 기준 확인)',
      });
    }
    if (totals.gross >= 5000 && ['B', 'C', 'D', 'F', 'J', 'M'].includes(model.majorCode)) {
      list.push({
        title: '공개공지 확보 (건축법 제43조)',
        status: 'required',
        desc: '문화·판매·업무·숙박 등 바닥면적 합계 5,000㎡ 이상 → 대지면적의 10% 이하 범위에서 조례 기준 확보',
      });
    }
    if (site.floorsAbove >= 3 || totals.gross >= 1000) {
      list.push({
        title: '직통계단·피난·방화구획 (건축법 시행령 제34·46조)',
        status: 'check',
        desc: '보행거리 30m(내화·스프링클러 완화 시 50m) 이내 직통계단, 3층 이상·1,000㎡마다 방화구획 검토',
      });
    }
    list.push({
      title: '장애인 편의시설 (장애인등편의법)',
      status: 'check',
      desc: '주출입구 접근로(기울기 1/12~1/18 이하), 유효폭, 장애인 화장실·주차구역(부설주차장의 2~4%) 확보',
    });
    return list;
  }, [site, selectedDistrict, totals.gross, model.majorCode]);

  const handleDistrictChange = (districtId: string) => {
    const d = zoningDistricts.find((x) => x.id === districtId);
    if (!d) return;
    onChangeSite({
      ...site,
      zoningDistrictId: d.id,
      bcrLimit: d.bcrMax,
      farLimit: d.typicalFar,
    });
  };

  const handleParkingStdChange = (parkingId: string) => {
    const p = parkingStandards.find((x) => x.id === parkingId);
    if (!p) return;
    onChangeSite({
      ...site,
      parkingStandardId: p.id,
      parkingPerSqm: p.sqmPerSpace,
    });
  };

  const scaleRoomsTo = (targetArea: number, sourceLabel?: string) => {
    if (!targetArea || targetArea <= 0 || totals.gross <= 0) return;
    const ratio = targetArea / totals.gross;
    const scaled = rooms.map((r) => {
      if (r.calcMode === 'per_person' && r.persons != null && r.sqmPerPerson != null) {
        const newPersons = Math.max(1, Math.round(r.persons * ratio));
        return {
          ...r,
          persons: newPersons,
          unitArea: Math.round(newPersons * r.sqmPerPerson * 10) / 10,
        };
      }
      return {
        ...r,
        unitArea: Math.max(1, Math.round(r.unitArea * ratio * 10) / 10),
      };
    });
    onChangeRooms(scaled);
    setTargetGross('');
    setScaleNotice(
      `${sourceLabel || '목표 연면적'} ${Math.round(targetArea).toLocaleString()}㎡ 기준으로 전 실 면적을 ×${ratio.toFixed(2)} 비례 조정했습니다.`
    );
  };

  const handleScaleToTarget = () => {
    const t = Number(targetGross);
    scaleRoomsTo(t, '입력 목표 연면적');
  };

  const canApplyTargetGross = Number(targetGross) >= 10 && totals.gross > 0;
  const showBriefTargetBtn =
    mode === 'practice' &&
    typeof briefTargetGrossArea === 'number' &&
    briefTargetGrossArea >= 30 &&
    totals.gross > 0 &&
    Math.abs(totals.gross - briefTargetGrossArea) / briefTargetGrossArea > 0.02;

  const addOccupancyRoom = () => {
    const rule = occupancyAreaRules.find((x) => x.id === selectedOccId) || occupancyAreaRules[0];
    const persons = Math.max(1, occPersonsInput || rule.defaultPersons);
    const z = (['Z1', 'Z2', 'Z3', 'Z4', 'Z5'].includes(rule.zone) ? rule.zone : 'Z1') as ZoneCode;
    const unitA = Math.round(persons * rule.sqmPerPerson * 10) / 10;
    onChangeRooms([
      {
        id: 'occ_' + Date.now(),
        zone: z,
        zoneLabel: ZONE_META[z].label,
        name: rule.name,
        qty: 1,
        unitArea: unitA,
        calcMode: 'per_person',
        persons,
        sqmPerPerson: rule.sqmPerPerson,
        legalMinSqmPerPerson: rule.isLegal ? rule.sqmPerPerson : undefined,
        lawRef: rule.lawRef,
        note: rule.lawRef,
      },
      ...rooms,
    ]);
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
        calcMode: 'fixed',
        note: '사용자 추가',
      },
    ]);
  };

  const updateRoom = (id: string, patch: Partial<RoomItem>) => {
    onChangeRooms(
      rooms.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        if (next.calcMode === 'per_person') {
          const p = next.persons ?? 10;
          const sp = next.sqmPerPerson ?? 2.5;
          next.persons = p;
          next.sqmPerPerson = sp;
          next.unitArea = Math.round(p * sp * 10) / 10;
        }
        return next;
      })
    );
  };

  const removeRoom = (id: string) => {
    if (rooms.length <= 1) {
      setScaleNotice('도면·매스 생성을 위해 최소 1개 이상의 실은 유지되어야 합니다.');
      return;
    }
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
              스페이스 프로그램 {mode === 'practice' ? '실시간 계산기 (법규 · 인원기준 연동)' : '표준 모델 (51종)'}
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
              onClick={() => {
                onResetModel();
                setScaleNotice(`${resetLabel || '표준 모델'} 기준으로 스페이스 프로그램을 복원했습니다.`);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
              title="현재 지침/표준 모델 기준으로 실 목록 복원"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {resetLabel || '표준 복원'}
            </button>
          </div>
        </div>
        <div className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-lg border border-slate-100">
          <strong className="text-slate-700">적용 소분류:</strong> {model.applicableSubs}
        </div>
        {scaleNotice && (
          <div className="text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg flex items-center justify-between gap-2">
            <span>{scaleNotice}</span>
            <button onClick={() => setScaleNotice('')} className="text-emerald-700 hover:underline text-[11px]">
              닫기
            </button>
          </div>
        )}
      </div>

      {/* Building Regulations & Feasibility Panel (Visible in both Study & Practice, editable in Practice) */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Scale className="w-4 h-4 text-blue-600" />
            건축 법규 규정 연동 (국토계획법 건폐율·용적률 · 주차장법 부설주차장)
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {showBriefTargetBtn && briefTargetGrossArea && (
              <button
                onClick={() => scaleRoomsTo(briefTargetGrossArea, '요구서 목표 연면적')}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                title="요구서에서 추출된 목표 연면적에 맞춰 모든 실 면적을 비례 조정"
              >
                <Scaling className="w-3.5 h-3.5" />
                요구서 목표({Math.round(briefTargetGrossArea).toLocaleString()}㎡) 맞추기
              </button>
            )}
            {mode === 'practice' && (
              <>
                <input
                  type="number"
                  min={10}
                  placeholder={briefTargetGrossArea ? `예: ${Math.round(briefTargetGrossArea)}` : '목표 연면적(㎡)'}
                  value={targetGross}
                  onChange={(e) => setTargetGross(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && canApplyTargetGross) handleScaleToTarget();
                  }}
                  className="w-36 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 font-mono"
                />
                <button
                  onClick={handleScaleToTarget}
                  disabled={!canApplyTargetGross}
                  title={canApplyTargetGross ? '입력한 목표 연면적에 맞춰 전 실 비례 스케일' : '목표 연면적(10㎡ 이상)을 먼저 입력하세요'}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Scaling className="w-3.5 h-3.5" />
                  비율 스케일 적용
                </button>
              </>
            )}
          </div>
        </div>

        {/* Legal Presets: Zoning District + Parking Standard */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-lg bg-blue-50/60 border border-blue-200/80">
          <div>
            <label className="block text-[11px] font-bold text-blue-900 mb-1">
              용도지역 선택 → 건폐율·용적률 자동 반영 (국토계획법 시행령 제84·85조)
            </label>
            <select
              value={selectedDistrict.id}
              onChange={(e) => handleDistrictChange(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-blue-300 bg-white text-slate-800"
            >
              {['주거지역', '상업지역', '공업지역', '녹지지역', '관리지역', '비도시'].map((grp) => (
                <optgroup key={grp} label={grp}>
                  {zoningDistricts
                    .filter((d) => d.group === grp)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} (건폐 {d.bcrMax}% 이하 / 용적 {d.farMin}~{d.farMax}%)
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            <div className="text-[11px] text-blue-800 mt-1">
              법정 상한: 건폐율 {selectedDistrict.bcrMax}% · 용적률 {selectedDistrict.farMin}~{selectedDistrict.farMax}% ({selectedDistrict.law})
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-blue-900 mb-1">
              부설주차장 법정 기준 선택 (주차장법 시행령 별표1)
            </label>
            <select
              value={selectedParking.id}
              onChange={(e) => handleParkingStdChange(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-blue-300 bg-white text-slate-800"
            >
              {parkingStandards.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} — {p.sqmPerSpace}㎡당 1대
                </option>
              ))}
            </select>
            <div className="text-[11px] text-blue-800 mt-1">
              근거: {selectedParking.law} · {selectedParking.rule}
            </div>
          </div>
        </div>

        {/* Numeric Site Inputs */}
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
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">적용 건폐율 (%)</label>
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
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">적용 용적률 (%)</label>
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

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[11px] text-slate-500">계획 순면적 / 연면적</div>
            <div className="text-base font-bold text-slate-900 font-mono">
              {Math.round(totals.net).toLocaleString()} / {totals.gross.toLocaleString()} ㎡
            </div>
            <div className="text-[11px] text-slate-500">
              그로싱 ×{grossingFactor.toFixed(2)} (효율 {totals.gross ? Math.round((totals.net / totals.gross) * 100) : 0}%)
            </div>
          </div>
          <div className={`p-3 rounded-lg border ${isOverFar ? 'bg-rose-50 border-rose-300' : 'bg-emerald-50 border-emerald-200'}`}>
            <div className="text-[11px] text-slate-600 flex items-center gap-1">
              {isOverFar ? <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
              허용 연면적 (용적률 {site.farLimit}%)
            </div>
            <div className={`text-base font-bold font-mono ${isOverFar ? 'text-rose-700' : 'text-emerald-800'}`}>
              {Math.round(totals.maxFarArea).toLocaleString()} ㎡ ({farRatio.toFixed(1)}%)
            </div>
            <div className="text-[11px] text-slate-500">{isOverFar ? '용적률 초과 — 규모 축소·상향 검토' : '법정 용적률 범위 내'}</div>
          </div>
          <div className={`p-3 rounded-lg border ${isOverBcr ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200'}`}>
            <div className="text-[11px] text-slate-500">평균 층면적 / 허용 건축면적 ({site.bcrLimit}%)</div>
            <div className={`text-base font-bold font-mono ${isOverBcr ? 'text-amber-800' : 'text-slate-900'}`}>
              {Math.round(totals.avgFloorArea).toLocaleString()} / {Math.round(totals.maxBcrArea).toLocaleString()} ㎡
            </div>
            <div className="text-[11px] text-slate-500">{isOverBcr ? '건폐율 초과 — 층수 상향 검토' : '건폐율 범위 내'}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[11px] text-slate-500">법정 부설주차대수 ({site.parkingPerSqm}㎡/대)</div>
            <div className="text-base font-bold text-slate-900 font-mono">
              {totals.reqParking.toLocaleString()} 대
            </div>
            <div className="text-[11px] text-slate-500">주차 소요면적 약 {(totals.reqParking * 32).toLocaleString()} ㎡</div>
          </div>
        </div>

        {/* Auto Building Law Checklist */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
          {legalChecks.map((lc, i) => (
            <div
              key={i}
              className={`p-2.5 rounded-lg border text-[11px] ${
                lc.status === 'required'
                  ? 'bg-amber-50/70 border-amber-200 text-amber-950'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <div className="font-bold">{lc.title}</div>
              <div className="mt-0.5 opacity-90">{lc.desc}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Occupancy-Based (사용인원 기반) Room Quick Adder & Legal Reference */}
      <div className="bg-white p-4 rounded-xl border border-indigo-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-bold text-indigo-950 flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-600" />
            사용인원 기반 법정·표준 면적 실 우선 반영
            {totals.totalPersons > 0 && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                인원 산정 실 합계: {totals.totalPersons.toLocaleString()}명
              </span>
            )}
            {totals.legalViolations > 0 && (
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> 법정 최소면적 미달 {totals.legalViolations}건
              </span>
            )}
          </div>
          <button
            onClick={() => setShowLawTable((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100"
          >
            <BookMarked className="w-3.5 h-3.5" />
            {showLawTable ? '인원 기준표 접기' : '인원당 법정·계획 기준표 보기 (16종)'}
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2.5 bg-indigo-50/50 p-3 rounded-lg border border-indigo-100">
          <div className="flex-1 min-w-[240px]">
            <label className="block text-[11px] font-semibold text-indigo-900 mb-1">
              인원 규정 실 선택 ([법정] = 법령 최소기준 우선 적용)
            </label>
            <select
              value={selectedOccId}
              onChange={(e) => {
                setSelectedOccId(e.target.value);
                const r = occupancyAreaRules.find((x) => x.id === e.target.value);
                if (r) setOccPersonsInput(r.defaultPersons);
              }}
              className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-indigo-300 bg-white"
            >
              {occupancyAreaRules.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.isLegal ? '[법정 최소] ' : '[계획 기준] '}
                  {r.name} — {r.sqmPerPerson}㎡/인 ({r.lawRef.split('(')[0].trim()})
                </option>
              ))}
            </select>
          </div>
          <div className="w-28">
            <label className="block text-[11px] font-semibold text-indigo-900 mb-1">사용인원 (명/석)</label>
            <input
              type="number"
              min={1}
              value={occPersonsInput}
              onChange={(e) => setOccPersonsInput(Math.max(1, Number(e.target.value)))}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-indigo-300 bg-white"
            />
          </div>
          <button
            onClick={addOccupancyRoom}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            인원 기준 실 추가
          </button>
        </div>

        {showLawTable && (
          <div className="overflow-x-auto border border-indigo-100 rounded-lg">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-indigo-50 text-indigo-950 text-left border-b border-indigo-100">
                  <th className="py-2 px-2.5">구분</th>
                  <th className="py-2 px-2.5">실명</th>
                  <th className="py-2 px-2.5 text-right">1인당 면적</th>
                  <th className="py-2 px-2.5">법령 · 기준 근거</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {occupancyAreaRules.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-1.5 px-2.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          r.isLegal ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {r.isLegal ? '법정 최소' : '계획 기준'}
                      </span>
                    </td>
                    <td className="py-1.5 px-2.5 font-semibold text-slate-800">{r.name}</td>
                    <td className="py-1.5 px-2.5 text-right font-mono font-bold text-indigo-700">{r.sqmPerPerson} ㎡/인</td>
                    <td className="py-1.5 px-2.5 text-slate-600">{r.lawRef}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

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
      <div className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="text-sm font-bold text-slate-800">실별 스페이스 프로그램 표 (인원×원단위 / 고정 전환 가능)</div>
          <button
            onClick={addRoom}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            고정 실 추가
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 text-left border-b border-slate-200">
                <th className="py-2.5 px-2.5 w-28">존</th>
                <th className="py-2.5 px-2.5">실명</th>
                <th className="py-2.5 px-2 w-24">산정 방식</th>
                <th className="py-2.5 px-2 w-36 text-right">인원 × ㎡/인 (또는 실당)</th>
                <th className="py-2.5 px-2 w-16 text-right">실 수</th>
                <th className="py-2.5 px-2.5 w-24 text-right">소계 (㎡)</th>
                <th className="py-2.5 px-2.5">법령 · 산정 근거</th>
                <th className="py-2.5 px-2 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rooms.map((r) => {
                const isPerPerson = r.calcMode === 'per_person';
                const effectiveUnit =
                  isPerPerson && r.persons != null && r.sqmPerPerson != null
                    ? r.persons * r.sqmPerPerson
                    : r.unitArea;
                const isBelowLegal =
                  isPerPerson &&
                  r.legalMinSqmPerPerson != null &&
                  r.sqmPerPerson != null &&
                  r.sqmPerPerson < r.legalMinSqmPerPerson;

                return (
                  <tr key={r.id} className={`hover:bg-slate-50/70 ${isBelowLegal ? 'bg-rose-50/60' : ''}`}>
                    <td className="py-2 px-2.5">
                      <select
                        value={r.zone}
                        onChange={(e) => {
                          const z = e.target.value as ZoneCode;
                          updateRoom(r.id, { zone: z, zoneLabel: ZONE_META[z].label });
                        }}
                        className="px-1.5 py-1 rounded border border-slate-200 bg-white text-xs font-semibold"
                      >
                        {(['Z1', 'Z2', 'Z3', 'Z4', 'Z5'] as ZoneCode[]).map((z) => (
                          <option key={z} value={z}>{ZONE_META[z].label}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-2.5">
                      <input
                        type="text"
                        value={r.name}
                        onChange={(e) => updateRoom(r.id, { name: e.target.value })}
                        className="w-full px-2 py-1 rounded border border-slate-200 focus:border-blue-400 focus:outline-none font-medium"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <select
                        value={r.calcMode || 'fixed'}
                        onChange={(e) => {
                          const cm = e.target.value as 'fixed' | 'per_person';
                          if (cm === 'per_person') {
                            const sp = r.sqmPerPerson || 2.5;
                            const p = r.persons || Math.max(1, Math.round(r.unitArea / sp));
                            updateRoom(r.id, { calcMode: 'per_person', persons: p, sqmPerPerson: sp });
                          } else {
                            updateRoom(r.id, { calcMode: 'fixed' });
                          }
                        }}
                        className={`px-1.5 py-1 rounded border text-[11px] font-semibold ${
                          isPerPerson
                            ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <option value="fixed">고정 면적</option>
                        <option value="per_person">인원 기준</option>
                      </select>
                    </td>
                    <td className="py-2 px-2 text-right font-mono">
                      {isPerPerson ? (
                        <div className="flex items-center justify-end gap-1">
                          <input
                            type="number"
                            min={1}
                            value={r.persons ?? 10}
                            onChange={(e) => updateRoom(r.id, { persons: Math.max(1, Number(e.target.value)) })}
                            title="사용인원(명/석)"
                            className="w-14 text-right px-1 py-1 rounded border border-indigo-300 bg-white"
                          />
                          <span className="text-slate-400">×</span>
                          <input
                            type="number"
                            min={0.5}
                            step={0.1}
                            value={r.sqmPerPerson ?? 2.5}
                            onChange={(e) => updateRoom(r.id, { sqmPerPerson: Math.max(0.1, Number(e.target.value)) })}
                            title="1인당 면적(㎡/인)"
                            className={`w-14 text-right px-1 py-1 rounded border ${
                              isBelowLegal ? 'border-rose-500 bg-rose-50 text-rose-700 font-bold' : 'border-indigo-300 bg-white'
                            }`}
                          />
                        </div>
                      ) : (
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={r.unitArea}
                          onChange={(e) => updateRoom(r.id, { unitArea: Math.max(0, Number(e.target.value)) })}
                          className="w-20 text-right px-1.5 py-1 rounded border border-slate-200 font-mono"
                        />
                      )}
                    </td>
                    <td className="py-2 px-2 text-right font-mono">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={r.qty}
                        onChange={(e) => updateRoom(r.id, { qty: Math.max(0, Number(e.target.value)) })}
                        className="w-14 text-right px-1.5 py-1 rounded border border-slate-200 font-mono"
                      />
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-800">
                      {Math.round(r.qty * effectiveUnit).toLocaleString()}
                    </td>
                    <td className="py-2 px-2.5 text-slate-600">
                      <div className="space-y-0.5">
                        <input
                          type="text"
                          value={r.note}
                          onChange={(e) => updateRoom(r.id, { note: e.target.value })}
                          className="w-full px-2 py-1 rounded border border-slate-200 focus:border-blue-400 focus:outline-none text-xs"
                        />
                        {isBelowLegal && (
                          <div className="text-[10px] font-bold text-rose-600">
                            ⚠ 법정 최소 기준({r.legalMinSqmPerPerson}㎡/인) 미달
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-center">
                      <button
                        onClick={() => removeRoom(r.id)}
                        disabled={rooms.length <= 1}
                        className="text-slate-400 hover:text-rose-600 p-1 disabled:opacity-30 disabled:cursor-not-allowed"
                        title={rooms.length <= 1 ? '최소 1개 실은 유지되어야 합니다' : '행 삭제'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-slate-50 font-bold border-t-2 border-slate-200">
                <td className="py-2.5 px-3" colSpan={5}>순면적 합계 (Net Area)</td>
                <td className="py-2.5 px-2.5 text-right font-mono">{Math.round(totals.net).toLocaleString()}</td>
                <td className="py-2.5 px-2.5 text-slate-500 font-normal" colSpan={2}>실별 전용 면적 합</td>
              </tr>
              <tr className="bg-slate-50/50">
                <td className="py-2 px-3 font-medium" colSpan={5}>공용 · 코어 · 벽체 (그로싱 계수 ×{grossingFactor.toFixed(2)})</td>
                <td className="py-2 px-2.5 text-right font-mono font-semibold">{Math.round(totals.core).toLocaleString()}</td>
                <td className="py-2 px-2.5 text-slate-500" colSpan={2}>복도 · 계단 · EV · 벽체 · 샤프트</td>
              </tr>
              <tr className="bg-blue-50 font-bold text-blue-900 border-t border-blue-200">
                <td className="py-3 px-3" colSpan={5}>계획 연면적 (Gross Area)</td>
                <td className="py-3 px-2.5 text-right font-mono text-sm">{totals.gross.toLocaleString()} ㎡</td>
                <td className="py-3 px-2.5 text-blue-700 font-normal" colSpan={2}>약 {(totals.gross / 3.3058).toFixed(0)} 평</td>
              </tr>
              <tr className="bg-slate-50 text-slate-600">
                <td className="py-2 px-3 font-semibold">Z6 외부 (별도)</td>
                <td className="py-2 px-3" colSpan={4}>{model.externalNote || '주차 및 옥외 공간'}</td>
                <td className="py-2 px-2.5 text-right font-mono">({Math.round(model.externalArea).toLocaleString()})</td>
                <td className="py-2 px-2.5" colSpan={2}>연면적 제외</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Subtype Variants */}
      {model.variants.length > 0 && (
        <div className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] overflow-hidden shadow-xs">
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
