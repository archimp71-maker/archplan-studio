import React, { useEffect, useState } from 'react';
import {
  Building2,
  Calculator,
  ClipboardCheck,
  GitBranch,
  GraduationCap,
  Briefcase,
  Lightbulb,
  Network,
  Compass,
  Map as MapIcon,
  Box,
  Image as ImageIcon,
} from 'lucide-react';
import taxonomyJson from './data/taxonomy.json';
import programsJson from './data/programs.json';
import processJson from './data/process.json';
import mindmapJson from './data/mindmap.json';
import regulationsJson from './data/regulations.json';
import {
  AppMode,
  MassingSettings,
  MindmapNode,
  ModuleId,
  ProcessData,
  ProgramModel,
  ProgramsData,
  ProjectState,
  RoomItem,
  TaxonomyData,
  ZoneCode,
} from './types';
import { DEFAULT_LLM_CONFIG } from './utils/localLlm';
import { computePolygonArea, scalePolygonToArea } from './utils/cadastralVector';
import { ProcessModule } from './modules/ProcessModule';
import { TaxonomyModule } from './modules/TaxonomyModule';
import { SiteRegistryModule } from './modules/SiteRegistryModule';
import { SpaceProgramModule } from './modules/SpaceProgramModule';
import { ZoningModule } from './modules/ZoningModule';
import { MassingModule } from './modules/MassingModule';
import { ConceptModule } from './modules/ConceptModule';
import { ReferenceModule } from './modules/ReferenceModule';
import { MindmapExportModule } from './modules/MindmapExportModule';

const taxonomyData = taxonomyJson as unknown as TaxonomyData;
const programsData = programsJson as unknown as ProgramsData;
const processData = processJson as unknown as ProcessData;
const mindmapData = mindmapJson as unknown as MindmapNode;

const STORAGE_KEY = 'archplan_studio_state_v2';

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

function modelToRooms(model: ProgramModel): RoomItem[] {
  return model.rooms.map((r, i) => ({
    id: `${model.code}_${i}`,
    zone: (['Z1', 'Z2', 'Z3', 'Z4', 'Z5'].includes(r.zone) ? r.zone : 'Z1') as ZoneCode,
    zoneLabel: r.zoneLabel,
    name: r.name,
    qty: r.qty,
    unitArea: r.unitArea,
    calcMode: 'fixed',
    note: r.note,
  }));
}

function findParkingForMajor(majorCode: string) {
  return (
    regulationsJson.parkingStandards.find((p) => p.majorCodes.includes(majorCode)) ||
    regulationsJson.parkingStandards[1]
  );
}

