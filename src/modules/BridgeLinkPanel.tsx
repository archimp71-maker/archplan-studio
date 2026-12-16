import React, { useEffect, useMemo, useState } from 'react';
import {
  Plug,
  Send,
  Trash2,
  Download,
  FolderOpen,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Copy,
  Compass,
  Layers,
  Box,
  ChevronDown,
  ChevronUp,
  FileCode2,
} from 'lucide-react';
import {
  BridgeHost,
  BridgeStatus,
  PluginDetectResult,
  ProgramModel,
  ProjectState,
  SceneGroupId,
  StudyImport,
} from '../types';
import { bridgeSceneToDxf, bridgeSceneToObj, buildBridgeScene } from '../utils/bridgeScene';
import { computePolygonArea } from '../utils/cadastralVector';

interface Props {
  project: ProjectState;
  currentModel: ProgramModel;
  bridgeStatus: BridgeStatus | null;
  onRefreshBridge: () => Promise<void>;
  onPushToHost: (host: BridgeHost | 'all', groups: SceneGroupId[]) => Promise<void>;
  onClearHost: (host: BridgeHost | 'all', groups: SceneGroupId[]) => Promise<void>;
  onUpdateProject: (updater: (prev: ProjectState) => ProjectState) => void;
  onJumpToStudy: () => void;
}

const ALL_GROUPS: { id: SceneGroupId; label: string; desc: string }[] = [
  { id: 'site', label: '대지분석', desc: '대지경계·이격선·방위표' },
  { id: 'mass', label: '매스스터디', desc: '층별 매스·일조권·레벨' },
  { id: 'zoning', label: '조닝', desc: 'Z1~Z5 영역 볼륨' },
  { id: 'program', label: '스페이스 프로그램', desc: '실별 면적 블록 배열' },
  { id: 'plan', label: '단선 평면', desc: '외벽·코어·복도·실명' },
  { id: 'study', label: '스케치 스터디', desc: '벡터화 선형·스터디 매스' },
];

const HOST_CARDS: {
  id: BridgeHost;
  title: string;
  subtitle: string;
  howTo: string[];
}[] = [
  {
    id: 'sketchup',
    title: 'SketchUp Pro',
    subtitle: '2017 ~ 2026 (.rbz 확장 프로그램)',
    howTo: [
      '아래 [플러그인 설치]를 누른 뒤 SketchUp을 재시작합니다.',
      '메뉴 [확장 프로그램 ▸ ArchPlan Bridge]에서 [라이브 링크 ON]을 켜면 여기서 보낼 때 2초 내 자동 생성됩니다.',
      'SketchUp에서 다듬은 매스를 선택하고 [선택 영역 ArchPlan으로 보내기]를 누르면 아래 수신함에 들어옵니다.',
    ],
  },
  {
    id: 'cad',
    title: 'AutoCAD · ZWCAD · BricsCAD',
    subtitle: 'AutoLISP + 자동 로드 번들 (mm/m 자동 감지)',
    howTo: [
      'AutoCAD(2013+, LT 2024+): [플러그인 설치] 후 재시작하면 자동 로드됩니다.',
      'ZWCAD / BricsCAD: 설치 후 명령창에 APPLOAD → 시작하기 세트에 LISP 파일을 1회 등록하세요.',
      '명령어: APBUILD(전체), APSITE/APMASS/APZONE/APPROG/APPLAN/APSTUDY, APLIVE, APSYNC(즉시 반영), APSEND(역전송).',
    ],
  },
  {
    id: 'revit',
    title: 'Autodesk Revit',
    subtitle: '2022 ~ 2026 (DirectShape · 자동 레벨)',
    howTo: [
      '아래 [플러그인 설치]를 누른 뒤 Revit을 재시작합니다 (처음 실행 시 "항상 로드").',
      '리본 상단 [ArchPlan ▸ 3D 연동]에서 [라이브 링크 ON]을 켜거나 [전체 빌드 / 그룹별 빌드]를 누르세요.',
      '매스는 OST_Mass DirectShape와 층별 레벨(AP 1F…)로 생성되며, 사용자 모델은 건드리지 않습니다.',
    ],
  },
];

function downloadFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const BridgeLinkPanel: React.FC<Props> = ({
  project,
  currentModel,
  bridgeStatus,
  onRefreshBridge,
  onPushToHost,
  onClearHost,
  onUpdateProject,
  onJumpToStudy,
}) => {
  const [selectedGroups, setSelectedGroups] = useState<SceneGroupId[]>([
    'site',
    'mass',
    'zoning',
    'program',
    'plan',
    'study',
  ]);
  const [detect, setDetect] = useState<PluginDetectResult | null>(null);
  const [installMsg, setInstallMsg] = useState<string>('');
  const [busyHost, setBusyHost] = useState<string | null>(null);
  const [openGuide, setOpenGuide] = useState<BridgeHost | null>(null);

  const isElectron = !!window.archplanAPI?.isElectron;

  const refreshDetect = async () => {
    if (!window.archplanAPI?.pluginsDetect) return;
    const d = await window.archplanAPI.pluginsDetect();
    setDetect(d);
  };

  useEffect(() => {
    refreshDetect();
    onRefreshBridge();
  }, []);

  const scene = useMemo(() => buildBridgeScene(project, currentModel), [project, currentModel]);

  const groupCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const g of scene.groups) {
      map[g.id] = g.layers.reduce((a, l) => a + l.items.length, 0);
    }
    return map;
  }, [scene]);

  const toggleGroup = (id: SceneGroupId) => {
    setSelectedGroups((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]
    );
  };

  const handleInstall = async (host: BridgeHost | 'all') => {
    if (!window.archplanAPI?.pluginsInstall) {
      setInstallMsg('플러그인 원클릭 설치는 Windows EXE 실행 파일에서 동작합니다.');
      return;
    }
    setBusyHost(host);
    try {
      const res = await window.archplanAPI.pluginsInstall(host);
      if (res.ok) {
        const list = res.installed?.join(', ') || (res.results ? Object.entries(res.results).filter(([, r]) => r.ok).map(([k]) => k).join(', ') : host);
        setInstallMsg(`설치 완료 (${list}). ${res.note || '해당 3D 프로그램을 다시 시작하면 반영됩니다.'}`);
      } else {
        setInstallMsg(`설치 안내: ${res.error || '대상 폴더를 찾지 못했습니다.'}`);
      }
      await refreshDetect();
    } finally {
      setBusyHost(null);
    }
  };

  const handleApplyImportAsParcel = (imp: StudyImport) => {
    const closed = imp.polylines.find((p) => p.closed && p.pts.length >= 3) || imp.polylines[0];
    if (!closed || closed.pts.length < 3) return;
    // Bridge scene (X East, Y North) -> internal cadastral (Y South)
    const pts = closed.pts.map(([x, y]) => ({ x: Math.round(x * 100) / 100, y: Math.round(-y * 100) / 100 }));
    const area = Math.round(computePolygonArea(pts));
    if (area < 5) return;
    onUpdateProject((p) => ({
      ...p,
      site: { ...p.site, siteArea: area },
      cadastral: {
        fileName: `${imp.host.toUpperCase()} 역전송 경계`,
        parcelMeters: pts,
        areaSqm: area,
        northAngleDeg: p.cadastral?.northAngleDeg || 0,
      },
    }));
    setInstallMsg(`${imp.host.toUpperCase()}에서 받은 경계를 대지경계(${area.toLocaleString()}㎡)로 적용했습니다.`);
  };

  const imports: StudyImport[] = useMemo(() => {
    const fromStatus = bridgeStatus?.selections || [];
    const fromState = project.designStudy?.imports || [];
    const map = new Map<string, StudyImport>();
    for (const s of [...fromState, ...fromStatus]) map.set(s.id, s);
    return Array.from(map.values()).slice(-6).reverse();
  }, [bridgeStatus, project.designStudy?.imports]);

  return (
    <div className="space-y-4">
      {/* Local Bridge Status Strip */}
      <div className="surface p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Plug className="w-4 h-4 text-slate-700" strokeWidth={1.8} />
            <h3 className="text-[14px] font-semibold text-slate-900">
              로컬 3D 연동 브리지 (MCP · 100% 오프라인)
            </h3>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                bridgeStatus?.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${bridgeStatus?.ok ? 'bg-emerald-500' : 'bg-slate-400'}`} />
              {bridgeStatus?.ok ? `127.0.0.1:${bridgeStatus.port} · Rev #${bridgeStatus.revision || 0}` : isElectron ? '브리지 준비 중' : '웹 미리보기 (EXE에서 자동 실행)'}
            </span>
          </div>
          <p className="text-[12px] text-slate-500">
            외부 서버 없이 내 PC 안에서만 SketchUp·AutoCAD/ZWCAD/BricsCAD·Revit과 씬을 실시간 동기화합니다. AI 대화창에서도 “스케치업에 매스 보내줘”처럼 지시할 수 있습니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleInstall('all')}
            disabled={busyHost !== null}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-slate-900 text-[#f6f4f0] text-xs font-medium hover:bg-slate-800 lift disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" /> 플러그인 일괄 설치
          </button>
          <button
            onClick={() => onPushToHost('all', selectedGroups)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-black/[0.1] text-slate-800 text-xs font-medium hover:border-slate-400"
          >
            <Send className="w-3.5 h-3.5" /> 연결된 앱 모두 전송
          </button>
          {isElectron && (
            <button
              onClick={() => window.archplanAPI?.pluginsOpenFolder?.('bundle')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-full bg-white border border-black/[0.1] text-slate-600 text-xs font-medium hover:border-slate-400"
              title="내장된 플러그인 파일 폴더 열기"
            >
              <FolderOpen className="w-3.5 h-3.5" /> 플러그인 폴더
            </button>
          )}
          <button
            onClick={() => {
              onRefreshBridge();
              refreshDetect();
            }}
            className="p-2 rounded-full bg-white border border-black/[0.1] text-slate-500 hover:text-slate-900"
            title="연결 상태 새로고침"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {installMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-white border border-black/[0.08] text-xs text-slate-700 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            {installMsg}
          </span>
          <button onClick={() => setInstallMsg('')} className="text-[11px] text-slate-400 hover:text-slate-700">
            닫기
          </button>
        </div>
      )}

      {/* Group selector */}
      <div className="surface p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[12.5px] font-semibold text-slate-900 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-slate-500" /> 전송할 건축 스터디 레이어 선택
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              onClick={() => setSelectedGroups(['site', 'mass', 'zoning', 'program', 'plan', 'study'])}
              className="px-2.5 py-0.5 rounded-full border border-black/[0.1] bg-white text-slate-600 hover:border-slate-400"
            >
              전체 선택
            </button>
            <button
              onClick={() => setSelectedGroups(['site', 'mass'])}
              className="px-2.5 py-0.5 rounded-full border border-black/[0.1] bg-white text-slate-600 hover:border-slate-400"
            >
              대지+매스만
            </button>
            <button
              onClick={() => setSelectedGroups(['site', 'study'])}
              className="px-2.5 py-0.5 rounded-full border border-black/[0.1] bg-white text-slate-600 hover:border-slate-400"
            >
              대지+스케치만
            </button>
            <label className="inline-flex items-center gap-1 ml-2 text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={project.designStudy?.planArrange === 'side_by_side'}
                onChange={(e) =>
                  onUpdateProject((p) => ({
                    ...p,
                    designStudy: {
                      ...(p.designStudy || { sources: [] }),
                      planArrange: e.target.checked ? 'side_by_side' : 'stacked',
                    },
                  }))
                }
                className="accent-slate-900"
              />
              단선 평면 층별 나란히(CAD용)
            </label>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {ALL_GROUPS.map((g) => {
            const on = selectedGroups.includes(g.id);
            const cnt = groupCounts[g.id] || 0;
            return (
              <button
                key={g.id}
                onClick={() => toggleGroup(g.id)}
                className={`p-2.5 rounded-xl border text-left transition ${
                  on
                    ? 'bg-slate-900 text-[#f6f4f0] border-slate-900'
                    : 'bg-white text-slate-600 border-black/[0.08] hover:border-slate-400'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold">{g.label}</span>
                  <span className={`text-[10px] font-mono ${on ? 'text-slate-300' : 'text-slate-400'}`}>{cnt}</span>
                </div>
                <div className={`text-[10.5px] mt-0.5 truncate ${on ? 'text-slate-300' : 'text-slate-400'}`}>
                  {g.desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3 Host Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {HOST_CARDS.map((card) => {
          const hs = bridgeStatus?.hosts?.[card.id];
          const connected = !!hs?.connected;
          const isOpen = openGuide === card.id;

          let installBadge = 'EXE 내장';
          if (detect) {
            if (card.id === 'sketchup') {
              const ins = detect.sketchup.versions.filter((v) => v.installed).map((v) => v.version);
              installBadge = ins.length ? `설치됨 (${ins.join(', ')})` : detect.sketchup.versions.length ? '미설치' : '.rbz 내장';
            } else if (card.id === 'cad') {
              installBadge = detect.cad.autocadBundleInstalled || detect.cad.lspInstalled ? '설치됨' : '미설치';
            } else if (card.id === 'revit') {
              const ins = detect.revit.filter((r) => r.installed).map((r) => r.year);
              installBadge = ins.length ? `설치됨 (${ins.join(', ')})` : `${detect.bundled.revitYears.length}개 버전 내장`;
            }
          }

          return (
            <div key={card.id} className="surface p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[14px] font-semibold text-slate-900 flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                      {card.title}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{card.subtitle}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                      connected ? 'bg-emerald-50 text-emerald-800' : 'bg-black/[0.04] text-slate-600'
                    }`}
                  >
                    {connected ? hs?.product || '연결됨' : installBadge}
                  </span>
                </div>

                {hs?.lastAck && (
                  <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-[#f6f4f0] text-slate-700 flex items-center gap-1.5">
                    {hs.lastAck.ok ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3 h-3 text-rose-600 shrink-0" />
                    )}
                    <span className="truncate">{hs.lastAck.message}</span>
                  </div>
                )}

                {card.id === 'cad' && detect?.cad.lspInstalled && (
                  <div className="text-[10.5px] bg-[#f6f4f0] rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-1 font-mono text-slate-600">
                    <span className="truncate" title={detect.cad.lspPath}>
                      {detect.cad.lspPath}
                    </span>
                    <button
                      onClick={() => {
                        navigator.clipboard?.writeText(detect.cad.lspPath);
                        setInstallMsg('ZWCAD/BricsCAD용 LISP 경로를 복사했습니다.');
                      }}
                      className="shrink-0 p-1 hover:text-slate-900"
                      title="경로 복사"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  </div>
                )}

                <button
                  onClick={() => setOpenGuide(isOpen ? null : card.id)}
                  className="text-[11px] text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
                >
                  사용 방법 {isOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
                {isOpen && (
                  <ul className="text-[11px] text-slate-600 space-y-1 pl-3 list-disc leading-relaxed">
                    {card.howTo.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-black/[0.06]">
                <button
                  onClick={() => onPushToHost(card.id, selectedGroups)}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-full bg-slate-900 text-[#f6f4f0] text-xs font-medium hover:bg-slate-800"
                >
                  <Send className="w-3 h-3" /> 보내기
                </button>
                <button
                  onClick={() => handleInstall(card.id)}
                  disabled={busyHost !== null}
                  className="px-3 py-1.5 rounded-full bg-white border border-black/[0.1] text-slate-700 text-xs font-medium hover:border-slate-400 disabled:opacity-40"
                >
                  {busyHost === card.id ? '설치 중...' : '플러그인 설치'}
                </button>
                <button
                  onClick={() => onClearHost(card.id, selectedGroups)}
                  className="p-1.5 rounded-full bg-white border border-black/[0.1] text-slate-400 hover:text-rose-600"
                  title="ArchPlan 요소 지우기"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Incoming Selections (3D -> ArchPlan) + Offline File Exports */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="surface p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-900">3D 프로그램에서 받은 형상 (역전송 수신함)</span>
            <button onClick={onJumpToStudy} className="text-[11px] text-blue-700 hover:underline">
              스케치·벡터 스터디 열기
            </button>
          </div>
          {imports.length === 0 ? (
            <p className="text-[11.5px] text-slate-500">
              SketchUp [선택 영역 보내기], CAD `APSEND`, Revit [선택 보내기]를 실행하면 대지경계나 매스 외곽선이 여기 도착합니다.
            </p>
          ) : (
            <div className="space-y-2">
              {imports.map((imp) => (
                <div
                  key={imp.id}
                  className="p-2.5 rounded-xl bg-[#f6f4f0] border border-black/[0.06] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800">
                      {imp.host.toUpperCase()} · 폴리선 {imp.polylines.length}개
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{imp.note || imp.at}</div>
                  </div>
                  <button
                    onClick={() => handleApplyImportAsParcel(imp)}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-black/[0.1] text-[11px] font-medium text-slate-800 hover:border-slate-900"
                  >
                    <Compass className="w-3 h-3" /> 대지경계 적용
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="surface p-4 space-y-2.5 text-xs">
          <div className="font-semibold text-slate-900">플러그인 없이 바로 열기 (오프라인 파일 내보내기)</div>
          <p className="text-[11.5px] text-slate-500">
            선택한 {selectedGroups.length}개 레이어 그룹을 통합 파일로 내려받아 AutoCAD·ZWCAD·SketchUp·Revit·Rhino에서 바로 열 수 있습니다.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              onClick={() =>
                downloadFile(
                  `${project.projectName || 'archplan'}_all.dxf`,
                  bridgeSceneToDxf(scene, selectedGroups)
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-black/[0.1] text-slate-800 font-medium hover:border-slate-400"
            >
              <FileCode2 className="w-3.5 h-3.5" /> 통합 DXF (CAD·SketchUp)
            </button>
            <button
              onClick={() =>
                downloadFile(
                  `${project.projectName || 'archplan'}_3d.obj`,
                  bridgeSceneToObj(scene, selectedGroups)
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-black/[0.1] text-slate-800 font-medium hover:border-slate-400"
            >
              <Box className="w-3.5 h-3.5" /> 통합 3D OBJ
            </button>
            <button
              onClick={() =>
                downloadFile(
                  'scene.json',
                  JSON.stringify(scene, null, 2),
                  'application/json;charset=utf-8'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-black/[0.1] text-slate-700 font-medium hover:border-slate-400"
            >
              <Download className="w-3.5 h-3.5" /> scene.json (오프라인 브리지)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
