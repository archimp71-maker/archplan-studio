import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Wand2,
  Sliders,
  Layers,
  Download,
  Send,
  Sparkles,
  Trash2,
  Maximize2,
  Eye,
  EyeOff,
  CheckCircle2,
  FileCode2,
  Box,
  Compass,
  PenTool,
  BookOpen,
  Lightbulb,
  AlertTriangle,
  ArrowUpRight,
  Cpu,
} from 'lucide-react';
import {
  BridgeHost,
  BridgeStatus,
  DesignStudyState,
  LocalLLMConfig,
  MassingSettings,
  ProgramModel,
  ProjectState,
  StudyPath,
  StudyRole,
  StudySource,
  StudySourceKind,
  ZoneCode,
} from '../types';
import {
  ZONE_HEX,
  ZONE_NAME,
  loadImageData,
  polygonAreaPx,
  studyToSvg,
  vectorizeImageData,
} from '../utils/vectorize';
import {
  bridgeSceneToDxf,
  bridgeSceneToObj,
  buildBridgeScene,
  studyPathToCadastral,
} from '../utils/bridgeScene';
import { computePolygonArea, createRectParcel } from '../utils/cadastralVector';
import { runLocalLlm } from '../utils/localLlm';
import {
  DesignSuggestion,
  PrecedentCase,
  applyPrecedentPreset,
  buildAlternativeSnapshotFromProject,
  runBuiltinSketchAdvisor,
} from '../utils/sketchAdvisor';
import { MassModelStudio } from '../components/MassModelStudio';
import { upsertArchivedMedia } from '../utils/mediaArchive';
import { analyzeReferenceImage } from '../utils/webMediaSearch';

interface Props {
  project: ProjectState;
  currentModel: ProgramModel;
  currentMassing: MassingSettings;
  currentLlm: LocalLLMConfig;
  bridgeStatus: BridgeStatus | null;
  onUpdateProject: (updater: (prev: ProjectState) => ProjectState) => void;
  onPushToHost: (host: BridgeHost | 'all', groups: ('study' | 'site' | 'mass')[]) => Promise<void>;
  onOpenBridgeTab: () => void;
  pendingImage?: { dataUrl: string; title: string; kind: StudySourceKind } | null;
  onClearPendingImage?: () => void;
}

const ROLE_META: Record<StudyRole, { label: string; stroke: string; fill: string; chip: string }> = {
  mass: { label: '매스 (3D)', stroke: '#b87d2e', fill: 'rgba(192,138,62,0.32)', chip: 'bg-amber-50 text-amber-800 border-amber-300' },
  zone: { label: '조닝', stroke: '#325e6b', fill: 'rgba(50,94,107,0.28)', chip: 'bg-blue-50 text-blue-800 border-blue-300' },
  site: { label: '대지경계', stroke: '#a5523f', fill: 'rgba(165,82,63,0.10)', chip: 'bg-rose-50 text-rose-800 border-rose-300' },
  axis: { label: '배치축', stroke: '#325e6b', fill: 'none', chip: 'bg-slate-100 text-slate-800 border-slate-300' },
  line: { label: '선형', stroke: '#1e1c1a', fill: 'none', chip: 'bg-white text-slate-700 border-black/[0.12]' },
  ignore: { label: '제외', stroke: '#9ca3af', fill: 'none', chip: 'bg-slate-50 text-slate-400 border-black/[0.08]' },
};

const KIND_LABELS: { id: StudySourceKind; label: string; hint: string }[] = [
  { id: 'sketch', label: '손스케치', hint: '연필·펜·마커 선화 및 채색 영역 인식' },
  { id: 'photo', label: '사진·모형', hint: '대지 사진·매스 모형 윤곽선(Canny) 추출' },
  { id: 'drawing', label: '도면·그림', hint: '지적도·배치도·다이어그램 깔끔한 벡터화' },
];

function downloadBlob(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  import('../utils/fileSave').then(({ saveTextDownload }) => saveTextDownload(filename, content, mime));
}

/** Generate a realistic sample architectural concept sketch (site + two mass volumes + zoning colors + entrance axis) on a canvas. */
function makeSampleSketchDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = 720;
  c.height = 520;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#faf8f4';
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle paper grid
  ctx.strokeStyle = '#ece7df';
  ctx.lineWidth = 1;
  for (let x = 40; x < 720; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 520); ctx.stroke();
  }
  for (let y = 40; y < 520; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(720, y); ctx.stroke();
  }

  // Outer site boundary (thick dark ink)
  ctx.strokeStyle = '#1f1d1b';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(95, 70);
  ctx.lineTo(615, 82);
  ctx.lineTo(635, 430);
  ctx.lineTo(80, 445);
  ctx.closePath();
  ctx.stroke();

  // Z1 core mass (cool petrol marker fill + outline)
  ctx.fillStyle = '#5a8fa0';
  ctx.fillRect(150, 130, 210, 175);
  ctx.strokeStyle = '#1d1b19';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(150, 130, 210, 175);

  // Z2 public lobby mass (warm ochre marker fill + outline)
  ctx.fillStyle = '#d9a44a';
  ctx.fillRect(360, 170, 185, 135);
  ctx.strokeStyle = '#1d1b19';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(360, 170, 185, 135);

  // Courtyard / pocket mass (sage green)
  ctx.fillStyle = '#89a36f';
  ctx.fillRect(210, 325, 250, 75);
  ctx.strokeStyle = '#1d1b19';
  ctx.lineWidth = 3;
  ctx.strokeRect(210, 325, 250, 75);

  // Entrance approach line
  ctx.strokeStyle = '#2a2826';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(355, 480);
  ctx.lineTo(355, 405);
  ctx.stroke();

  return c.toDataURL('image/png');
}

