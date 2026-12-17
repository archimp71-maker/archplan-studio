import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Box,
  Camera,
  Cpu,
  Download,
  Eraser,
  PenTool,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import {
  CadastralData,
  ConceptWorksheet,
  LocalLLMConfig,
  MassingSettings,
  Point2D,
  ProgramModel,
  RoomItem,
  SiteParams,
} from '../types';
import { applySetbackToParcel, computePolygonArea, createRectParcel } from '../utils/cadastralVector';
import { runLocalLlm } from '../utils/localLlm';
import { SchematicPlanPanel } from '../components/SchematicPlanPanel';

import { PlanLayoutType } from '../utils/schematicPlan';
import { saveTextDownload } from '../utils/fileSave';

interface Props {
  projectName: string;
  currentModel: ProgramModel;
  site: SiteParams;
  cadastral?: CadastralData;
  massing: MassingSettings;
  rooms: RoomItem[];
  concept: ConceptWorksheet;
  llmConfig: LocalLLMConfig;
  onChangeMassing: (m: MassingSettings) => void;
  forcedViewTab?: 'plan' | '3d';
  planLayoutType?: PlanLayoutType;
  onChangePlanLayoutType?: (v: PlanLayoutType) => void;
  corridorWidth?: number;
  onChangeCorridorWidth?: (v: number) => void;
}

function buildObjFromFloors(
  floors: { pts: Point2D[]; y0: number; y1: number; name: string }[]
): string {
  const lines: string[] = ['# ArchPlan Studio 3D Massing Export (meters)'];
  let vOffset = 1;
  for (const fl of floors) {
    lines.push(`o ${fl.name}`);
    const n = fl.pts.length;
    for (const p of fl.pts) lines.push(`v ${p.x.toFixed(3)} ${fl.y0.toFixed(3)} ${p.y.toFixed(3)}`);
    for (const p of fl.pts) lines.push(`v ${p.x.toFixed(3)} ${fl.y1.toFixed(3)} ${p.y.toFixed(3)}`);
    // bottom & top caps (fan)
    for (let i = 1; i < n - 1; i++) {
      lines.push(`f ${vOffset} ${vOffset + i + 1} ${vOffset + i}`);
      lines.push(`f ${vOffset + n} ${vOffset + n + i} ${vOffset + n + i + 1}`);
    }
    // sides
    for (let i = 0; i < n; i++) {
      const nxt = (i + 1) % n;
      const b1 = vOffset + i;
      const b2 = vOffset + nxt;
      const t1 = vOffset + n + i;
      const t2 = vOffset + n + nxt;
      lines.push(`f ${b1} ${b2} ${t2} ${t1}`);
    }
    vOffset += n * 2;
  }
  return lines.join('\n');
}

