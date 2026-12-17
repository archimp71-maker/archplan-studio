import React, { useCallback, useEffect, useState } from 'react';
import {
  Compass,
  FileInput,
  SlidersHorizontal,
  LayoutGrid,
  Download,
  BookOpen,
  MessageSquare,
  X,
  ClipboardCheck,
  Building2,
  Lightbulb,
  Image as ImageIcon,
  Plug,
} from 'lucide-react';
import taxonomyJson from './data/taxonomy.json';
import programsJson from './data/programs.json';
import processJson from './data/process.json';
import mindmapJson from './data/mindmap.json';
import {
  AppMode,
  BridgeHost,
  BridgeStatus,
  ChatMessage,
  MassingSettings,
  MindmapNode,
  ProcessData,
  ProgramsData,
  ProjectState,
  SceneGroupId,
  StudioStepId,
  StudyImport,
  TaxonomyData,
} from './types';
import { DEFAULT_LLM_CONFIG } from './utils/localLlm';
import { findParkingForMajor, synthesizeAdaptiveProgram } from './utils/briefEngine';
import { buildBridgeScene } from './utils/bridgeScene';
import { StudioInputStep } from './modules/StudioInputStep';
import { AdaptivePlanStep } from './modules/AdaptivePlanStep';
import { DesignSubTab, InteractiveDesignBoard } from './modules/InteractiveDesignBoard';
import { BridgeLinkPanel } from './modules/BridgeLinkPanel';
import { DesignChatDrawer } from './components/DesignChatDrawer';
import { ProcessModule } from './modules/ProcessModule';
import { TaxonomyModule } from './modules/TaxonomyModule';
import { ConceptModule } from './modules/ConceptModule';
import { ReferenceModule } from './modules/ReferenceModule';
import { MindmapExportModule } from './modules/MindmapExportModule';

const taxonomyData = taxonomyJson as unknown as TaxonomyData;
const programsData = programsJson as unknown as ProgramsData;
const processData = processJson as unknown as ProcessData;
const mindmapData = mindmapJson as unknown as MindmapNode;

const STORAGE_KEY = 'archplan_studio_state_v3';

const DEFAULT_MASSING: MassingSettings = {
  frontSetback: 2.0,
  sideSetback: 1.0,
  rearSetback: 1.5,
  floorHeight: 3.8,
  podiumFloors: 2,
  towerInset: 1.5,
  applySolarSetback: true,
  designDevNotes: '',
};

function createInitialProject(modelCode = 'E5'): ProjectState {
  const model = programsData.models.find((m) => m.code === modelCode) || programsData.models[0];
  const park = findParkingForMajor(model.majorCode);
  const initialSite = {
    zoningDistrictId: 'R2_GEN',
    parkingStandardId: park.id,
    siteArea: 1500,
    bcrLimit: 60,
    farLimit: 200,
    floorsAbove: 3,
    parkingPerSqm: park.sqmPerSpace,
  };
  const synth = synthesizeAdaptiveProgram(undefined, model, initialSite, model.grossingFactor);

  return {
    projectName: '신규 건축계획 프로젝트',
    clientName: '',
    location: '',
    selectedModelCode: model.code,
    site: initialSite,
    massing: { ...DEFAULT_MASSING },
    llmConfig: { ...DEFAULT_LLM_CONFIG },
    rooms: synth.rooms,
    programSourceNote: synth.summaryNote,
    grossingFactor: model.grossingFactor,
    zoning: { ...model.zoning },
    envInputs: {},
    extraEnvIds: [],
    ragDocs: [],
    planLayoutType: 'double_loaded',
    corridorWidth: 2.4,
    alternatives: [],
    chatHistory: [],
    concept: {
      projectIssues: '대지 맥락 및 진입 동선, 핵심 기능과 지원 기능의 분리, 자연채광 및 에너지 성능 확보',
      problemStatement: '지역 맥락과 이용자 경험을 연결하면서 운영 효율을 극대화하는 공간 구조는 무엇인가?',
      conceptStatement: '열린 공공 마당과 위계적 공간 시퀀스',
      primaryConceptType: '프로그램·조직형',
      chingKeywords: '축(Axis), 위계(Hierarchy), 단차(Level), 투명성',
      principles: [
        { id: 'p1', code: 'P1', title: '동선 명확화', description: '이용자·직원·서비스 동선을 진입부부터 분리한다.' },
        { id: 'p2', code: 'P2', title: '공·사 위계', description: '저층부 공공 개방, 상층부 핵심 기능 집중 배치.' },
      ],
      elements: [
        { id: 'e1', code: 'E-01', category: '대지', principleCode: 'P1', element: '이중 진입 동선', spec: '전면 보행자 주출입 + 후면 6m 서비스 차량 진입' },
        { id: 'e2', code: 'E-02', category: '공간', principleCode: 'P2', element: '2개층 오픈 로비', spec: '층고 7.2m 아트리움, 자연채광 천창 도입' },
      ],
    },
    stepChecks: {},
    stepMemos: {},
  };
}

