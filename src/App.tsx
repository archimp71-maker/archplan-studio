import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import taxonomyJson from './data/taxonomy.json';
import programsJson from './data/programs.json';
import processJson from './data/process.json';
import mindmapJson from './data/mindmap.json';
import {
  AppMode,
  ChatMessage,
  MassingSettings,
  MindmapNode,
  ProcessData,
  ProgramsData,
  ProjectState,
  StudioStepId,
  TaxonomyData,
} from './types';
import { DEFAULT_LLM_CONFIG } from './utils/localLlm';
import { findParkingForMajor, synthesizeAdaptiveProgram } from './utils/briefEngine';
import { StudioInputStep } from './modules/StudioInputStep';
import { AdaptivePlanStep } from './modules/AdaptivePlanStep';
import { DesignSubTab, InteractiveDesignBoard } from './modules/InteractiveDesignBoard';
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
  const [outputSubTab, setOutputSubTab] = useState<'export' | 'reference'>('export');
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [dictOpen, setDictOpen] = useState<boolean>(false);
  const [dictTab, setDictTab] = useState<'taxonomy' | 'process' | 'concept'>('taxonomy');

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

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Clean Top Stepper Header */}
      <header className="no-print sticky top-0 z-20 h-14 bg-slate-900 text-white border-b border-slate-800 px-4 flex items-center justify-between gap-3">
        {/* Left: Brand & Project Title */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
            <Compass className="w-5 h-5 text-white" />
          </div>
          <div className="hidden sm:block shrink-0">
            <div className="font-extrabold text-xs tracking-tight leading-none">
              ArchPlan AGI <span className="text-[10px] font-bold text-emerald-300 ml-0.5">v3.0</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">100% 로컬 · 맞춤형 건축계획</div>
          </div>
          <input
            type="text"
            value={project.projectName}
            onChange={(e) => setProject((p) => ({ ...p, projectName: e.target.value }))}
            placeholder="프로젝트명"
            className="ml-1 px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-400 w-36 md:w-44 focus:outline-none focus:border-blue-400 font-semibold truncate"
          />
        </div>

        {/* Center: 4-Step Adaptive Flow */}
        <nav className="flex items-center gap-1 bg-slate-800/90 p-1 rounded-xl overflow-x-auto">
          {STEPS.map((st) => {
            const Icon = st.icon;
            const active = activeStep === st.id;
            return (
              <button
                key={st.id}
                onClick={() => {
                  setActiveStep(st.id);
                  if (st.id === 'design' && !chatOpen) setChatOpen(true);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] flex items-center justify-center font-extrabold ${
                    active ? 'bg-white text-blue-700' : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {st.num}
                </span>
                <Icon className="w-3.5 h-3.5 hidden md:block" />
                <span>{st.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: On-demand Reference Encyclopedia & Local AI Chat Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-slate-300 bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700">
            <span className="font-bold text-blue-300">{currentModel.code}</span>
            <span>·</span>
            <span className="font-mono">{Math.round(project.site.siteArea).toLocaleString()}㎡</span>
            <span>·</span>
            <span className="font-mono">{grossArea.toLocaleString()}㎡</span>
          </div>

          <button
            onClick={() => setDictOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition"
            title="건축계획 각론 · 30단계 · 164개 건축유형 · 컨셉 워크시트"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">각론·사전</span>
          </button>

          <button
            onClick={() => setChatOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              chatOpen
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-indigo-600 hover:bg-indigo-500 text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>AI 대화</span>
          </button>
        </div>
      </header>

      {/* Main Content + Right Local Conversational AI Drawer */}
      <div className="flex-1 flex flex-col lg:flex-row">
        <main className="flex-1 p-4 sm:p-5 max-w-6xl w-full mx-auto min-w-0">
          {activeStep === 'input' && (
            <StudioInputStep
              project={project}
              programsData={programsData}
              currentModel={currentModel}
              currentMassing={currentMassing}
              currentLlm={currentLlm}
              onUpdateProject={(updater) => setProject(updater)}
              onNextStep={() => setActiveStep('plan')}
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
              onSelectModel={(code) => handleSelectModel(code, false)}
              onUpdateProject={(updater) => setProject(updater)}
              onOpenChat={() => setChatOpen(true)}
              onNextStep={() => setActiveStep('output')}
            />
          )}

          {activeStep === 'output' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-bold">
                  <button
                    onClick={() => setOutputSubTab('export')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg transition ${
                      outputSubTab === 'export' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" /> 보고서 출력 · 마인드맵 · 로컬 Ollama
                  </button>
                  <button
                    onClick={() => setOutputSubTab('reference')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg transition ${
                      outputSubTab === 'reference' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" /> 건축 컨셉 자료실 · 내 PC 폴더 연동
                  </button>
                </div>
                <div className="text-[11px] text-slate-500">
                  100% 로컬 자동 저장 · PDF / Excel / DXF / OBJ / JSON 지원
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
                    setDesignSubTab('board');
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
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-50 w-full max-w-6xl h-[88vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="font-extrabold text-sm flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-amber-400" />
                  건축계획 각론 · 사전 (필요할 때만 열어 참고)
                </div>
                <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-lg text-xs font-bold">
                  <button
                    onClick={() => setDictTab('taxonomy')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md ${
                      dictTab === 'taxonomy' ? 'bg-blue-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" /> 164개 건축유형
                  </button>
                  <button
                    onClick={() => setDictTab('process')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md ${
                      dictTab === 'process' ? 'bg-blue-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" /> 30단계 프로세스
                  </button>
                  <button
                    onClick={() => setDictTab('concept')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md ${
                      dictTab === 'concept' ? 'bg-blue-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    <Lightbulb className="w-3.5 h-3.5" /> 컨셉 7단계 워크시트
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setMode((m) => (m === 'study' ? 'practice' : 'study'))}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                >
                  현재 모드: {mode === 'study' ? '스터디' : '설계 실무'}
                </button>
                <button
                  onClick={() => setDictOpen(false)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800"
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