export const MassingModule: React.FC<Props> = ({
  projectName,
  currentModel,
  site,
  cadastral,
  massing,
  rooms,
  concept,
  llmConfig,
  onChangeMassing,
  forcedViewTab,
  planLayoutType,
  onChangePlanLayoutType,
  corridorWidth,
  onChangeCorridorWidth,
}) => {
  const [localViewTab, setLocalViewTab] = useState<'plan' | '3d'>(forcedViewTab || '3d');
  const viewTab = forcedViewTab || localViewTab;
  const setViewTab = setLocalViewTab;
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sketchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const [sketchTool, setSketchTool] = useState<'pen' | 'eraser'>('pen');
  const [penColor, setPenColor] = useState<string>('#1e1c1a');
  const [llmLoading, setLlmLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const parcel = useMemo(
    () =>
      cadastral?.parcelMeters && cadastral.parcelMeters.length >= 3
        ? cadastral.parcelMeters
        : createRectParcel(site.siteArea),
    [cadastral, site.siteArea]
  );

  // Compute floor-by-floor stepped polygons respecting setbacks + 정북방향 일조권 사선제한
  const massGeometry = useMemo(() => {
    const parcelArea = computePolygonArea(parcel);
    const minYNorth = Math.min(...parcel.map((p) => p.y)); // -Y is North
    const baseFootprint = applySetbackToParcel(
      parcel,
      massing.frontSetback,
      massing.sideSetback,
      massing.rearSetback
    );
    const towerBase =
      massing.towerInset > 0
        ? applySetbackToParcel(
            baseFootprint,
            massing.towerInset,
            massing.towerInset,
            massing.towerInset
          )
        : baseFootprint;

    const floors: { pts: Point2D[]; y0: number; y1: number; area: number; name: string; isPodium: boolean }[] = [];
    for (let f = 0; f < site.floorsAbove; f++) {
      const y0 = f * massing.floorHeight;
      const y1 = (f + 1) * massing.floorHeight;
      const isPodium = f < massing.podiumFloors;
      let pts = isPodium ? baseFootprint : towerBase;

      // Apply 정북방향 일조권 사선제한 (건축법 제61조):
      // height <= 10m -> 1.5m from North boundary; height > 10m -> height / 2 from North boundary
      if (massing.applySolarSetback) {
        const reqNorthDist = y1 <= 10 ? 1.5 : y1 / 2;
        const northLimitY = minYNorth + reqNorthDist;
        pts = pts.map((p) => ({
          x: p.x,
          y: Math.max(p.y, northLimitY),
        }));
      }

      const area = computePolygonArea(pts);
      if (area > 4) {
        floors.push({ pts, y0, y1, area, name: `Floor_${f + 1}F`, isPodium });
      }
    }

    const bldgArea = floors.length > 0 ? Math.max(...floors.map((f) => f.area)) : 0;
    const totalArea = floors.reduce((a, f) => a + f.area, 0);
    const bcrPct = parcelArea > 0 ? (bldgArea / parcelArea) * 100 : 0;
    const farPct = parcelArea > 0 ? (totalArea / parcelArea) * 100 : 0;
    const maxHeight = floors.length * massing.floorHeight;

    return { parcelArea, minYNorth, baseFootprint, floors, bldgArea, totalArea, bcrPct, farPct, maxHeight };
  }, [parcel, massing, site.floorsAbove]);

  // Build / rebuild Three.js scene whenever massGeometry changes
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 720;
    const height = 430;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f3f1ed');

    const span = Math.max(25, Math.sqrt(massGeometry.parcelArea) * 1.8);
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, Math.max(2000, span * 12));
    camera.position.set(span * 0.95, span * 0.85, span * 1.15);

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    rendererRef.current = renderer;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, massGeometry.maxHeight * 0.35, 0);

    // Lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
    dirLight.position.set(40, 70, 35);
    scene.add(dirLight);

    // Ground Grid
    const grid = new THREE.GridHelper(Math.max(80, Math.round(span * 2.5)), 40, 0xc9c3ba, 0xe7e3dc);
    scene.add(grid);

    // Helper: create flat polygon line on ground
    const makePolyLine = (pts: Point2D[], y: number, color: number) => {
      const vecs = [...pts, pts[0]].map((p) => new THREE.Vector3(p.x, y, p.y));
      const geo = new THREE.BufferGeometry().setFromPoints(vecs);
      return new THREE.Line(geo, new THREE.LineBasicMaterial({ color }));
    };

    // Parcel ground fill & boundary
    if (parcel.length >= 3) {
      const shape = new THREE.Shape();
      parcel.forEach((p, i) => (i === 0 ? shape.moveTo(p.x, -p.y) : shape.lineTo(p.x, -p.y)));
      shape.closePath();
      const pGeo = new THREE.ShapeGeometry(shape);
      pGeo.rotateX(-Math.PI / 2);
      const pMesh = new THREE.Mesh(
        pGeo,
        new THREE.MeshBasicMaterial({ color: 0xe8e4dc, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
      );
      pMesh.position.y = 0.02;
      scene.add(pMesh);
      scene.add(makePolyLine(parcel, 0.06, 0x46423e));
    }

    // Setback footprint outline
    if (massGeometry.baseFootprint.length >= 3) {
      scene.add(makePolyLine(massGeometry.baseFootprint, 0.1, 0x4a6846));
    }

    // Extrude each floor as a crisp architectural slab + volume
    massGeometry.floors.forEach((fl, idx) => {
      if (fl.pts.length < 3) return;
      const shape = new THREE.Shape();
      fl.pts.forEach((p, i) => (i === 0 ? shape.moveTo(p.x, -p.y) : shape.lineTo(p.x, -p.y)));
      shape.closePath();

      const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: fl.y1 - fl.y0 - 0.12,
        bevelEnabled: false,
      });
      extrudeGeo.rotateX(-Math.PI / 2);

      const mat = new THREE.MeshStandardMaterial({
        color: fl.isPodium ? 0xb9c9cc : 0xefebe4,
        roughness: 0.85,
        metalness: 0.0,
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(extrudeGeo, mat);
      mesh.position.y = fl.y0;
      scene.add(mesh);

      // Crisp wireframe edge per floor
      const edges = new THREE.EdgesGeometry(extrudeGeo);
      const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x2e2b28 }));
      line.position.y = fl.y0;
      scene.add(line);

      // Slight tint variation on top roof
      if (idx === massGeometry.floors.length - 1) {
        scene.add(makePolyLine(fl.pts, fl.y1, 0x1e1c1a));
      }
    });

    // Solar setback cutting plane visualization (정북방향 일조권 사선면)
    if (massing.applySolarSetback) {
      const xs = parcel.map((p) => p.x);
      const planeW = Math.max(...xs) - Math.min(...xs) + 8;
      const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
      const maxH = Math.max(massGeometry.maxHeight + 6, 20);
      // Sloped plane from (y=10m, z=minYNorth+1.5) to (y=maxH, z=minYNorth + maxH/2)
      const z0 = massGeometry.minYNorth + 1.5;
      const z1 = massGeometry.minYNorth + maxH / 2;
      const dz = z1 - z0;
      const dy = maxH - 10;
      const slopeLen = Math.hypot(dz, dy);
      const planeGeo = new THREE.PlaneGeometry(planeW, slopeLen);
      const planeMat = new THREE.MeshBasicMaterial({
        color: 0xcd9458,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
      });
      const slopeMesh = new THREE.Mesh(planeGeo, planeMat);
      slopeMesh.position.set(cx, (10 + maxH) / 2, (z0 + z1) / 2);
      slopeMesh.rotation.x = Math.atan2(dz, dy);
      scene.add(slopeMesh);
    }

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      controls.dispose();
      renderer.dispose();
    };
  }, [parcel, massGeometry, massing.applySolarSetback, viewTab]);

  const handleCaptureSnapshot = () => {
    const r = rendererRef.current;
    if (!r) return;
    const url = r.domElement.toDataURL('image/png');
    onChangeMassing({ ...massing, massSnapshotDataUrl: url });
    setStatusMsg('현재 3D 매스 뷰를 디자인 발전 보드에 캡처했습니다.');
  };

  const handleExportObj = () => {
    const obj = buildObjFromFloors(massGeometry.floors);
    const safeName = (projectName || 'ArchPlan').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');
    const savedPath = saveTextDownload(`${safeName}_3D매스.obj`, obj, 'text/plain;charset=utf-8');
    setStatusMsg(
      savedPath
        ? `Android 3D 매스(.obj) 저장 완료: ${savedPath}`
        : '3D 매스 파일(.obj)을 저장했습니다. SketchUp·Rhino·Blender에서 바로 열 수 있습니다.'
    );
  };

  const handleSketchUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onChangeMassing({ ...massing, sketchImageDataUrl: String(reader.result) });
      setStatusMsg('컨셉 스케치 이미지를 등록했습니다.');
    };
    reader.readAsDataURL(file);
  };

  // Freehand concept sketch pad
  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = sketchCanvasRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    drawingRef.current = true;
    const rect = c.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(((e.clientX - rect.left) / rect.width) * c.width, ((e.clientY - rect.top) / rect.height) * c.height);
    c.setPointerCapture(e.pointerId);
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const c = sketchCanvasRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const rect = c.getBoundingClientRect();
    ctx.lineWidth = sketchTool === 'eraser' ? 16 : 2.5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = sketchTool === 'eraser' ? '#ffffff' : penColor;
    ctx.lineTo(((e.clientX - rect.left) / rect.width) * c.width, ((e.clientY - rect.top) / rect.height) * c.height);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const c = sketchCanvasRef.current;
    if (c) {
      onChangeMassing({ ...massing, sketchImageDataUrl: c.toDataURL('image/png') });
    }
  };

  const handleLlmDesignDev = async () => {
    setLlmLoading(true);
    setStatusMsg('');
    const prompt = [
      `프로젝트: ${projectName} (${currentModel.code} ${currentModel.title})`,
      `대지면적: ${Math.round(massGeometry.parcelArea)}㎡ / 법규 이격: 전면 ${massing.frontSetback}m, 측면 ${massing.sideSetback}m, 북측 ${massing.rearSetback}m`,
      `3D 매스 결과: 지상 ${site.floorsAbove}층 (층고 ${massing.floorHeight}m, 최고높이 ${massGeometry.maxHeight.toFixed(1)}m), 건폐율 ${massGeometry.bcrPct.toFixed(1)}%(한도 ${site.bcrLimit}%), 용적률 ${massGeometry.farPct.toFixed(1)}%(한도 ${site.farLimit}%), 정북 일조권 사선제한 ${massing.applySolarSetback ? '적용' : '미적용'}`,
      `컨셉 문장: ${concept.conceptStatement} (${concept.primaryConceptType})`,
      `디자이너 발전 메모: ${massing.designDevNotes || '없음'}`,
      '위 법규 3D 매스와 컨셉 스케치/메모를 바탕으로 (1) 매스 분절 및 대안 2가지, (2) 입면·개구부·재료 전략, (3) 일조권 단차(테라스) 활용 방안을 실무적으로 제안해 주세요.',
    ].join('\n');

    const res = await runLocalLlm(
      llmConfig,
      '당신은 수석 건축가입니다. 법규 3D 매스와 컨셉 스케치를 결합해 실행 가능한 디자인 발전안(Design Development)을 한국어로 구체적으로 제시하세요.',
      prompt,
      massing.sketchImageDataUrl
    );
    setLlmLoading(false);
    if (res.ok) {
      onChangeMassing({ ...massing, llmDesignProposal: res.text });
      setStatusMsg(`로컬 LLM(${llmConfig.model}) 디자인 발전 제안 생성 완료`);
    } else {
      const safePodium = Math.min(massing.podiumFloors, site.floorsAbove);
      const upperFloors = Math.max(0, site.floorsAbove - safePodium);
      const topRooms = rooms.slice(0, 4).map((r) => r.name).join(', ') || currentModel.title;
      const offlineProposal = [
        `[내장 오프라인 디자인 발전안 — ${projectName} (${currentModel.code} ${currentModel.title})]`,
        `■ 1. 법규 3D 매스 분절 대안 2가지 (대지 ${Math.round(massGeometry.parcelArea).toLocaleString()}㎡ · 지상 ${site.floorsAbove}층 · 최고높이 ${massGeometry.maxHeight.toFixed(1)}m)`,
        `  • 대안 A (포디엄+상층 분절형): 저층 ${safePodium}개 층을 가로 전면(이격 ${massing.frontSetback}m) 개방 공용기단으로 구성하고, 상층 ${upperFloors}개 층을 ${massing.towerInset}m 후퇴시켜 매스 압박감을 줄임 (현재 건폐 ${massGeometry.bcrPct.toFixed(1)}% / 용적 ${massGeometry.farPct.toFixed(1)}%).`,
        `  • 대안 B (중정·아트리움 관입형): 핵심 프로그램(${topRooms}) 사이에 자연채광 보이드를 삽입해 수직 시각 연계와 환기 효율을 강화.`,
        `■ 2. 입면 · 개구부 · 재료 전략 ("${concept.conceptStatement}")`,
        `  • 저층부(${safePodium}F 이하): 높은 층고(${massing.floorHeight}m)와 투과성 로이복층유리 커튼월로 가로 활성화 및 공공성 확보.`,
        `  • 상층부: 남·서측 수직/수평 루버 차양으로 냉방부하 저감(ZEB 대응), 저채도 석재·노출콘크리트·테라코타 패널 조합으로 주변 맥락과 조화.`,
        `■ 3. 정북 일조권 단차 · 외부공간 활용`,
        massing.applySolarSetback
          ? `  • 건축법 제61조 정북 사선제한 적용에 따른 북측 계단식 후퇴 구간을 옥상정원·휴게 테라스 및 커뮤니티 데크로 적극 전환.`
          : `  • 정북 사선제한 미적용 구간이나 인접대지 프라이버시 확보를 위해 북측 이격(${massing.rearSetback}m)에 완충 식재와 보행 쉼터 배치.`,
        massing.designDevNotes ? `■ 4. 디자이너 메모 반영: "${massing.designDevNotes}" → 3D 매스 .OBJ 및 단선 계획평면 .DXF에 즉시 반영 가능.` : '',
      ]
        .filter(Boolean)
        .join('\n');
      onChangeMassing({ ...massing, llmDesignProposal: offlineProposal });
      setStatusMsg('로컬 Ollama 미실행 → 내장 오프라인 디자인 발전 제안을 자동 생성했습니다.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Box className="w-5 h-5 text-blue-600" />
            지적도 단선 계획평면 (CAD) · 3D 법규 매스 · 스케치
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            지적도 위 단선 평면 자동 구획(.DXF) · 이격/일조권 3D 매스(.OBJ) · 컨셉 스케치 디자인 발전
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!forcedViewTab && (
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-semibold">
              <button
                onClick={() => setViewTab('plan')}
                className={`px-3 py-1.5 rounded-md transition ${viewTab === 'plan' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
              >
                단선 계획평면 (CAD DXF)
              </button>
              <button
                onClick={() => setViewTab('3d')}
                className={`px-3 py-1.5 rounded-md transition ${viewTab === '3d' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
              >
                3D 법규 매스 · 스케치
              </button>
            </div>
          )}
          {viewTab === '3d' && (
            <>
              <button
                onClick={handleCaptureSnapshot}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100"
              >
                <Camera className="w-3.5 h-3.5" /> 3D 스냅샷
              </button>
              <button
                onClick={handleExportObj}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" /> .OBJ 저장
              </button>
            </>
          )}
        </div>
      </div>

      {viewTab === 'plan' ? (
        <SchematicPlanPanel
          projectName={projectName}
          parcel={cadastral?.parcelMeters}
          site={site}
          massing={massing}
          rooms={rooms}
          layoutType={planLayoutType}
          onChangeLayoutType={onChangePlanLayoutType}
          corridorWidth={corridorWidth}
          onChangeCorridorWidth={onChangeCorridorWidth}
        />
      ) : (
        <>

      {statusMsg && (
        <div className="text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 px-4 py-2.5 rounded-xl">
          {statusMsg}
        </div>
      )}

      {/* 3D Viewport + Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 bg-white p-3 rounded-xl border border-slate-200 shadow-xs space-y-2.5">
          <div ref={mountRef} className="w-full h-[430px] rounded-lg overflow-hidden border border-slate-200" />
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
            <span>좌클릭 드래그: 3D 회전 · 우클릭 드래그: 이동 · 휠: 확대/축소 (-Z 방향이 정북)</span>
            <span className="font-semibold text-orange-700">주황 경사면 = 정북방향 일조권 사선제한(10m 초과 H/2)</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3.5">
          <div className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
            법규 이격 · 3D 매스 파라미터
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[10px] text-slate-500">매스 건폐율 (한도 {site.bcrLimit}%)</div>
              <div className={`text-sm font-bold font-mono ${massGeometry.bcrPct > site.bcrLimit ? 'text-rose-600' : 'text-emerald-700'}`}>
                {massGeometry.bcrPct.toFixed(1)}% ({Math.round(massGeometry.bldgArea)}㎡)
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[10px] text-slate-500">매스 용적률 (한도 {site.farLimit}%)</div>
              <div className={`text-sm font-bold font-mono ${massGeometry.farPct > site.farLimit ? 'text-rose-600' : 'text-emerald-700'}`}>
                {massGeometry.farPct.toFixed(1)}% ({Math.round(massGeometry.totalArea)}㎡)
              </div>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            {[
              { key: 'frontSetback', label: '전면(도로) 건축선 이격 (m)', min: 0, max: 6, step: 0.5 },
              { key: 'sideSetback', label: '측면 인접대지 이격 (m)', min: 0, max: 5, step: 0.5 },
              { key: 'rearSetback', label: '후면(정북) 인접대지 이격 (m)', min: 0.5, max: 6, step: 0.5 },
              { key: 'floorHeight', label: '기준 층고 (m)', min: 2.8, max: 6.0, step: 0.2 },
              { key: 'podiumFloors', label: '저층 포디엄 층수 (층)', min: 1, max: Math.max(1, site.floorsAbove), step: 1 },
              { key: 'towerInset', label: '상층부 추가 후퇴 (m)', min: 0, max: 5, step: 0.5 },
            ].map((item) => {
              const k = item.key as keyof MassingSettings;
              const rawVal = Number(massing[k] || 0);
              const val = Math.max(item.min, Math.min(item.max, rawVal));
              return (
                <div key={item.key}>
                  <div className="flex justify-between font-medium text-slate-700 mb-0.5">
                    <span>{item.label}</span>
                    <span className="font-mono font-bold text-blue-700">{val}</span>
                  </div>
                  <input
                    type="range"
                    min={item.min}
                    max={item.max}
                    step={item.step}
                    value={val}
                    onChange={(e) => onChangeMassing({ ...massing, [k]: Number(e.target.value) })}
                    className="w-full accent-blue-600"
                  />
                </div>
              );
            })}

            <label className="flex items-center gap-2 p-2.5 rounded-lg bg-orange-50 border border-orange-200 cursor-pointer">
              <input
                type="checkbox"
                checked={massing.applySolarSetback}
                onChange={(e) => onChangeMassing({ ...massing, applySolarSetback: e.target.checked })}
                className="accent-orange-600"
              />
              <Sun className="w-4 h-4 text-orange-600 shrink-0" />
              <span className="font-semibold text-orange-900">
                정북방향 일조권 사선제한 적용 (건축법 제61조)
              </span>
            </label>
          </div>
        </div>
      </div>

      {/* Concept Sketch -> Design Development Board */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <PenTool className="w-4 h-4 text-indigo-600" />
              컨셉 스케치 반영 → 디자인 발전 (Massing to Design Development)
            </h3>
            <p className="text-xs text-slate-500">
              손 스케치·아이패드 스케치를 올리거나 직접 그린 뒤, 3D 법규 매스와 비교하며 디자인 발전안을 도출합니다.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> 스케치 이미지 업로드
              <input type="file" accept="image/*" onChange={handleSketchUpload} className="hidden" />
            </label>
            <button
              onClick={handleLlmDesignDev}
              disabled={llmLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800 disabled:opacity-50"
            >
              <Cpu className="w-3.5 h-3.5" />
              {llmLoading ? '로컬 LLM 분석 중...' : '로컬 LLM 디자인 발전 제안'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Sketch Pad / Uploaded Sketch */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-700">컨셉 스케치 패드 (직접 드로잉 또는 업로드)</span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setSketchTool('pen')}
                  className={`px-2 py-1 rounded border ${sketchTool === 'pen' ? 'bg-slate-900 text-white' : 'bg-white'}`}
                >
                  펜
                </button>
                <button
                  onClick={() => setSketchTool('eraser')}
                  className={`px-2 py-1 rounded border inline-flex items-center gap-1 ${sketchTool === 'eraser' ? 'bg-slate-900 text-white' : 'bg-white'}`}
                >
                  <Eraser className="w-3 h-3" /> 지우개
                </button>
                <input type="color" value={penColor} onChange={(e) => setPenColor(e.target.value)} className="w-6 h-6 rounded border" />
                <button
                  onClick={() => {
                    const c = sketchCanvasRef.current;
                    const ctx = c?.getContext('2d');
                    if (c && ctx) {
                      ctx.fillStyle = '#ffffff';
                      ctx.fillRect(0, 0, c.width, c.height);
                    }
                    onChangeMassing({ ...massing, sketchImageDataUrl: undefined });
                  }}
                  className="px-2 py-1 rounded border text-rose-600 hover:bg-rose-50"
                >
                  초기화
                </button>
              </div>
            </div>
            {massing.sketchImageDataUrl && !drawingRef.current ? (
              <div className="relative border border-slate-200 rounded-lg overflow-hidden bg-white">
                <img src={massing.sketchImageDataUrl} alt="컨셉 스케치" className="w-full h-56 object-contain bg-white" />
              </div>
            ) : (
              <canvas
                ref={sketchCanvasRef}
                width={520}
                height={224}
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={endDraw}
                className="w-full h-56 rounded-lg border border-slate-300 bg-white cursor-crosshair touch-none"
              />
            )}
          </div>

          {/* 3D Snapshot & Development Notes */}
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-700">3D 매스 스냅샷 & 디자인 발전 메모</div>
            {massing.massSnapshotDataUrl && (
              <img
                src={massing.massSnapshotDataUrl}
                alt="3D 매스 스냅샷"
                className="w-full h-32 object-cover rounded-lg border border-slate-200"
              />
            )}
            <textarea
              rows={massing.massSnapshotDataUrl ? 4 : 8}
              value={massing.designDevNotes}
              onChange={(e) => onChangeMassing({ ...massing, designDevNotes: e.target.value })}
              placeholder="예: 정북 일조권 사선 단차를 남향 옥상 테라스로 전환, 저층부 2개층 포디엄은 가로 개방형 필로티+유리 파사드로 분절..."
              className="w-full text-xs p-2.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-400"
            />
          </div>
        </div>

        {massing.llmDesignProposal && (
          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 whitespace-pre-wrap leading-relaxed">
            <div className="font-bold text-indigo-900 mb-1.5 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" /> 로컬 LLM 디자인 발전 제안
            </div>
            {massing.llmDesignProposal}
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
};