const STEPS: { id: StudioStepId; num: string; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'input', num: '1', label: '핵심 입력', icon: FileInput },
  { id: 'plan', num: '2', label: '맞춤형 계획', icon: SlidersHorizontal },
  { id: 'design', num: '3', label: '디자인 보드', icon: LayoutGrid },
  { id: 'output', num: '4', label: '출력·자료실', icon: Download },
];

export default function App() {
  const [mode, setMode] = useState<AppMode>('practice');
  const [activeStep, setActiveStep] = useState<StudioStepId>('input');
  const [designSubTab, setDesignSubTab] = useState<DesignSubTab>('board');
  const [outputSubTab, setOutputSubTab] = useState<'export' | 'reference' | 'plugins'>('export');
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [dictOpen, setDictOpen] = useState<boolean>(false);
  const [dictTab, setDictTab] = useState<'taxonomy' | 'process' | 'concept'>('taxonomy');
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus | null>(null);
  const [bridgeToast, setBridgeToast] = useState<string>('');

  const [project, setProject] = useState<ProjectState>(() => {
    try {
      const saved =
        localStorage.getItem(STORAGE_KEY) ||
        localStorage.getItem('archplan_studio_state_v2') ||
        localStorage.getItem('archplan_studio_state_v1');
      if (saved) return JSON.parse(saved) as ProjectState;
    } catch {
      // ignore storage errors
    }
    return createInitialProject('E5');
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    } catch {
      // ignore storage errors
    }
  }, [project]);

  const currentModel =
    programsData.models.find((m) => m.code === project.selectedModelCode) || programsData.models[0];
  const currentMassing = project.massing || DEFAULT_MASSING;
  const currentLlm = project.llmConfig || DEFAULT_LLM_CONFIG;

  const refreshBridgeStatus = useCallback(async () => {
    if (!window.archplanAPI?.bridgeStatus) return;
    try {
      const st = await window.archplanAPI.bridgeStatus();
      setBridgeStatus(st);
    } catch {
      /* ignore */
    }
  }, []);

  // Subscribe to host events (hello / ack / incoming selection geometry)
  useEffect(() => {
    refreshBridgeStatus();
    if (!window.archplanAPI?.onBridgeEvent) return;
    const unsub = window.archplanAPI.onBridgeEvent(({ evt, status }) => {
      setBridgeStatus(status);
      if (evt?.type === 'selection' && status?.selections?.length) {
        const latest: StudyImport = status.selections[status.selections.length - 1];
        setProject((p) => {
          const prev = p.designStudy || { sources: [] };
          const cur = prev.imports || [];
          if (cur.some((x) => x.id === latest.id)) return p;
          return {
            ...p,
            designStudy: { ...prev, imports: [...cur, latest].slice(-10) },
          };
        });
        setBridgeToast(`${latest.host.toUpperCase()}에서 폴리선 ${latest.polylines.length}개가 도착했습니다.`);
      }
    });
    return unsub;
  }, [refreshBridgeStatus]);

  // Debounced auto-publish of the 3D BridgeScene so SketchUp/CAD/Revit & offline scene.json/scene.lsp stay fresh
  useEffect(() => {
    if (!window.archplanAPI?.bridgePublish) return;
    const t = setTimeout(async () => {
      try {
        const scene = buildBridgeScene(project, currentModel);
        await window.archplanAPI?.bridgePublish?.(scene);
        const st = await window.archplanAPI?.bridgeStatus?.();
        if (st) setBridgeStatus(st);
      } catch {
        /* ignore */
      }
    }, 350);
    return () => clearTimeout(t);
  }, [project, currentModel]);

  const handlePushToHost = useCallback(
    async (host: BridgeHost | 'all', groups: SceneGroupId[]) => {
      const scene = buildBridgeScene(project, currentModel);
      if (window.archplanAPI?.bridgePublish && window.archplanAPI?.bridgeEnqueue) {
        await window.archplanAPI.bridgePublish(scene);
        await window.archplanAPI.bridgeEnqueue(host, 'build', groups, true);
        await refreshBridgeStatus();
        const label = host === 'all' ? 'SketchUp·CAD·Revit' : host.toUpperCase();
        setBridgeToast(`${label}에 ${groups.length}개 레이어 그룹 전송 완료 (라이브 링크 ON 시 자동 반영).`);
      } else {
        setBridgeToast('웹 미리보기에서는 3D 연동 탭의 통합 DXF/OBJ/scene.json 내보내기를 사용하세요. (EXE에서 라이브 연동 지원)');
      }
    },
    [project, currentModel, refreshBridgeStatus]
  );

  const handleClearHost = useCallback(
    async (host: BridgeHost | 'all', groups: SceneGroupId[]) => {
      if (window.archplanAPI?.bridgeEnqueue) {
        await window.archplanAPI.bridgeEnqueue(host, 'clear', groups, true);
        await refreshBridgeStatus();
        setBridgeToast(`${host.toUpperCase()} ArchPlan 요소 정리 명령 전송 완료.`);
      }
    },
    [refreshBridgeStatus]
  );

  const handleSelectModel = (code: string, jumpToPlan = false) => {
    const m = programsData.models.find((x) => x.code === code);
    if (!m) return;
    const park = findParkingForMajor(m.majorCode);
    setProject((prev) => {
      const nextSite = {
        ...prev.site,
        parkingStandardId: park.id,
        parkingPerSqm: park.sqmPerSpace,
      };
      // Honor Priority Rule: keep brief rooms if present, otherwise auto-adapt model to site
      const synth = synthesizeAdaptiveProgram(prev.brief, m, nextSite, m.grossingFactor);
      return {
        ...prev,
        selectedModelCode: m.code,
        site: nextSite,
        rooms: synth.rooms,
        programSourceNote: synth.summaryNote,
        grossingFactor: m.grossingFactor,
        zoning: { ...m.zoning },
      };
    });
    if (jumpToPlan) {
      setDictOpen(false);
      setActiveStep('plan');
    }
  };

  const handleApplyAgentPatch = (patch: Partial<ProjectState>, switchTab?: DesignSubTab) => {
    setProject((prev) => ({ ...prev, ...patch }));
    if (switchTab) {
      setActiveStep('design');
      setDesignSubTab(switchTab);
    }
  };

  const handleAppendChatMessages = (msgs: ChatMessage[]) => {
    setProject((prev) => ({
      ...prev,
      chatHistory: [...(prev.chatHistory || []), ...msgs].slice(-60),
    }));
  };

  const grossArea = Math.round(
    project.rooms.reduce((a, r) => a + r.qty * r.unitArea, 0) * project.grossingFactor
  );

  const activeIndex = STEPS.findIndex((s) => s.id === activeStep);

  return (
    <div className="min-h-screen flex flex-col text-slate-900">
      {/* Atelier header — quiet paper bar, hairline divider, numbered stepper (responsive for Android mobile) */}
      <header className="no-print sticky top-0 z-20 bg-[#fdfcfa]/90 backdrop-blur-md border-b border-black/[0.07]">
        <div className="h-[56px] sm:h-[60px] px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: Brand mark & project title */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 rounded-[9px] bg-slate-900 flex items-center justify-center shrink-0 shadow-xs">
              <Compass className="w-[18px] h-[18px] text-[#f6f4f0]" strokeWidth={1.6} />
            </div>
            <div className="shrink-0 leading-none">
              <div className="text-[13px] font-semibold tracking-[-0.02em] text-slate-900">
                ArchPlan <span className="font-normal text-slate-500">Studio</span>
              </div>
              <div className="text-[9.5px] sm:text-[10px] text-slate-400 mt-0.5 sm:mt-1 tracking-[0.07em] uppercase">
                v3.5 · Built-in AI + 3D
              </div>
            </div>
            <span className="hidden md:block w-px h-6 bg-black/[0.08] mx-1" />
            <input
              type="text"
              value={project.projectName}
              onChange={(e) => setProject((p) => ({ ...p, projectName: e.target.value }))}
              placeholder="프로젝트명"
              className="hidden md:block px-2 py-1 rounded-md bg-transparent border border-transparent hover:border-black/[0.08] text-[13px] text-slate-800 placeholder-slate-400 w-36 lg:w-44 focus:outline-none focus:bg-white focus:border-slate-300 font-medium truncate"
            />
          </div>

          {/* Center (Desktop): 4-step adaptive flow with progress line */}
          <nav className="hidden lg:flex items-center" aria-label="작업 단계">
            {STEPS.map((st, i) => {
              const active = activeStep === st.id;
              const done = i < activeIndex;
              return (
                <React.Fragment key={st.id}>
                  {i > 0 && (
                    <span
                      className={`w-6 xl:w-10 h-px mx-1 ${
                        i <= activeIndex ? 'bg-slate-700' : 'bg-black/[0.1]'
                      }`}
                    />
                  )}
                  <button
                    onClick={() => {
                      setActiveStep(st.id);
                      if (st.id === 'design' && !chatOpen) setChatOpen(true);
                    }}
                    aria-current={active ? 'step' : undefined}
                    className={`group inline-flex items-center gap-2 px-2.5 py-1.5 rounded-full text-[12.5px] whitespace-nowrap ${
                      active ? 'text-slate-900 font-semibold' : 'text-slate-500 hover:text-slate-800 font-medium'
                    }`}
                  >
                    <span
                      className={`w-[22px] h-[22px] rounded-full text-[10.5px] font-mono flex items-center justify-center transition ${
                        active
                          ? 'bg-slate-900 text-[#f6f4f0]'
                          : done
                          ? 'bg-slate-200 text-slate-700'
                          : 'border border-black/[0.14] text-slate-500 group-hover:border-slate-400'
                      }`}
                    >
                      {st.num}
                    </span>
                    <span>{st.label}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </nav>

          {/* Right: project summary · encyclopedia · local AI chat */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden xl:flex items-center gap-2 text-[11px] text-slate-500 pr-2 mr-1 border-r border-black/[0.07]">
              <span className="font-semibold text-slate-800">{currentModel.code}</span>
              <span className="font-mono">대지 {Math.round(project.site.siteArea).toLocaleString()}㎡</span>
              <span className="font-mono">연면적 {grossArea.toLocaleString()}㎡</span>
            </div>

            <button
              onClick={() => setDictOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full hover:bg-black/[0.04] text-[12.5px] font-medium text-slate-600 hover:text-slate-900"
              title="건축계획 각론 · 30단계 · 164개 건축유형 · 컨셉 워크시트"
            >
              <BookOpen className="w-3.5 h-3.5" strokeWidth={1.8} />
              <span className="hidden sm:inline">각론·사전</span>
            </button>

            <button
              onClick={() => setChatOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-full text-[12px] sm:text-[12.5px] font-medium ${
                chatOpen
                  ? 'bg-slate-900 text-[#f6f4f0] shadow-xs'
                  : 'bg-white text-slate-800 border border-black/[0.1] hover:border-slate-400 shadow-2xs'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.8} />
              <span>AI 대화</span>
              <span className={`w-1.5 h-1.5 rounded-full ${chatOpen ? 'bg-emerald-300' : 'bg-emerald-500'}`} />
            </button>
          </div>
        </div>

        {/* Mobile / Tablet 4-step strip (zero overlap on Android phones & tablets) */}
        <nav
          className="lg:hidden flex items-center justify-between gap-1 px-2.5 py-1.5 border-t border-black/[0.05] overflow-x-auto"
          aria-label="모바일 작업 단계"
        >
          {STEPS.map((st, i) => {
            const active = activeStep === st.id;
            const done = i < activeIndex;
            return (
              <button
                key={st.id}
                onClick={() => setActiveStep(st.id)}
                aria-current={active ? 'step' : undefined}
                className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-full text-[11.5px] whitespace-nowrap transition ${
                  active
                    ? 'bg-slate-900 text-[#f6f4f0] font-semibold shadow-xs'
                    : done
                    ? 'bg-black/[0.05] text-slate-700 font-medium'
                    : 'text-slate-500 font-medium'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[9.5px] font-mono flex items-center justify-center shrink-0 ${
                    active
                      ? 'bg-white/20 text-[#f6f4f0]'
                      : done
                      ? 'bg-slate-300 text-slate-800'
                      : 'border border-black/[0.16] text-slate-500'
                  }`}
                >
                  {st.num}
                </span>
                <span className="truncate">{st.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content + Right Local Conversational AI Drawer */}
      <div className="flex-1 flex flex-col lg:flex-row">
        <main key={activeStep} className="flex-1 px-4 sm:px-8 py-6 max-w-6xl w-full mx-auto min-w-0 animate-rise">
          {bridgeToast && (
            <div className="no-print mb-4 px-4 py-2.5 rounded-xl bg-slate-900 text-[#f6f4f0] text-xs flex items-center justify-between gap-2 shadow-sm">
              <span>{bridgeToast}</span>
              <button onClick={() => setBridgeToast('')} className="text-[11px] text-slate-300 hover:text-white">
                닫기
              </button>
            </div>
          )}

          {activeStep === 'input' && (
            <StudioInputStep
              project={project}
              programsData={programsData}
              currentModel={currentModel}
              currentMassing={currentMassing}
              currentLlm={currentLlm}
              onUpdateProject={(updater) => setProject(updater)}
              onNextStep={() => setActiveStep('plan')}
              onOpenDesignStudy={() => {
                setActiveStep('design');
                setDesignSubTab('study');
              }}
              onOpenMoodboard={() => {
                setActiveStep('design');
                setDesignSubTab('moodboard');
              }}
            />
          )}

          {activeStep === 'plan' && (
            <AdaptivePlanStep
              mode={mode}
              project={project}
              programsData={programsData}
              taxonomyData={taxonomyData}
              currentModel={currentModel}
              onSelectModel={(code) => handleSelectModel(code, false)}
              onUpdateProject={(updater) => setProject(updater)}
              onNextStep={() => {
                setActiveStep('design');
                setChatOpen(true);
              }}
            />
          )}

          {activeStep === 'design' && (
            <InteractiveDesignBoard
              mode={mode}
              activeSubTab={designSubTab}
              onChangeSubTab={setDesignSubTab}
              project={project}
              programsData={programsData}
              taxonomyData={taxonomyData}
              currentModel={currentModel}
              currentMassing={currentMassing}
              currentLlm={currentLlm}
              bridgeStatus={bridgeStatus}
              onRefreshBridge={refreshBridgeStatus}
              onPushToHost={handlePushToHost}
              onClearHost={handleClearHost}
              onSelectModel={(code) => handleSelectModel(code, false)}
              onUpdateProject={(updater) => setProject(updater)}
              onOpenChat={() => setChatOpen(true)}
              onNextStep={() => setActiveStep('output')}
            />
          )}

          {activeStep === 'output' && (
            <div className="space-y-5">
              <div>
                <div className="eyebrow">Step 04 · Output & Library</div>
                <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.03em] text-slate-900 mt-1.5">
                  출력 · 자료실 · 3D 플러그인
                </h2>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-1">
                <div className="flex flex-wrap items-center gap-1 bg-black/[0.04] p-1 rounded-full text-[12.5px] font-medium">
                  <button
                    onClick={() => setOutputSubTab('export')}
                    className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full transition ${
                      outputSubTab === 'export' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" /> 보고서 출력 · 마인드맵 · 로컬 Ollama
                  </button>
                  <button
                    onClick={() => setOutputSubTab('plugins')}
                    className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full transition ${
                      outputSubTab === 'plugins' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Plug className="w-3.5 h-3.5" /> 3D 플러그인 설치 · 연동 (SketchUp · CAD · Revit)
                  </button>
                  <button
                    onClick={() => setOutputSubTab('reference')}
                    className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full transition ${
                      outputSubTab === 'reference' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" /> 건축 컨셉 자료실 · 내 PC 폴더 연동
                  </button>
                </div>
                <div className="text-[11px] text-slate-500">
                  100% 로컬 자동 저장 · SVG / DXF / OBJ / PDF / Excel / JSON 지원
                </div>
              </div>

              {outputSubTab === 'export' ? (
                <MindmapExportModule
                  mindmapData={mindmapData}
                  processData={processData}
                  project={project}
                  currentModel={currentModel}
                  onImportProject={(imported) => setProject(imported)}
                  onChangeLlmConfig={(llmConfig) => setProject((p) => ({ ...p, llmConfig }))}
                />
              ) : outputSubTab === 'plugins' ? (
                <BridgeLinkPanel
                  project={project}
                  currentModel={currentModel}
                  bridgeStatus={bridgeStatus}
                  onRefreshBridge={refreshBridgeStatus}
                  onPushToHost={handlePushToHost}
                  onClearHost={handleClearHost}
                  onUpdateProject={(updater) => setProject(updater)}
                  onJumpToStudy={() => {
                    setActiveStep('design');
                    setDesignSubTab('study');
                  }}
                />
              ) : (
                <ReferenceModule
                  folderPath={project.referenceFolderPath || 'D:\\ArchPlan.Studio-2.0.0-win\\Reference_Library'}
                  onChangeFolderPath={(referenceFolderPath) =>
                    setProject((p) => ({ ...p, referenceFolderPath }))
                  }
                  onSendImageToSketch={(dataUrl) => {
                    setProject((p) => ({
                      ...p,
                      massing: { ...(p.massing || DEFAULT_MASSING), sketchImageDataUrl: dataUrl },
                    }));
                    setActiveStep('design');
                    setDesignSubTab('study');
                  }}
                />
              )}
            </div>
          )}
        </main>

        {/* Right Docked Local Conversational AI Drawer */}
        <DesignChatDrawer
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          project={project}
          currentModel={currentModel}
          onApplyPatch={handleApplyAgentPatch}
          onAppendMessages={handleAppendChatMessages}
          onClearHistory={() => setProject((p) => ({ ...p, chatHistory: [] }))}
        />
      </div>

      {/* On-Demand Encyclopedia Drawer / Modal (📚 각론·사전) */}
      {dictOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-sm animate-fade flex items-center justify-center p-4">
          <div className="bg-[#f6f4f0] w-full max-w-6xl h-[88vh] rounded-3xl shadow-2xl border border-black/[0.08] flex animate-rise flex-col overflow-hidden">
            <div className="bg-[#fdfcfa] border-b border-black/[0.07] px-6 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="font-semibold text-[14px] tracking-[-0.015em] text-slate-900 flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-slate-500" strokeWidth={1.8} />
                  건축계획 각론 · 사전 (필요할 때만 열어 참고)
                </div>
                <div className="flex items-center gap-1 bg-black/[0.04] p-1 rounded-full text-[12px] font-medium">
                  <button
                    onClick={() => setDictTab('taxonomy')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full transition ${
                      dictTab === 'taxonomy' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" /> 164개 건축유형
                  </button>
                  <button
                    onClick={() => setDictTab('process')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full transition ${
                      dictTab === 'process' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" /> 30단계 프로세스
                  </button>
                  <button
                    onClick={() => setDictTab('concept')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full transition ${
                      dictTab === 'concept' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Lightbulb className="w-3.5 h-3.5" /> 컨셉 7단계 워크시트
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setMode((m) => (m === 'study' ? 'practice' : 'study'))}
                  className="px-3 py-1 rounded-full border border-black/[0.1] text-[11.5px] font-medium text-slate-600 hover:border-slate-400 hover:text-slate-900"
                >
                  현재 모드: {mode === 'study' ? '스터디' : '설계 실무'}
                </button>
                <button
                  onClick={() => setDictOpen(false)}
                  className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-black/[0.05]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {dictTab === 'taxonomy' && (
                <TaxonomyModule
                  data={taxonomyData}
                  onSelectModel={(midCode) => handleSelectModel(midCode, true)}
                />
              )}
              {dictTab === 'process' && (
                <ProcessModule
                  mode={mode}
                  data={processData}
                  stepChecks={project.stepChecks}
                  stepMemos={project.stepMemos}
                  onToggleStep={(key) =>
                    setProject((p) => ({
                      ...p,
                      stepChecks: { ...p.stepChecks, [key]: !p.stepChecks[key] },
                    }))
                  }
                  onChangeMemo={(key, memo) =>
                    setProject((p) => ({
                      ...p,
                      stepMemos: { ...p.stepMemos, [key]: memo },
                    }))
                  }
                />
              )}
              {dictTab === 'concept' && (
                <ConceptModule
                  mode={mode}
                  data={processData}
                  worksheet={project.concept}
                  onChangeWorksheet={(concept) => setProject((p) => ({ ...p, concept }))}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
