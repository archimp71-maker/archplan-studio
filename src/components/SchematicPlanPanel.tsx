import React, { useMemo, useState } from 'react';
import { Download, Layers, Sun, Moon, Grid } from 'lucide-react';
import { MassingSettings, Point2D, RoomItem, SiteParams, ZoneCode } from '../types';
import { createRectParcel } from '../utils/cadastralVector';
import {
  DxfArrangeMode,
  exportSchematicPlanToDXF,
  FloorPlanData,
  generateSchematicPlan,
  PlanLayoutType,
} from '../utils/schematicPlan';

interface Props {
  projectName: string;
  parcel?: Point2D[];
  site: SiteParams;
  massing: MassingSettings;
  rooms: RoomItem[];
  layoutType?: PlanLayoutType;
  onChangeLayoutType?: (v: PlanLayoutType) => void;
  corridorWidth?: number;
  onChangeCorridorWidth?: (v: number) => void;
}

const ZONE_FILL_LIGHT: Record<ZoneCode, string> = {
  Z1: 'rgba(59, 130, 246, 0.14)',
  Z2: 'rgba(245, 158, 11, 0.16)',
  Z3: 'rgba(16, 185, 129, 0.14)',
  Z4: 'rgba(139, 92, 246, 0.14)',
  Z5: 'rgba(100, 116, 139, 0.16)',
};

const ZONE_FILL_CAD: Record<ZoneCode, string> = {
  Z1: 'rgba(59, 130, 246, 0.18)',
  Z2: 'rgba(245, 158, 11, 0.20)',
  Z3: 'rgba(16, 185, 129, 0.18)',
  Z4: 'rgba(167, 139, 250, 0.18)',
  Z5: 'rgba(148, 163, 184, 0.18)',
};

function downloadFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const SchematicPlanPanel: React.FC<Props> = ({
  projectName,
  parcel: rawParcel,
  site,
  massing,
  rooms,
  layoutType: propLayout,
  onChangeLayoutType,
  corridorWidth: propCorridor,
  onChangeCorridorWidth,
}) => {
  const [localLayout, setLocalLayout] = useState<PlanLayoutType>('double_loaded');
  const [localCorridor, setLocalCorridor] = useState<number>(2.4);
  const layoutType = propLayout ?? localLayout;
  const setLayoutType = (v: PlanLayoutType) => {
    setLocalLayout(v);
    onChangeLayoutType?.(v);
  };
  const corridorWidth = propCorridor ?? localCorridor;
  const setCorridorWidth = (v: number) => {
    setLocalCorridor(v);
    onChangeCorridorWidth?.(v);
  };
  const [dxfArrange, setDxfArrange] = useState<DxfArrangeMode>('side_by_side');
  const [selectedFloor, setSelectedFloor] = useState<number>(1);
  const [cadDark, setCadDark] = useState<boolean>(true);
  const [statusMsg, setStatusMsg] = useState<string>('');

  const parcel = useMemo(
    () => (rawParcel && rawParcel.length >= 3 ? rawParcel : createRectParcel(site.siteArea)),
    [rawParcel, site.siteArea]
  );

  const plan = useMemo(
    () => generateSchematicPlan(parcel, site, massing, rooms, layoutType, corridorWidth),
    [parcel, site, massing, rooms, layoutType, corridorWidth]
  );

  const activeFloor: FloorPlanData =
    plan.floors.find((f) => f.floorIndex === selectedFloor) || plan.floors[0];

  const minX = Math.min(...plan.parcel.map((p) => p.x)) - 3;
  const maxX = Math.max(...plan.parcel.map((p) => p.x)) + 3;
  const minY = Math.min(...plan.parcel.map((p) => p.y)) - 4;
  const maxY = Math.max(...plan.parcel.map((p) => p.y)) + 3;
  const vw = maxX - minX;
  const vh = maxY - minY;

  const safeName = (projectName || 'ArchPlan').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');

  const handleExportDxf = () => {
    const dxf = exportSchematicPlanToDXF(plan, dxfArrange);
    downloadFile(`${safeName}_단선계획평면.dxf`, dxf);
    setStatusMsg(
      `AutoCAD 단선 계획평면(.dxf) 저장 완료 — 전체 ${plan.floors.length}개 층 (${
        dxfArrange === 'side_by_side' ? '나란히 전개' : '층별 레이어 중첩'
      }), 미터(m) 단위`
    );
  };

  const handleExportSvg = () => {
    const el = document.getElementById('schematic-plan-svg');
    if (!el) return;
    downloadFile(
      `${safeName}_${activeFloor.floorLabel}_단선평면.svg`,
      '<?xml version="1.0" encoding="UTF-8"?>\n' + el.outerHTML,
      'image/svg+xml'
    );
    setStatusMsg(`${activeFloor.floorLabel} 단선 평면 SVG를 저장했습니다.`);
  };

  const bg = cadDark ? '#0f172a' : '#ffffff';
  const extStroke = cadDark ? '#f8fafc' : '#0f172a';
  const intStroke = cadDark ? '#94a3b8' : '#334155';
  const textFill = cadDark ? '#facc15' : '#0f172a';
  const subTextFill = cadDark ? '#cbd5e1' : '#475569';
  const zoneFill = cadDark ? ZONE_FILL_CAD : ZONE_FILL_LIGHT;

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Grid className="w-4 h-4 text-blue-600" />
              지적도 위 단선 계획평면 자동 생성 (AutoCAD DXF 출력)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              지적도 경계·이격선 내부에 스페이스 프로그램 실 면적과 코어·복도를 자동 구획해 표준 CAD 레이어(.dxf)로 저장합니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setCadDark((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
            >
              {cadDark ? <Sun className="w-3.5 h-3.5 text-amber-500" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
              {cadDark ? '백지 도면' : 'CAD 다크'}
            </button>
            <button
              onClick={handleExportSvg}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100"
            >
              <Download className="w-3.5 h-3.5" /> 현재 층 SVG
            </button>
            <button
              onClick={handleExportDxf}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" /> 전체 층 AutoCAD (.DXF) 저장
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-1">
          <div>
            <label className="block font-semibold text-slate-600 mb-1">평면 복도 · 코어 유형</label>
            <select
              value={layoutType}
              onChange={(e) => setLayoutType(e.target.value as PlanLayoutType)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="double_loaded">중복도형 (중앙 복도 + 양측 실 배치)</option>
              <option value="single_loaded">편복도형 (북측 복도 + 남향 전면 실 배치)</option>
              <option value="central_core">중앙코어형 (중앙 코어 + 외주부 실 배치)</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              복도 폭: <span className="font-mono text-blue-700">{corridorWidth.toFixed(1)} m</span>
            </label>
            <input
              type="range"
              min={1.8}
              max={4.0}
              step={0.2}
              value={corridorWidth}
              onChange={(e) => setCorridorWidth(Number(e.target.value))}
              className="w-full accent-blue-600 mt-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">DXF 다층 배치 방식</label>
            <select
              value={dxfArrange}
              onChange={(e) => setDxfArrange(e.target.value as DxfArrangeMode)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="side_by_side">1F 지적도 위 + 상층 옆으로 나란히 전개 (추천)</option>
              <option value="stacked_layers">지적도 위에 층별 레이어(1F_*, 2F_*)로 중첩</option>
            </select>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div className="text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 px-4 py-2.5 rounded-xl">
          {statusMsg}
        </div>
      )}

      {/* Floor Selector + CAD Viewport */}
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
        <div className="xl:col-span-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {plan.floors.map((fl) => (
                <button
                  key={fl.floorIndex}
                  onClick={() => setSelectedFloor(fl.floorIndex)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold border transition ${
                    activeFloor.floorIndex === fl.floorIndex
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {fl.floorLabel} ({fl.rooms.length}실)
                </button>
              ))}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              외곽: {activeFloor.footprint.w.toFixed(1)}m × {activeFloor.footprint.h.toFixed(1)}m ={' '}
              <strong>{Math.round(plan.footprintArea).toLocaleString()}㎡</strong> (대지 {Math.round(plan.parcelArea).toLocaleString()}㎡)
            </div>
          </div>

          <div className="rounded-xl overflow-hidden border border-slate-300" style={{ background: bg }}>
            <svg
              id="schematic-plan-svg"
              xmlns="http://www.w3.org/2000/svg"
              viewBox={`${minX.toFixed(2)} ${minY.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`}
              className="w-full h-[460px] block"
            >
              <rect x={minX} y={minY} width={vw} height={vh} fill={bg} />

              {/* Parcel Boundary */}
              <polygon
                points={plan.parcel.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                stroke="#3b82f6"
                strokeWidth={Math.max(0.14, vw * 0.004)}
              />

              {/* Setback Envelope */}
              <polygon
                points={plan.setback.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                stroke="#22c55e"
                strokeWidth={Math.max(0.1, vw * 0.003)}
                strokeDasharray={`${vw * 0.015} ${vw * 0.01}`}
              />

              {/* Corridors */}
              {activeFloor.corridors.map((c, i) => (
                <g key={i}>
                  <rect
                    x={c.x}
                    y={c.y}
                    width={c.w}
                    height={c.h}
                    fill={cadDark ? 'rgba(249, 115, 22, 0.14)' : 'rgba(249, 115, 22, 0.1)'}
                    stroke="#f97316"
                    strokeWidth={Math.max(0.08, vw * 0.0025)}
                  />
                  <text
                    x={c.x + c.w / 2}
                    y={c.y + c.h / 2}
                    fill="#f97316"
                    fontSize={Math.max(0.45, vw * 0.016)}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontWeight="700"
                  >
                    복도 ({corridorWidth.toFixed(1)}m)
                  </text>
                </g>
              ))}

              {/* Core + X Symbol */}
              <g>
                <rect
                  x={activeFloor.core.x}
                  y={activeFloor.core.y}
                  width={activeFloor.core.w}
                  height={activeFloor.core.h}
                  fill={cadDark ? 'rgba(249, 115, 22, 0.25)' : 'rgba(249, 115, 22, 0.18)'}
                  stroke="#ea580c"
                  strokeWidth={Math.max(0.1, vw * 0.003)}
                />
                <line
                  x1={activeFloor.core.x}
                  y1={activeFloor.core.y}
                  x2={activeFloor.core.x + activeFloor.core.w}
                  y2={activeFloor.core.y + activeFloor.core.h}
                  stroke="#ea580c"
                  strokeWidth={Math.max(0.06, vw * 0.002)}
                  opacity="0.6"
                />
                <line
                  x1={activeFloor.core.x + activeFloor.core.w}
                  y1={activeFloor.core.y}
                  x2={activeFloor.core.x}
                  y2={activeFloor.core.y + activeFloor.core.h}
                  stroke="#ea580c"
                  strokeWidth={Math.max(0.06, vw * 0.002)}
                  opacity="0.6"
                />
                <text
                  x={activeFloor.core.x + activeFloor.core.w / 2}
                  y={activeFloor.core.y + activeFloor.core.h / 2}
                  fill={cadDark ? '#fed7aa' : '#9a3412'}
                  fontSize={Math.max(0.5, vw * 0.018)}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontWeight="800"
                >
                  CORE
                </text>
              </g>

              {/* Rooms (Single-line partitions + door tick + text) */}
              {activeFloor.rooms.map((rm) => {
                const fs = Math.min(Math.max(0.42, vw * 0.016), Math.min(rm.w, rm.h) * 0.22);
                const doorLen = Math.min(0.9, Math.min(rm.w, rm.h) * 0.25);
                return (
                  <g key={rm.id}>
                    <rect
                      x={rm.x}
                      y={rm.y}
                      width={rm.w}
                      height={rm.h}
                      fill={zoneFill[rm.zone]}
                      stroke={intStroke}
                      strokeWidth={Math.max(0.08, vw * 0.0025)}
                    />
                    {rm.doorSide === 'bottom' && (
                      <line x1={rm.x + rm.w / 2} y1={rm.y + rm.h} x2={rm.x + rm.w / 2} y2={rm.y + rm.h - doorLen} stroke="#06b6d4" strokeWidth={Math.max(0.1, vw * 0.003)} />
                    )}
                    {rm.doorSide === 'top' && (
                      <line x1={rm.x + rm.w / 2} y1={rm.y} x2={rm.x + rm.w / 2} y2={rm.y + doorLen} stroke="#06b6d4" strokeWidth={Math.max(0.1, vw * 0.003)} />
                    )}
                    {rm.doorSide === 'left' && (
                      <line x1={rm.x} y1={rm.y + rm.h / 2} x2={rm.x + doorLen} y2={rm.y + rm.h / 2} stroke="#06b6d4" strokeWidth={Math.max(0.1, vw * 0.003)} />
                    )}
                    {rm.doorSide === 'right' && (
                      <line x1={rm.x + rm.w} y1={rm.y + rm.h / 2} x2={rm.x + rm.w - doorLen} y2={rm.y + rm.h / 2} stroke="#06b6d4" strokeWidth={Math.max(0.1, vw * 0.003)} />
                    )}
                    <text
                      x={rm.x + rm.w / 2}
                      y={rm.y + rm.h / 2 - fs * 0.4}
                      fill={textFill}
                      fontSize={fs}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontWeight="700"
                    >
                      {rm.name}
                    </text>
                    <text
                      x={rm.x + rm.w / 2}
                      y={rm.y + rm.h / 2 + fs * 0.85}
                      fill={subTextFill}
                      fontSize={fs * 0.82}
                      textAnchor="middle"
                      dominantBaseline="central"
                    >
                      {rm.drawnArea}㎡
                    </text>
                  </g>
                );
              })}

              {/* Exterior Single-Line Wall */}
              <rect
                x={activeFloor.footprint.x}
                y={activeFloor.footprint.y}
                width={activeFloor.footprint.w}
                height={activeFloor.footprint.h}
                fill="none"
                stroke={extStroke}
                strokeWidth={Math.max(0.16, vw * 0.005)}
              />

              {/* Dimension Header */}
              <text
                x={activeFloor.footprint.x}
                y={activeFloor.footprint.y - Math.max(0.8, vh * 0.025)}
                fill="#ef4444"
                fontSize={Math.max(0.6, vw * 0.022)}
                fontWeight="800"
              >
                {activeFloor.floorLabel} 단선 평면 ({activeFloor.footprint.w.toFixed(1)}m × {activeFloor.footprint.h.toFixed(1)}m)
              </text>
            </svg>
          </div>
        </div>

        {/* Right: Layer legend & room area comparison */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3 h-fit">
          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
            <Layers className="w-4 h-4 text-blue-600" />
            DXF 출력 레이어 구성
          </div>
          <div className="space-y-1 text-[11px] font-mono text-slate-600">
            <div><span className="inline-block w-2.5 h-2.5 rounded-xs bg-blue-500 mr-1.5" />PARCEL_BOUNDARY (대지경계)</div>
            <div><span className="inline-block w-2.5 h-2.5 rounded-xs bg-green-500 mr-1.5" />SETBACK_ENVELOPE (이격선)</div>
            <div><span className="inline-block w-2.5 h-2.5 rounded-xs bg-slate-900 mr-1.5" />PLAN_EXT_WALL (외벽 단선)</div>
            <div><span className="inline-block w-2.5 h-2.5 rounded-xs bg-slate-400 mr-1.5" />PLAN_INT_WALL (실 구획선)</div>
            <div><span className="inline-block w-2.5 h-2.5 rounded-xs bg-orange-500 mr-1.5" />PLAN_CORE_CORRIDOR (코어·복도)</div>
            <div><span className="inline-block w-2.5 h-2.5 rounded-xs bg-cyan-500 mr-1.5" />PLAN_DOOR (출입구 표시)</div>
            <div><span className="inline-block w-2.5 h-2.5 rounded-xs bg-amber-400 mr-1.5" />PLAN_TEXT / PLAN_DIM</div>
          </div>

          <div className="text-xs font-bold text-slate-900 border-t border-slate-100 pt-2.5">
            {activeFloor.floorLabel} 배치 실 목록 ({activeFloor.rooms.length}개)
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 text-[11px]">
            {activeFloor.rooms.map((rm) => (
              <div key={rm.id} className="py-1.5 flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 truncate">{rm.name}</span>
                <span className="font-mono text-slate-600 shrink-0">
                  {rm.drawnArea}㎡ <span className="text-slate-400">(목표 {rm.targetArea})</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