export const DesignStudyModule: React.FC<Props> = ({
  project,
  currentModel,
  currentMassing,
  currentLlm,
  bridgeStatus,
  onUpdateProject,
  onPushToHost,
  onOpenBridgeTab,
  pendingImage,
  onClearPendingImage,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const study: DesignStudyState = project.designStudy || { sources: [] };
  const active = study.sources.find((s) => s.id === study.activeSourceId) || study.sources[0] || null;

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [selectedPathId, setSelectedPathId] = useState<string | null>(null);
  const [showSourceImg, setShowSourceImg] = useState(true);
  const [imgOpacity, setImgOpacity] = useState(0.32);
  const [showIgnored, setShowIgnored] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  const parcel = useMemo(
    () =>
      project.cadastral?.parcelMeters && project.cadastral.parcelMeters.length >= 3
        ? project.cadastral.parcelMeters
        : createRectParcel(project.site.siteArea || 1500),
    [project.cadastral, project.site.siteArea]
  );

  const parcelWidthM = useMemo(() => {
    const xs = parcel.map((p) => p.x);
    return Math.max(8, Math.round((Math.max(...xs) - Math.min(...xs)) * 10) / 10);
  }, [parcel]);

  const updateStudy = (fn: (prev: DesignStudyState) => DesignStudyState) => {
    onUpdateProject((p) => ({
      ...p,
      designStudy: fn(p.designStudy || { sources: [] }),
    }));
  };

  const updateActive = (fn: (src: StudySource) => StudySource) => {
    if (!active) return;
    updateStudy((st) => ({
      ...st,
      sources: st.sources.map((s) => (s.id === active.id ? fn(s) : s)),
    }));
  };

  useEffect(() => {
    if (!pendingImage) return;
    const { dataUrl, title, kind } = pendingImage;
    onClearPendingImage?.();
    runVectorizeNew(dataUrl, title, kind);
  }, [pendingImage]);

  const runVectorizeNew = async (
    dataUrl: string,
    name: string,
    kind: StudySourceKind = 'sketch',
    detail = 6,
    ortho = true
  ) => {
    setBusy(true);
    setStatusMsg('이미지에서 선과 매스 영역을 벡터로 추출하는 중...');
    try {
      const { data, width, height, workingDataUrl } = await loadImageData(dataUrl, 900);
      const res = vectorizeImageData(data, {
        kind,
        detail,
        orthoSnap: ortho,
        defaultFloors: project.site.floorsAbove || 3,
      });
      // Default scale: fit image width cleanly to 1.25x parcel width
      const metersPerPx = Math.round(((parcelWidthM * 1.25) / Math.max(100, width)) * 10000) / 10000;
      const src: StudySource = {
        id: `st_${Date.now().toString(36)}`,
        name,
        kind,
        imageDataUrl: workingDataUrl,
        width,
        height,
        metersPerPx,
        offsetM: { x: 0, y: 0 },
        rotationDeg: 0,
        paths: res.paths,
        detail,
        orthoSnap: ortho,
        createdAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
      };
      updateStudy((st) => ({
        ...st,
        sources: [src, ...st.sources].slice(0, 8),
        activeSourceId: src.id,
      }));
      const firstShape = res.paths.find((p) => p.role === 'mass' || p.role === 'zone' || p.role === 'site');
      setSelectedPathId(firstShape?.id || res.paths[0]?.id || null);
      setStatusMsg(
        `벡터 변환 완료 (${res.stats.ms}ms): 닫힌 영역 ${res.stats.shapes}개 · 선형 ${res.stats.lines}개`
      );
    } catch (err) {
      setStatusMsg(`변환 실패: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isPhoto = /\.(jpg|jpeg|webp|heic)$/i.test(file.name) && /photo|site|현장|사진|모형/i.test(file.name);
    const kind: StudySourceKind = isPhoto ? 'photo' : 'sketch';
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        runVectorizeNew(reader.result, file.name, kind);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleReVectorize = async (nextKind: StudySourceKind, nextDetail: number, nextOrtho: boolean) => {
    if (!active) return;
    setBusy(true);
    try {
      const { data } = await loadImageData(active.imageDataUrl, 900);
      const res = vectorizeImageData(data, {
        kind: nextKind,
        detail: nextDetail,
        orthoSnap: nextOrtho,
        defaultFloors: project.site.floorsAbove || 3,
      });
      updateActive((s) => ({
        ...s,
        kind: nextKind,
        detail: nextDetail,
        orthoSnap: nextOrtho,
        paths: res.paths,
      }));
      const firstShape = res.paths.find((p) => p.role === 'mass' || p.role === 'zone' || p.role === 'site');
      setSelectedPathId(firstShape?.id || res.paths[0]?.id || null);
      setStatusMsg(
        `재변환 완료 (${res.stats.ms}ms): 닫힌 영역 ${res.stats.shapes}개 · 선형 ${res.stats.lines}개`
      );
    } catch (err) {
      setStatusMsg(`재변환 오류: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const selectedPath: StudyPath | null = useMemo(
    () => (active && selectedPathId ? active.paths.find((p) => p.id === selectedPathId) || null : null),
    [active, selectedPathId]
  );

  const patchSelectedPath = (patch: Partial<StudyPath>) => {
    if (!selectedPath) return;
    updateActive((s) => ({
      ...s,
      paths: s.paths.map((p) => (p.id === selectedPath.id ? { ...p, ...patch } : p)),
    }));
  };

  const handleApplySiteBoundary = (path: StudyPath) => {
    if (!active || path.pts.length < 3) return;
    const pts = studyPathToCadastral(active, path);
    const area = Math.round(computePolygonArea(pts));
    if (area < 10) {
      setStatusMsg('면적이 너무 작아 대지경계로 적용할 수 없습니다. 축척(실제 폭 m)을 먼저 맞춰주세요.');
      return;
    }
    onUpdateProject((p) => ({
      ...p,
      site: { ...p.site, siteArea: area },
      cadastral: {
        fileName: `${active.name} (스케치 벡터)`,
        parcelMeters: pts,
        areaSqm: area,
        northAngleDeg: p.cadastral?.northAngleDeg || 0,
      },
    }));
    setStatusMsg(`스케치 대지경계 적용 완료 (약 ${area.toLocaleString()}㎡) — 3D 매스·평면이 새 대지에 맞춰 갱신됩니다.`);
  };

  const handleLocalVisionRead = async () => {
    if (!active) return;
    setAiBusy(true);
    setStatusMsg('로컬 Ollama 비전 모델로 스케치 의도를 읽는 중 (100% 오프라인)...');
    try {
      const modelName = study.visionModel?.trim() || currentLlm.model;
      const res = await runLocalLlm(
        { ...currentLlm, model: modelName },
        '당신은 한국 건축사입니다. 첨부된 건축 스케치·사진·다이어그램의 매스 구성, 진입 축, 공용/핵심 조닝, 외부 마당 의도를 4줄 이내 한국어로 간결히 정리하세요.',
        `프로젝트: ${project.projectName} (${currentModel.title}), 대지 ${Math.round(project.site.siteArea)}㎡, 지상 ${project.site.floorsAbove}층. 이 이미지의 공간 구성과 3D 매스 스터디 포인트를 읽어주세요.`,
        active.imageDataUrl
      );
      if (res.ok && res.text.trim()) {
        updateActive((s) => ({ ...s, aiReading: res.text.trim() }));
        setStatusMsg('로컬 Ollama 스케치 해석 완료.');
      } else {
        setStatusMsg(
          `로컬 Ollama 비전 모델을 찾지 못했습니다 (${res.error || '오프라인'}). 벡터 변환과 3D 연동은 Ollama 없이도 100% 동작합니다.`
        );
      }
    } finally {
      setAiBusy(false);
    }
  };

  const handleExportSvg = () => {
    if (!active) return;
    const svg = studyToSvg(active.width, active.height, active.paths, showSourceImg ? active.imageDataUrl : undefined);
    downloadBlob(`${active.name.replace(/\.[^.]+$/, '')}_vector.svg`, svg, 'image/svg+xml;charset=utf-8');
    setStatusMsg('Illustrator/CAD 호환 레이어 SVG 내보내기 완료 (SITE / ZONE / MASS / AXIS / LINE).');
  };

  const handleExportStudyDxf = () => {
    const scene = buildBridgeScene(project, currentModel);
    const dxf = bridgeSceneToDxf(scene, ['site', 'study']);
    downloadBlob(`${project.projectName || 'archplan'}_study.dxf`, dxf);
    setStatusMsg('대지+스케치 스터디 DXF 내보내기 완료 (AutoCAD / ZWCAD / BricsCAD / SketchUp).');
  };

  const handleExportStudyObj = () => {
    const scene = buildBridgeScene(project, currentModel);
    const obj = bridgeSceneToObj(scene, ['study', 'mass']);
    downloadBlob(`${project.projectName || 'archplan'}_study_3d.obj`, obj);
    setStatusMsg('스케치 매스 3D OBJ 내보내기 완료 (SketchUp / Blender / Rhino).');
  };

  const counts = useMemo(() => {
    if (!active) return { mass: 0, zone: 0, site: 0, line: 0, axis: 0, ignore: 0 };
    const c = { mass: 0, zone: 0, site: 0, line: 0, axis: 0, ignore: 0 };
    for (const p of active.paths) c[p.role] = (c[p.role] || 0) + 1;
    return c;
  }, [active]);

  const advice = useMemo(
    () => runBuiltinSketchAdvisor(active, project, currentModel, currentMassing),
    [active, project, currentModel, currentMassing]
  );

  const handleApplyPrecedent = (prec: PrecedentCase) => {
    const patch = applyPrecedentPreset(prec, project, currentMassing);
    onUpdateProject((p) => {
      const nextMass = patch.massing || p.massing || currentMassing;
      const merged: ProjectState = { ...p, ...patch, massing: nextMass };
      const alt = buildAlternativeSnapshotFromProject(merged, nextMass, prec.name.slice(0, 10));
      return { ...merged, alternatives: [...(p.alternatives || []), alt] };
    });
    setStatusMsg(`「${prec.name}」 전략을 3D 매스·평면에 반영하고 대안 스냅샷으로 저장했습니다.`);
  };

  const handleRunSuggestion = async (sug: DesignSuggestion) => {
    if (sug.actionType === 'patch' && sug.patch) {
      const patch = sug.patch(project, currentMassing);
      onUpdateProject((p) => ({ ...p, ...patch }));
      setStatusMsg(`제언 반영 완료: ${sug.actionLabel || sug.title}`);
    } else if (sug.actionType === 'save_alt') {
      onUpdateProject((p) => {
        const alt = buildAlternativeSnapshotFromProject(p, p.massing || currentMassing, '스케치 대안');
        return { ...p, alternatives: [...(p.alternatives || []), alt] };
      });
      setStatusMsg('현재 스케치·매스 조건을 대안 스냅샷으로 저장했습니다.');
    } else if (sug.actionType === 'push_3d') {
      await onPushToHost(sug.pushHost || 'all', ['site', 'mass', 'study']);
    }
  };

  const connectedHosts = (['sketchup', 'cad', 'revit'] as BridgeHost[]).filter(
    (h) => bridgeStatus?.hosts?.[h]?.connected
  );

  const pathAreaSqm = (p: StudyPath) => {
    if (!active || !p.closed) return 0;
    const aPx = p.areaPx ?? polygonAreaPx(p.pts);
    return Math.round(aPx * active.metersPerPx * active.metersPerPx);
  };

  return (
    <div className="space-y-4">
      {/* Top action bar */}
      <div className="surface p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <PenTool className="w-4 h-4 text-slate-700" strokeWidth={1.8} />
            <h3 className="text-[14px] font-semibold text-slate-900">
              스케치 · 사진 · 그림 → 벡터(일러스트) · 3D 스터디 변환
            </h3>
          </div>
          <p className="text-[12px] text-slate-500 mt-0.5">
            첨부 이미지를 선화·영역 벡터로 자동 변환하고 각 도형에 <strong>매스·조닝·대지경계</strong> 역할을 지정해 SketchUp·CAD·Revit으로 바로 보냅니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.png,.jpg,.jpeg,.webp,.bmp"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-slate-900 text-[#f6f4f0] text-xs font-medium hover:bg-slate-800 lift disabled:opacity-40"
          >
            <Upload className="w-3.5 h-3.5" /> 스케치·사진·그림 첨부
          </button>

          {currentMassing.sketchImageDataUrl && (
            <button
              onClick={() =>
                runVectorizeNew(currentMassing.sketchImageDataUrl as string, '1단계_개념스케치.png', 'sketch')
              }
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white border border-black/[0.1] text-slate-700 text-xs font-medium hover:border-slate-400"
            >
              <Wand2 className="w-3.5 h-3.5" /> 1단계 스케치 불러오기
            </button>
          )}

          <button
            onClick={() => runVectorizeNew(makeSampleSketchDataUrl(), '샘플_매스조닝_스케치.png', 'sketch')}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white border border-black/[0.1] text-slate-600 text-xs font-medium hover:border-slate-400"
          >
            <Sparkles className="w-3.5 h-3.5" /> 샘플 스케치 테스트
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-white border border-black/[0.08] text-xs text-slate-700 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            {statusMsg}
          </span>
          <button onClick={() => setStatusMsg('')} className="text-[11px] text-slate-400 hover:text-slate-700">
            닫기
          </button>
        </div>
      )}

      {/* Source history chips (if multiple images uploaded) */}
      {study.sources.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[11px] text-slate-400 mr-1">스터디 시트:</span>
          {study.sources.map((s) => (
            <div
              key={s.id}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border transition ${
                s.id === active?.id
                  ? 'bg-slate-900 text-[#f6f4f0] border-slate-900'
                  : 'bg-white text-slate-600 border-black/[0.1] hover:border-slate-400'
              }`}
            >
              <button
                onClick={() => {
                  updateStudy((st) => ({ ...st, activeSourceId: s.id }));
                  setSelectedPathId(null);
                }}
                className="font-medium truncate max-w-[160px]"
              >
                {s.name}
              </button>
              <button
                onClick={() =>
                  updateStudy((st) => {
                    const left = st.sources.filter((x) => x.id !== s.id);
                    return { ...st, sources: left, activeSourceId: left[0]?.id };
                  })
                }
                className="opacity-60 hover:opacity-100"
                title="삭제"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Empty state */}
      {!active ? (
        <div className="paper-canvas rounded-2xl border border-dashed border-black/[0.14] p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-white border border-black/[0.08] mx-auto flex items-center justify-center shadow-xs">
            <PenTool className="w-5 h-5 text-slate-700" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <div className="text-[15px] font-semibold text-slate-900">
              스케치·현장사진·그림을 첨부해 벡터 스터디를 시작하세요
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              펜 스케치, 색연필/마커 조닝 그림, 모형 사진, 지적도 이미지를 올리면 일러스트레이터 라이브 트레이스처럼 선과 면으로 자동 분리되어 SketchUp·CAD·Revit 3D 매스로 바로 연동됩니다.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-slate-900 text-[#f6f4f0] text-xs font-medium hover:bg-slate-800"
            >
              <Upload className="w-3.5 h-3.5" /> 파일 선택하기
            </button>
            <button
              onClick={() => runVectorizeNew(makeSampleSketchDataUrl(), '샘플_매스조닝_스케치.png', 'sketch')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-black/[0.1] text-slate-700 text-xs font-medium hover:border-slate-400"
            >
              <Sparkles className="w-3.5 h-3.5" /> 샘플 스케치로 바로 체험
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* LEFT: Interactive Vector Canvas (8 cols) */}
          <div className="lg:col-span-8 space-y-3">
            <div className="surface overflow-hidden">
              {/* Vector toolbar */}
              <div className="px-4 py-2.5 border-b border-black/[0.06] bg-[#fdfcfa] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {KIND_LABELS.map((k) => (
                    <button
                      key={k.id}
                      onClick={() => handleReVectorize(k.id, active.detail, active.orthoSnap)}
                      disabled={busy}
                      title={k.hint}
                      className={`px-2.5 py-1 rounded-full border text-[11.5px] font-medium transition ${
                        active.kind === k.id
                          ? 'bg-slate-900 text-[#f6f4f0] border-slate-900'
                          : 'bg-white text-slate-600 border-black/[0.1] hover:border-slate-400'
                      }`}
                    >
                      {k.label}
                    </button>
                  ))}
                  <span className="w-px h-4 bg-black/[0.08] mx-1" />
                  <label className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-600">
                    <Sliders className="w-3 h-3 text-slate-400" />
                    정밀도 {active.detail}
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={active.detail}
                      onChange={(e) => handleReVectorize(active.kind, Number(e.target.value), active.orthoSnap)}
                      className="w-16 accent-slate-800"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11.5px] text-slate-600 cursor-pointer ml-1">
                    <input
                      type="checkbox"
                      checked={active.orthoSnap}
                      onChange={(e) => handleReVectorize(active.kind, active.detail, e.target.checked)}
                      className="accent-slate-800"
                    />
                    직교 스냅
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowSourceImg((v) => !v)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-black/[0.09] bg-white text-[11px] text-slate-600 hover:border-slate-400"
                  >
                    {showSourceImg ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    원본
                  </button>
                  {showSourceImg && (
                    <input
                      type="range"
                      min={0.08}
                      max={0.85}
                      step={0.05}
                      value={imgOpacity}
                      onChange={(e) => setImgOpacity(Number(e.target.value))}
                      title="원본 이미지 투명도"
                      className="w-14 accent-slate-800"
                    />
                  )}
                </div>
              </div>

              {/* SVG Vector Viewport */}
              <div className="paper-canvas p-3 flex items-center justify-center min-h-[380px] relative">
                <svg
                  viewBox={`0 0 ${active.width} ${active.height}`}
                  className="w-full max-h-[460px] rounded-xl bg-white border border-black/[0.07] shadow-2xs"
                >
                  {showSourceImg && (
                    <image
                      href={active.imageDataUrl}
                      x={0}
                      y={0}
                      width={active.width}
                      height={active.height}
                      opacity={imgOpacity}
                    />
                  )}
                  {active.paths.map((p) => {
                    if (p.role === 'ignore' && !showIgnored) return null;
                    const isSel = p.id === selectedPathId;
                    const d =
                      p.pts.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(' ') +
                      (p.closed ? ' Z' : '');
                    const zoneFill = p.role === 'zone' && p.zone ? `${ZONE_HEX[p.zone]}4d` : ROLE_META[p.role].fill;
                    const stroke =
                      isSel
                        ? '#0f172a'
                        : p.role === 'zone' && p.zone
                          ? ZONE_HEX[p.zone]
                          : ROLE_META[p.role].stroke;
                    return (
                      <path
                        key={p.id}
                        d={d}
                        fill={p.closed ? zoneFill : 'none'}
                        stroke={stroke}
                        strokeWidth={isSel ? 3.4 : p.role === 'line' ? 1.5 : 2.1}
                        strokeDasharray={p.role === 'axis' || p.role === 'site' ? '7 4' : undefined}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        className="cursor-pointer transition-opacity hover:opacity-80"
                        onClick={() => setSelectedPathId(p.id)}
                      />
                    );
                  })}
                </svg>
                {busy && (
                  <div className="absolute inset-0 bg-white/75 backdrop-blur-[1px] flex items-center justify-center text-xs font-medium text-slate-800">
                    벡터 경로 추출 중...
                  </div>
                )}
              </div>

              {/* Bottom counts & quick export strip */}
              <div className="px-4 py-2.5 border-t border-black/[0.06] bg-[#fdfcfa] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <div className="flex flex-wrap items-center gap-2 text-slate-600">
                  <span>매스 <strong className="text-slate-900">{counts.mass}</strong></span>
                  <span>조닝 <strong className="text-slate-900">{counts.zone}</strong></span>
                  <span>대지 <strong className="text-slate-900">{counts.site}</strong></span>
                  <span>선형 <strong className="text-slate-900">{counts.line}</strong></span>
                  <label className="inline-flex items-center gap-1 text-slate-400 cursor-pointer ml-1">
                    <input
                      type="checkbox"
                      checked={showIgnored}
                      onChange={(e) => setShowIgnored(e.target.checked)}
                      className="accent-slate-700"
                    />
                    제외됨({counts.ignore}) 보기
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={handleExportSvg}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-black/[0.1] text-slate-700 hover:border-slate-400"
                    title="Adobe Illustrator 레이어 포함 SVG"
                  >
                    <Download className="w-3 h-3" /> SVG (일러스트)
                  </button>
                  <button
                    onClick={handleExportStudyDxf}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-black/[0.1] text-slate-700 hover:border-slate-400"
                  >
                    <FileCode2 className="w-3 h-3" /> DXF
                  </button>
                  <button
                    onClick={handleExportStudyObj}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-black/[0.1] text-slate-700 hover:border-slate-400"
                  >
                    <Box className="w-3 h-3" /> 3D OBJ
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: Path Inspector + Scale + 3D Push (4 cols) */}
          <div className="lg:col-span-4 space-y-3">
            {/* Selected path inspector */}
            <div className="surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-[12.5px] font-semibold text-slate-900 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-slate-500" /> 선택한 벡터 도형 설정
                </div>
                {selectedPath && (
                  <span className="text-[11px] font-mono text-slate-500">
                    {selectedPath.closed ? `약 ${pathAreaSqm(selectedPath).toLocaleString()}㎡` : `${selectedPath.pts.length}점 선형`}
                  </span>
                )}
              </div>

              {!selectedPath ? (
                <p className="text-xs text-slate-500">
                  왼쪽 캔버스에서 도형이나 선을 클릭하면 역할(매스·조닝·대지·축·선)과 층수를 지정할 수 있습니다.
                </p>
              ) : (
                <div className="space-y-3 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500 mb-1.5">역할 지정</div>
                    <div className="flex flex-wrap gap-1.5">
                      {(['mass', 'zone', 'site', 'axis', 'line', 'ignore'] as StudyRole[]).map((role) => (
                        <button
                          key={role}
                          onClick={() =>
                            patchSelectedPath({
                              role,
                              floors: role === 'mass' ? selectedPath.floors || project.site.floorsAbove || 3 : selectedPath.floors,
                              zone: role === 'zone' ? selectedPath.zone || 'Z1' : selectedPath.zone,
                            })
                          }
                          className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition ${
                            selectedPath.role === role
                              ? 'bg-slate-900 text-[#f6f4f0] border-slate-900'
                              : ROLE_META[role].chip
                          }`}
                        >
                          {ROLE_META[role].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {selectedPath.role === 'mass' && (
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[11px] text-slate-600">
                        <span>돌출 층수 (× 층고 {currentMassing.floorHeight}m)</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {selectedPath.floors || 3}F ({((selectedPath.floors || 3) * currentMassing.floorHeight).toFixed(1)}m)
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={20}
                        value={selectedPath.floors || 3}
                        onChange={(e) => patchSelectedPath({ floors: Number(e.target.value) })}
                        className="w-full accent-slate-900"
                      />
                    </div>
                  )}

                  {selectedPath.role === 'zone' && (
                    <div className="flex flex-wrap gap-1">
                      {(['Z1', 'Z2', 'Z3', 'Z4', 'Z5'] as ZoneCode[]).map((z) => (
                        <button
                          key={z}
                          onClick={() => patchSelectedPath({ zone: z, label: ZONE_NAME[z] })}
                          className={`px-2 py-1 rounded-full text-[11px] border ${
                            selectedPath.zone === z
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-black/[0.1]'
                          }`}
                        >
                          {ZONE_NAME[z]}
                        </button>
                      ))}
                    </div>
                  )}

                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">이름(라벨)</label>
                    <input
                      type="text"
                      value={selectedPath.label || ''}
                      onChange={(e) => patchSelectedPath({ label: e.target.value })}
                      placeholder="예: 주매스 A, 공용 로비"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-black/[0.1] bg-white text-xs"
                    />
                  </div>

                  {selectedPath.closed && selectedPath.pts.length >= 3 && (
                    <button
                      onClick={() => handleApplySiteBoundary(selectedPath)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-white border border-rose-300 text-rose-800 text-xs font-medium hover:bg-rose-50"
                    >
                      <Compass className="w-3.5 h-3.5" /> 이 도형을 대지경계로 적용
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Scale & parcel alignment */}
            <div className="surface p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Maximize2 className="w-3.5 h-3.5 text-slate-500" /> 실측 축척 · 대지 정렬
                </span>
                <button
                  onClick={() =>
                    updateActive((s) => ({
                      ...s,
                      metersPerPx: Math.round(((parcelWidthM * 1.15) / Math.max(100, s.width)) * 10000) / 10000,
                      offsetM: { x: 0, y: 0 },
                      rotationDeg: 0,
                    }))
                  }
                  className="text-[11px] text-blue-700 hover:underline font-medium"
                >
                  대지 폭({parcelWidthM}m)에 맞춤
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-500">이미지 전체 폭 (m)</span>
                  <input
                    type="number"
                    min={5}
                    max={500}
                    step={1}
                    value={Math.round(active.width * active.metersPerPx * 10) / 10}
                    onChange={(e) => {
                      const m = Math.max(2, Number(e.target.value) || 40);
                      updateActive((s) => ({ ...s, metersPerPx: m / Math.max(10, s.width) }));
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-black/[0.1] bg-white font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-500">회전 (°)</span>
                  <input
                    type="number"
                    min={-180}
                    max={180}
                    step={5}
                    value={active.rotationDeg || 0}
                    onChange={(e) => updateActive((s) => ({ ...s, rotationDeg: Number(e.target.value) || 0 }))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-black/[0.1] bg-white font-mono text-xs"
                  />
                </label>
              </div>
            </div>

            {/* Direct 3D push card */}
            <div className="surface p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-slate-500" /> 3D 프로그램으로 바로 보내기
                </span>
                <button onClick={onOpenBridgeTab} className="text-[11px] text-blue-700 hover:underline">
                  플러그인·연동 설정
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['sketchup', 'cad', 'revit'] as BridgeHost[]).map((h) => {
                  const online = !!bridgeStatus?.hosts?.[h]?.connected;
                  const label = h === 'sketchup' ? 'SketchUp' : h === 'cad' ? 'CAD' : 'Revit';
                  return (
                    <button
                      key={h}
                      onClick={() => onPushToHost(h, ['site', 'study'])}
                      className="px-2 py-2 rounded-xl border border-black/[0.1] bg-white hover:border-slate-900 text-center space-y-0.5 transition"
                    >
                      <div className="flex items-center justify-center gap-1 font-semibold text-slate-900 text-[11.5px]">
                        <span className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                        {label}
                      </div>
                      <div className="text-[10px] text-slate-500">대지+스케치</div>
                    </button>
                  );
                })}
              </div>
              <div className="text-[11px] text-slate-500">
                {connectedHosts.length > 0
                  ? `연결됨: ${connectedHosts.join(', ')} — 누르면 라이브 링크로 즉시 빌드됩니다.`
                  : '연결 대기 중: 3D 프로그램에서 플러그인 [라이브 링크]를 켜거나 [파일에서 불러오기]를 사용하세요.'}
              </div>
            </div>

            {/* Built-in AI status + optional Ollama vision reading */}
            <div className="surface p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-emerald-600" /> 내장 AI 분석 활성
                </span>
                <button
                  onClick={handleLocalVisionRead}
                  disabled={aiBusy}
                  className="px-2.5 py-1 rounded-full bg-white border border-black/[0.1] text-[11px] font-medium text-slate-600 hover:border-slate-400 disabled:opacity-40"
                  title="PC에 Ollama 비전 모델이 설치되어 있을 때만 추가 해석"
                >
                  {aiBusy ? 'Ollama 해석 중...' : '+ Ollama 심화(선택)'}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Ollama 설치·구독 없이 아래에서 <strong>배치 판독 · 유사 건축 사례분석 · 실행형 설계 제언</strong>이 자동 갱신됩니다.
              </p>
              {active.aiReading && (
                <div className="text-[11.5px] text-slate-700 leading-relaxed whitespace-pre-wrap bg-[#f6f4f0] rounded-xl p-2.5 border border-black/[0.06]">
                  <div className="text-[10px] font-semibold text-slate-500 mb-1">로컬 Ollama 비전 보충 해석</div>
                  {active.aiReading}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* LIGHTWEIGHT 3D ARCHITECTURAL PHYSICAL MODEL IMAGE STUDIO (Real Meter Dimensions + Soft Shadows) */}
      <MassModelStudio
        project={project}
        currentMassing={currentMassing}
        activeStudy={active}
        onSaveRenderToMoodboard={async (dataUrl, label) => {
          const analysis = await analyzeReferenceImage(dataUrl);
          const arc = await upsertArchivedMedia({
            title: label,
            category: 'architecture',
            source: 'Local',
            imageDataUrl: dataUrl,
            analysis,
            queryHint: '3D 매스 모형 스터디',
            projectName: project.projectName,
            modelCode: project.selectedModelCode,
          });
          onUpdateProject((p) => {
            const prev = p.conceptMoodboard || [];
            return {
              ...p,
              massing: { ...(p.massing || currentMassing), massSnapshotDataUrl: dataUrl },
              conceptMoodboard: [
                {
                  id: arc.id,
                  title: label,
                  category: 'architecture' as const,
                  source: 'Local' as const,
                  imageDataUrl: dataUrl,
                  memo: analysis?.designPrompt || '3D 실측 매스 모형 스냅샷',
                  analysis,
                  addedAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
                },
                ...prev.filter((x) => x.id !== arc.id),
              ].slice(0, 18),
            };
          });
          setStatusMsg(`3D 모형 이미지 「${label}」을 무드보드와 누적 자료실에 저장했습니다.`);
        }}
      />

      {/* BUILT-IN OFFLINE AI: SKETCH DIAGNOSIS + ARCHITECTURAL PRECEDENT ANALYSIS + DESIGN ADVICE */}
      <section className="surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <BookOpen className="w-4 h-4 text-slate-800" strokeWidth={1.8} />
              <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900">
                내장 AI 스케치 사례분석 · 설계 제언
              </h3>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[11px] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                100% 내장 · Ollama 없이 즉시 작동
              </span>
            </div>
            <p className="text-[12px] text-slate-500 mt-1">
              {advice.diagnosis.partiReason}
            </p>
          </div>
          <div className="text-right text-[11px] text-slate-500">
            <div className="font-semibold text-slate-800">{advice.diagnosis.partiLabel}</div>
            <div>{advice.diagnosis.orientationLabel}</div>
          </div>
        </div>

        {/* Diagnosis metrics strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="rounded-xl bg-[#f6f4f0] border border-black/[0.06] px-3.5 py-2.5">
            <div className="text-[10.5px] text-slate-500">판독 배치 유형</div>
            <div className="font-semibold text-slate-900 mt-0.5 truncate">
              {advice.diagnosis.partiLabel.split(' (')[0]}
            </div>
          </div>
          <div className="rounded-xl bg-[#f6f4f0] border border-black/[0.06] px-3.5 py-2.5">
            <div className="text-[10.5px] text-slate-500">추정 건폐율 (법정 {project.site.bcrLimit}%)</div>
            <div
              className={`font-mono font-semibold mt-0.5 ${
                advice.diagnosis.bcrStatus === 'over'
                  ? 'text-rose-700'
                  : advice.diagnosis.bcrStatus === 'tight'
                    ? 'text-amber-700'
                    : 'text-slate-900'
              }`}
            >
              {advice.diagnosis.estimatedBcrPct}% ({advice.diagnosis.footprintSqm.toLocaleString()}㎡)
            </div>
          </div>
          <div className="rounded-xl bg-[#f6f4f0] border border-black/[0.06] px-3.5 py-2.5">
            <div className="text-[10.5px] text-slate-500">추정 연면적 (목표 {advice.diagnosis.targetGrossSqm.toLocaleString()}㎡)</div>
            <div className="font-mono font-semibold text-slate-900 mt-0.5">
              {advice.diagnosis.estimatedGrossSqm.toLocaleString()}㎡
            </div>
          </div>
          <div className="rounded-xl bg-[#f6f4f0] border border-black/[0.06] px-3.5 py-2.5">
            <div className="text-[10.5px] text-slate-500">인식 도형 구성</div>
            <div className="font-semibold text-slate-900 mt-0.5">
              매스 {advice.diagnosis.massCount} · 조닝 {advice.diagnosis.zoneCount}
              {advice.diagnosis.hasSiteTrace ? ' · 대지 ✓' : ''}
            </div>
          </div>
        </div>

        {/* Matched Architectural Precedents (Top 3) */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="text-[12.5px] font-semibold text-slate-900">
              맞춤형 유사 건축 사례분석 (Top {advice.precedents.length})
            </div>
            <span className="text-[11px] text-slate-400">
              배치유형 · 용도({currentModel.code}) · 주변환경 기반 자동 매칭
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {advice.precedents.map(({ item, reasons }) => (
              <div
                key={item.id}
                className="rounded-2xl bg-[#fdfcfa] border border-black/[0.08] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div>
                    <div className="text-[13.5px] font-semibold text-slate-900 leading-snug">{item.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {item.architect} · {item.location} ({item.year})
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {reasons.map((r, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 text-[10.5px] font-medium"
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                  <p className="text-[11.5px] text-slate-700 font-medium leading-relaxed">{item.keyCue}</p>
                  <div className="space-y-1.5 text-[11px] text-slate-600 pt-1.5 border-t border-black/[0.06] leading-relaxed">
                    <div>
                      <strong className="text-slate-800">매스:</strong> {item.lessons.mass}
                    </div>
                    <div>
                      <strong className="text-slate-800">조닝:</strong> {item.lessons.zoning}
                    </div>
                    <div>
                      <strong className="text-slate-800">외피·채광:</strong> {item.lessons.facade}
                    </div>
                  </div>
                </div>

                {item.applyPreset && (
                  <button
                    onClick={() => handleApplyPrecedent(item)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-slate-900 text-[#f6f4f0] text-[11.5px] font-medium hover:bg-slate-800 transition"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" /> 이 사례 전략 3D·대안에 적용
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Actionable Design Recommendations */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between">
            <div className="text-[12.5px] font-semibold text-slate-900 flex items-center gap-1.5">
              <Lightbulb className="w-3.5 h-3.5 text-amber-600" /> 스케치 기반 설계 개선 제언
            </div>
            <span className="text-[11px] text-slate-400">법정 기준과 계획 기준값을 구분해 제안합니다</span>
          </div>

          <div className="space-y-2">
            {advice.suggestions.map((sug) => (
              <div
                key={sug.id}
                className="rounded-xl bg-[#f6f4f0]/80 border border-black/[0.07] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {sug.severity === 'warn' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    ) : sug.severity === 'good' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    )}
                    <span className="px-2 py-0.5 rounded-full bg-white border border-black/[0.08] text-[10.5px] font-semibold text-slate-700">
                      {sug.category}
                    </span>
                    <span className="text-[12.5px] font-semibold text-slate-900">{sug.title}</span>
                  </div>
                  <p className="text-[11.5px] text-slate-600 leading-relaxed">{sug.detail}</p>
                </div>

                {sug.actionLabel && (
                  <button
                    onClick={() => handleRunSuggestion(sug)}
                    className="shrink-0 inline-flex items-center justify-center gap-1 px-3.5 py-1.5 rounded-full bg-white border border-black/[0.14] text-slate-900 text-[11.5px] font-medium hover:bg-slate-900 hover:text-[#f6f4f0] hover:border-slate-900 transition"
                  >
                    {sug.actionLabel}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