function createInitialProject(modelCode = 'F2'): ProjectState {
  const model = programsData.models.find((m) => m.code === modelCode) || programsData.models[0];
  const park = findParkingForMajor(model.majorCode);
  return {
    projectName: '신규 건축계획 프로젝트',
    clientName: '',
    location: '',
    selectedModelCode: model.code,
    site: {
      zoningDistrictId: 'R2_GEN',
      parkingStandardId: park.id,
      siteArea: Math.max(500, Math.round(model.grossArea * 0.7)),
      bcrLimit: 60,
      farLimit: 200,
      floorsAbove: 4,
      parkingPerSqm: park.sqmPerSpace,
    },
    massing: { ...DEFAULT_MASSING },
    llmConfig: { ...DEFAULT_LLM_CONFIG },
    rooms: modelToRooms(model),
    grossingFactor: model.grossingFactor,
    zoning: { ...model.zoning },
    concept: {
      projectIssues: '대지 경사 및 진입 동선, 핵심 기능과 지원 기능의 분리, 자연채광 및 에너지 성능 확보',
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

const NAV_ITEMS: { id: ModuleId; label: string; short: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'process', label: '1. 통합 프로세스', short: '30단계 · 8기준', icon: ClipboardCheck },
  { id: 'taxonomy', label: '2. 유형·용도 탐색기', short: '13대·51중·164소', icon: Building2 },
  { id: 'site', label: '3. 대지·등기·지적도', short: '등기분석 · DXF/SVG', icon: MapIcon },
  { id: 'program', label: '4. 스페이스 프로그램', short: '법규 · 인원계산기', icon: Calculator },
  { id: 'zoning', label: '5. 비주얼 조닝', short: '드래그 보드 · 이론', icon: Network },
  { id: 'massing', label: '6. 단선평면·3D매스', short: 'CAD DXF · 3D · 스케치', icon: Box },
  { id: 'concept', label: '7. 컨셉·디자인요소', short: '7단계 · 매트릭스', icon: Lightbulb },
  { id: 'reference', label: '8. 레퍼런스·무드보드', short: '폴더생성 · 자료분류', icon: ImageIcon },
  { id: 'export', label: '9. 로컬LLM·내보내기', short: 'AI · 마인드맵 · PDF', icon: GitBranch },
];

export default function App() {
  const [mode, setMode] = useState<AppMode>('practice');
  const [activeModule, setActiveModule] = useState<ModuleId>('site');
  const [project, setProject] = useState<ProjectState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('archplan_studio_state_v1');
      if (saved) return JSON.parse(saved) as ProjectState;
    } catch {
      // ignore storage errors
    }
    return createInitialProject('F2');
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

  const handleSelectModel = (code: string, jumpToProgram = false) => {
    const m = programsData.models.find((x) => x.code === code);
    if (!m) return;
    const park = findParkingForMajor(m.majorCode);
    setProject((prev) => ({
      ...prev,
      selectedModelCode: m.code,
      site: {
        ...prev.site,
        parkingStandardId: park.id,
        parkingPerSqm: park.sqmPerSpace,
      },
      rooms: modelToRooms(m),
      grossingFactor: m.grossingFactor,
      zoning: { ...m.zoning },
    }));
    if (jumpToProgram) setActiveModule('program');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="no-print sticky top-0 z-20 bg-slate-900 text-white border-b border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center shadow-xs">
            <Compass className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-extrabold text-sm tracking-tight leading-none">
              ArchPlan Studio <span className="text-[10px] font-semibold text-blue-300 ml-1">v2.0</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">건축계획 스터디 · 설계 실무 · 3D 매스 · 로컬 LLM</div>
          </div>
        </div>

        {mode === 'practice' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={project.projectName}
              onChange={(e) => setProject((p) => ({ ...p, projectName: e.target.value }))}
              placeholder="프로젝트명"
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white placeholder-slate-400 w-48 focus:outline-none focus:border-blue-400 font-semibold"
            />
            <input
              type="text"
              value={project.location}
              onChange={(e) => setProject((p) => ({ ...p, location: e.target.value }))}
              placeholder="대지 위치 (등기부 연동)"
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white placeholder-slate-400 w-44 focus:outline-none focus:border-blue-400 hidden md:block"
            />
          </div>
        )}

        <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-lg text-xs font-semibold">
          <button
            onClick={() => setMode('study')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition ${
              mode === 'study' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-300 hover:text-white'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" />
            스터디 모드
          </button>
          <button
            onClick={() => setMode('practice')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition ${
              mode === 'practice' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            설계 실무 모드
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Sidebar Navigation */}
        <aside className="no-print lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-3 shrink-0">
          <nav className="flex lg:flex-col gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveModule(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-left transition shrink-0 lg:w-full ${
                    active
                      ? 'bg-blue-50 text-blue-800 border border-blue-200 shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-50 border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{item.label}</div>
                    <div className="text-[10px] text-slate-400 truncate">{item.short}</div>
                  </div>
                </button>
              );
            })}
          </nav>

          <div className="hidden lg:block mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
            <div className="font-bold text-slate-800">현재 프로젝트 요약</div>
            <div className="text-blue-700 font-semibold">
              {currentModel.code} {currentModel.title}
            </div>
            <div>
              대지 <strong className="font-mono">{Math.round(project.site.siteArea).toLocaleString()}㎡</strong> · 지상{' '}
              <strong className="font-mono">{project.site.floorsAbove}F</strong>
            </div>
            <div>
              계획 연면적{' '}
              <strong className="font-mono">
                {Math.round(
                  project.rooms.reduce((a, r) => a + r.qty * r.unitArea, 0) * project.grossingFactor
                ).toLocaleString()}
                ㎡
              </strong>
            </div>
            <div className="pt-1 text-[10px] text-slate-400">
              100% 로컬 오프라인 자동 저장
            </div>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {activeModule === 'process' && (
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

          {activeModule === 'taxonomy' && (
            <TaxonomyModule
              data={taxonomyData}
              onSelectModel={(midCode) => handleSelectModel(midCode, true)}
            />
          )}

          {activeModule === 'site' && (
            <SiteRegistryModule
              projectName={project.projectName}
              site={project.site}
              registry={project.registry}
              cadastral={project.cadastral}
              llmConfig={currentLlm}
              onChangeRegistry={(registry) => setProject((p) => ({ ...p, registry }))}
              onApplyRegistryToSite={(address, areaSqm) =>
                setProject((p) => {
                  const nextArea = areaSqm && areaSqm > 0 ? areaSqm : p.site.siteArea;
                  const nextCad = p.cadastral?.parcelMeters?.length
                    ? {
                        ...p.cadastral,
                        parcelMeters: scalePolygonToArea(p.cadastral.parcelMeters, nextArea),
                        areaSqm: computePolygonArea(scalePolygonToArea(p.cadastral.parcelMeters, nextArea)),
                      }
                    : p.cadastral;
                  return {
                    ...p,
                    location: address || p.location,
                    site: { ...p.site, siteArea: nextArea },
                    cadastral: nextCad,
                  };
                })
              }
              onChangeCadastral={(cadastral) => setProject((p) => ({ ...p, cadastral }))}
              onGoToMassing={() => setActiveModule('massing')}
            />
          )}

          {activeModule === 'program' && (
            <SpaceProgramModule
              mode={mode}
              programsData={programsData}
              taxonomyData={taxonomyData}
              selectedModelCode={project.selectedModelCode}
              onSelectModel={(code) => handleSelectModel(code, false)}
              rooms={project.rooms}
              onChangeRooms={(rooms) => setProject((p) => ({ ...p, rooms }))}
              grossingFactor={project.grossingFactor}
              onChangeGrossingFactor={(grossingFactor) => setProject((p) => ({ ...p, grossingFactor }))}
              site={project.site}
              onChangeSite={(site) => setProject((p) => ({ ...p, site }))}
              onResetModel={() => handleSelectModel(project.selectedModelCode, false)}
            />
          )}

          {activeModule === 'zoning' && (
            <ZoningModule
              mode={mode}
              programsData={programsData}
              taxonomyData={taxonomyData}
              selectedModelCode={project.selectedModelCode}
              onSelectModel={(code) => handleSelectModel(code, false)}
              zoning={project.zoning}
              onChangeZoning={(zoning) => setProject((p) => ({ ...p, zoning }))}
              onResetZoning={() => setProject((p) => ({ ...p, zoning: { ...currentModel.zoning } }))}
            />
          )}

          {activeModule === 'massing' && (
            <MassingModule
              projectName={project.projectName}
              currentModel={currentModel}
              site={project.site}
              cadastral={project.cadastral}
              massing={currentMassing}
              rooms={project.rooms}
              concept={project.concept}
              llmConfig={currentLlm}
              onChangeMassing={(massing) => setProject((p) => ({ ...p, massing }))}
            />
          )}

          {activeModule === 'concept' && (
            <ConceptModule
              mode={mode}
              data={processData}
              worksheet={project.concept}
              onChangeWorksheet={(concept) => setProject((p) => ({ ...p, concept }))}
            />
          )}

          {activeModule === 'reference' && (
            <ReferenceModule
              folderPath={project.referenceFolderPath || 'D:\\ArchPlan.Studio-2.0.0-win\\Reference_Library'}
              onChangeFolderPath={(referenceFolderPath) => setProject((p) => ({ ...p, referenceFolderPath }))}
              onSendImageToSketch={(dataUrl) => {
                setProject((p) => ({
                  ...p,
                  massing: { ...(p.massing || DEFAULT_MASSING), sketchImageDataUrl: dataUrl },
                }));
                setActiveModule('massing');
              }}
            />
          )}

          {activeModule === 'export' && (
            <MindmapExportModule
              mindmapData={mindmapData}
              processData={processData}
              project={project}
              currentModel={currentModel}
              onImportProject={(imported) => setProject(imported)}
              onChangeLlmConfig={(llmConfig) => setProject((p) => ({ ...p, llmConfig }))}
            />
          )}
        </main>
      </div>
    </div>
  );
}
