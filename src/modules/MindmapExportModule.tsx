import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  FileText,
  Download,
  Upload,
  Search,
  GitBranch,
  CheckCircle2,
  Cpu,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { LocalLLMConfig, MindmapNode, ProcessData, ProgramModel, ProjectState } from '../types';
import { MermaidBox } from '../components/MermaidBox';
import { DEFAULT_LLM_CONFIG, listLocalModels, runLocalLlm } from '../utils/localLlm';
import { saveDataUrlDownload, saveTextDownload } from '../utils/fileSave';

interface Props {
  mindmapData: MindmapNode;
  processData: ProcessData;
  project: ProjectState;
  currentModel: ProgramModel;
  onImportProject: (p: ProjectState) => void;
  onChangeLlmConfig: (cfg: LocalLLMConfig) => void;
}

interface FlatNode {
  id: string;
  node: MindmapNode;
  depth: number;
  branchIdx: number;
  path: string[];
}

const BRANCH_COLORS = [
  '#2563eb', '#16a34a', '#dc2626', '#9333ea', '#0891b2',
  '#ea580c', '#4f46e5', '#d97706', '#db2777', '#0f766e',
];

export const MindmapExportModule: React.FC<Props> = ({
  mindmapData,
  processData,
  project,
  currentModel,
  onImportProject,
  onChangeLlmConfig,
}) => {
  const [tab, setTab] = useState<'export' | 'llm' | 'mindmap'>('export');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [llmConnected, setLlmConnected] = useState<boolean | null>(null);
  const [llmBusy, setLlmBusy] = useState(false);
  const [llmPrompt, setLlmPrompt] = useState('현재 프로젝트의 대지·법규·스페이스 프로그램·조닝·3D 매스를 종합 검토하고 보완점을 5가지로 정리해 주세요.');
  const [llmReply, setLlmReply] = useState('');

  const llmConfig = project.llmConfig || DEFAULT_LLM_CONFIG;

  const checkLlm = async () => {
    setLlmBusy(true);
    const res = await listLocalModels(llmConfig);
    setLlmBusy(false);
    setLlmConnected(res.ok);
    setAvailableModels(res.models);
    if (res.ok && res.models.length > 0 && !res.models.includes(llmConfig.model)) {
      onChangeLlmConfig({ ...llmConfig, model: res.models[0] });
    }
    setStatusMsg(
      res.ok
        ? `로컬 LLM 연결 성공 — 설치된 모델 ${res.models.length}개 감지`
        : `로컬 Ollama 미실행 상태입니다. 별도 설치 없이도 내장 오프라인 건축 분석 엔진으로 즉시 검토할 수 있습니다.`
    );
  };

  const askLocalLlm = async () => {
    setLlmBusy(true);
    const context = [
      `프로젝트: ${project.projectName} (${currentModel.code} ${currentModel.title})`,
      `위치: ${project.location || '미지정'} / 대지면적: ${project.site.siteArea}㎡ / 건폐율 한도: ${project.site.bcrLimit}% / 용적률 한도: ${project.site.farLimit}% / 지상 ${project.site.floorsAbove}층`,
      `계획 연면적: ${grossArea}㎡ (순면적 ${Math.round(netArea)}㎡, 그로싱 ×${project.grossingFactor})`,
      project.registry ? `등기부등본: 지목 ${project.registry.landCategory}, 갑구 ${project.registry.ownershipSummary}, 을구 ${project.registry.encumbranceSummary}` : '등기부등본: 미첨부',
      `조닝: 수평(${project.zoning.horizontal}) / 수직(${project.zoning.vertical})`,
      `컨셉: ${project.concept.conceptStatement} (${project.concept.primaryConceptType})`,
    ].join('\n');

    const res = await runLocalLlm(
      llmConfig,
      '당신은 한국 건축계획·법규·설계 실무 전문 AI 비서입니다. 주어진 프로젝트 데이터를 바탕으로 실무적이고 구체적인 조언을 한국어로 제공하세요.',
      `${context}\n\n[질문]\n${llmPrompt}`
    );
    setLlmBusy(false);
    if (res.ok) {
      setLlmReply(res.text);
    } else {
      const maxFarArea = Math.round((project.site.siteArea * project.site.farLimit) / 100);
      const maxBcrArea = Math.round((project.site.siteArea * project.site.bcrLimit) / 100);
      const avgFloor = Math.round(grossArea / Math.max(1, project.site.floorsAbove));
      const reqParking = Math.ceil(grossArea / Math.max(1, project.site.parkingPerSqm));
      const farOk = grossArea <= maxFarArea;
      const bcrOk = avgFloor <= maxBcrArea;
      setLlmReply(
        [
          `[내장 오프라인 건축계획 종합 검토 — ${project.projectName}]`,
          `1. 규모·법규 적합성: 계획 연면적 ${grossArea.toLocaleString()}㎡ vs 용적률 허용 ${maxFarArea.toLocaleString()}㎡ (${farOk ? '적합' : '초과 → 규모/층수 조정 필요'}) · 기준층 평균 ${avgFloor.toLocaleString()}㎡ vs 건폐율 허용 ${maxBcrArea.toLocaleString()}㎡ (${bcrOk ? '적합' : '초과 → 상층부 증축/이격 검토'})`,
          `2. 스페이스 프로그램 (${project.rooms.length}개 실): 순면적 ${Math.round(netArea).toLocaleString()}㎡ + 공용·코어 ${Math.round(coreArea).toLocaleString()}㎡ (그로싱 ×${project.grossingFactor.toFixed(2)}). ${project.brief?.targetGrossArea ? `요구서 목표 연면적(${Math.round(project.brief.targetGrossArea).toLocaleString()}㎡) 대비 오차 ${Math.round(((grossArea - project.brief.targetGrossArea) / project.brief.targetGrossArea) * 100)}%` : '대지 허용 규모 기준 자동 산정 완료'}`,
          `3. 주차·동선 계획: 예상 법정 주차 ${reqParking}대(1대/${project.site.parkingPerSqm}㎡). 보행 주출입구와 차량·하역 동선을 대지 전면에서 명확히 분리 권장.`,
          `4. 조닝·매스 연계: 수평(${project.zoning.horizontal}) · 수직(${project.zoning.vertical}) 원칙을 유지하고 지상 ${project.site.floorsAbove}층 매스의 북측 일조권 단차를 테라스·휴게공간으로 전환하세요.`,
          `5. 컨셉 구현: "${project.concept.conceptStatement}" 구현을 위해 저층 공용부 개방률과 자연채광 아트리움을 단선 계획평면(.DXF) 및 3D 매스(.OBJ)에서 우선 검증하세요.`,
        ].join('\n\n')
      );
      setStatusMsg('로컬 Ollama 미실행 → 내장 오프라인 건축 종합 검토를 생성했습니다.');
    }
  };

  // Mindmap state
  const [mmQuery, setMmQuery] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ root: true });
  const [selectedNode, setSelectedNode] = useState<FlatNode>({
    id: 'root',
    node: mindmapData,
    depth: 0,
    branchIdx: 0,
    path: [mindmapData.t],
  });

  const netArea = project.rooms.reduce((a, r) => a + r.qty * r.unitArea, 0);
  const grossArea = Math.round(netArea * project.grossingFactor);
  const coreArea = Math.max(0, grossArea - netArea);

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Overview
    const overviewRows = [
      ['항목', '내용'],
      ['프로젝트명', project.projectName],
      ['발주처', project.clientName || '-'],
      ['대지 위치', project.location || '-'],
      ['선택 건축유형', `${currentModel.code} ${currentModel.title}`],
      ['기준 모델', currentModel.baseModel],
      ['대지면적 (㎡)', project.site.siteArea],
      ['건폐율 한도 (%)', project.site.bcrLimit],
      ['용적률 한도 (%)', project.site.farLimit],
      ['계획 순면적 (㎡)', Math.round(netArea)],
      ['그로싱 계수', project.grossingFactor],
      ['계획 연면적 (㎡)', grossArea],
      ['예상 법정 주차대수 (대)', Math.ceil(grossArea / Math.max(1, project.site.parkingPerSqm))],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(overviewRows), '1_프로젝트개요');

    // Sheet 2: Space Program
    const progRows: (string | number)[][] = [
      ['존', '실명', '수량', '실당면적(㎡)', '소계(㎡)', '산정근거·비고'],
      ...project.rooms.map((r) => [r.zoneLabel, r.name, r.qty, r.unitArea, Math.round(r.qty * r.unitArea), r.note]),
      ['순면적 합계', '', '', '', Math.round(netArea), ''],
      ['공용·코어·벽체', `그로싱 ×${project.grossingFactor.toFixed(2)}`, '', '', Math.round(coreArea), '복도·계단·EV·벽체·샤프트'],
      ['계획 연면적', '', '', '', grossArea, `약 ${(grossArea / 3.3058).toFixed(0)}평`],
      ['Z6 외부(별도)', currentModel.externalNote, '', '', Math.round(currentModel.externalArea), '연면적 제외'],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(progRows), '2_스페이스프로그램');

    // Sheet 3: Zoning
    const zoningRows = [
      ['조닝 축', '계획 내용'],
      ['수평 조닝', project.zoning.horizontal],
      ['수직 조닝', project.zoning.vertical],
      ['동선 분리', project.zoning.circulation],
      ['인접 관계', project.zoning.adjacency],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(zoningRows), '3_조닝계획');

    // Sheet 4: Concept & Design Elements
    const conceptRows: string[][] = [
      ['구분', '코드', '분류/연결원칙', '내용/디자인요소', '사양'],
      ['핵심 이슈', '-', '-', project.concept.projectIssues, ''],
      ['문제 정의', '-', '-', project.concept.problemStatement, ''],
      ['컨셉 문장', '-', project.concept.primaryConceptType, project.concept.conceptStatement, project.concept.chingKeywords],
      ...project.concept.principles.map((p) => ['디자인 원칙', p.code, '-', p.title, p.description]),
      ...project.concept.elements.map((e) => ['디자인 요소', e.code, `${e.category} / ${e.principleCode}`, e.element, e.spec]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(conceptRows), '4_컨셉_디자인요소');

    // Sheet 5: 30-step Checklist
    const checkRows: string[][] = [['그룹', '단계', '완료여부', '실무 메모']];
    (processData.master30.c || []).forEach((g, gi) => {
      (g.c || []).forEach((st, si) => {
        const key = `${gi}-${si}`;
        checkRows.push([g.t, st.t, project.stepChecks[key] ? '완료' : '미완료', project.stepMemos[key] || '']);
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(checkRows), '5_30단계체크리스트');

    const safeName = (project.projectName || 'ArchPlan').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');
    const fileName = `${safeName}_스페이스프로그램.xlsx`;
    const isAndroidBridge = Boolean((window as unknown as { ArchPlanAndroid?: { saveFile?: unknown } }).ArchPlanAndroid?.saveFile);
    if (isAndroidBridge) {
      const b64 = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
      const savedPath = saveDataUrlDownload(
        fileName,
        `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${b64}`
      );
      setStatusMsg(savedPath ? `Android Excel 저장 완료: ${savedPath}` : `Excel(${fileName}) 파일이 생성되었습니다.`);
    } else {
      XLSX.writeFile(wb, fileName);
      setStatusMsg('Excel(.xlsx) 파일이 생성되었습니다.');
    }
  };

  const handleExportPDF = async () => {
    const safeName = (project.projectName || 'ArchPlan').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');
    const isAndroidBridge = Boolean((window as unknown as { ArchPlanAndroid?: { saveFile?: unknown } }).ArchPlanAndroid?.saveFile);
    if (window.archplanAPI?.isElectron) {
      const res = await window.archplanAPI.exportPDF(`${safeName}_기획보고서.pdf`);
      if (res.ok) setStatusMsg(`PDF 저장 완료: ${res.filePath}`);
      else if (!res.canceled) setStatusMsg(`PDF 저장 실패: ${res.error}`);
    } else if (isAndroidBridge) {
      const roomRowsHtml = project.rooms
        .map(
          (r) =>
            `<tr><td>${r.zoneLabel}</td><td>${r.name}</td><td style="text-align:right">${r.qty}</td><td style="text-align:right">${r.unitArea}</td><td style="text-align:right">${Math.round(r.qty * r.unitArea)}</td><td>${r.note || ''}</td></tr>`
        )
        .join('');
      const reportHtml = `<!doctype html><html lang="ko"><head><meta charset="utf-8"/><title>${project.projectName} 건축기획 보고서</title><style>body{font-family:sans-serif;max-width:860px;margin:24px auto;padding:0 16px;color:#111}h1{font-size:22px;border-bottom:2px solid #111;padding-bottom:8px}h2{font-size:15px;margin-top:20px;color:#1d4ed8}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px}th{background:#f1f5f9;text-align:left}</style></head><body><h1>${project.projectName} — 건축기획 보고서</h1><p><strong>발주처:</strong> ${project.clientName || '-'} | <strong>위치:</strong> ${project.location || '-'} | <strong>유형:</strong> ${currentModel.code} ${currentModel.title}</p><p><strong>대지면적:</strong> ${project.site.siteArea.toLocaleString()}㎡ | <strong>건폐/용적:</strong> ${project.site.bcrLimit}% / ${project.site.farLimit}% | <strong>규모:</strong> 지상 ${project.site.floorsAbove}층 | <strong>계획 연면적:</strong> ${grossArea.toLocaleString()}㎡ (순 ${Math.round(netArea).toLocaleString()}㎡)</p><h2>1. 핵심 컨셉</h2><p>${project.concept.conceptStatement}</p><h2>2. 조닝 계획</h2><ul><li>수평: ${project.zoning.horizontal}</li><li>수직: ${project.zoning.vertical}</li><li>동선: ${project.zoning.circulation}</li></ul><h2>3. 스페이스 프로그램 (${project.rooms.length}개 실)</h2><table><thead><tr><th>존</th><th>실명</th><th>수량</th><th>단위(㎡)</th><th>합계(㎡)</th><th>비고</th></tr></thead><tbody>${roomRowsHtml}</tbody></table></body></html>`;
      const savedPath = saveTextDownload(`${safeName}_기획보고서.html`, reportHtml, 'text/html;charset=utf-8');
      setStatusMsg(savedPath ? `Android 인쇄용 기획보고서 저장 완료: ${savedPath}` : '인쇄용 기획보고서(.html)를 저장했습니다.');
    } else {
      window.print();
      setStatusMsg('브라우저 인쇄(PDF 저장) 대화상자를 열었습니다.');
    }
  };

  const handleSaveJson = async () => {
    const safeName = (project.projectName || 'ArchPlan').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');
    const content = JSON.stringify(project, null, 2);
    if (window.archplanAPI?.isElectron) {
      const res = await window.archplanAPI.saveProject(`${safeName}.archplan.json`, content);
      if (res.ok) setStatusMsg(`프로젝트 저장 완료: ${res.filePath}`);
    } else {
      const savedPath = saveTextDownload(`${safeName}.archplan.json`, content, 'application/json;charset=utf-8');
      setStatusMsg(
        savedPath
          ? `Android 프로젝트 파일 저장 완료: ${savedPath}`
          : '프로젝트 파일(.archplan.json)을 다운로드했습니다.'
      );
    }
  };

  const handleLoadJson = async (e?: React.ChangeEvent<HTMLInputElement>) => {
    if (window.archplanAPI?.isElectron && !e) {
      const res = await window.archplanAPI.openProject();
      if (res.ok && res.content) {
        onImportProject(JSON.parse(res.content));
        setStatusMsg(`프로젝트를 불러왔습니다: ${res.filePath}`);
      }
      return;
    }
    const file = e?.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onImportProject(JSON.parse(text));
    setStatusMsg(`프로젝트를 불러왔습니다: ${file.name}`);
  };

  // Mindmap search & level helpers
  const setLevel = (maxDepth: number) => {
    const next: Record<string, boolean> = {};
    const walk = (n: MindmapNode, id: string, depth: number) => {
      if (depth < maxDepth) next[id] = true;
      (n.c || []).forEach((ch, i) => walk(ch, `${id}.${i}`, depth + 1));
    };
    walk(mindmapData, 'root', 0);
    setExpanded(next);
  };

  const matchesSearch = useMemo(() => {
    const q = mmQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    const hits = new Set<string>();
    const walk = (n: MindmapNode, id: string): boolean => {
      const text = (n.t + ' ' + (Array.isArray(n.d) ? n.d.join(' ') : n.d || '')).toLowerCase();
      let hit = text.includes(q);
      (n.c || []).forEach((ch, i) => {
        if (walk(ch, `${id}.${i}`)) hit = true;
      });
      if (hit) hits.add(id);
      return hit;
    };
    walk(mindmapData, 'root');
    return hits;
  }, [mmQuery, mindmapData]);

  const renderTreeNode = (node: MindmapNode, id: string, depth: number, branchIdx: number, path: string[]) => {
    const q = mmQuery.trim();
    if (q && !matchesSearch.has(id)) return null;
    const hasKids = (node.c || []).length > 0;
    const isOpen = q ? true : !!expanded[id];
    const color = depth === 0 ? '#1d4ed8' : BRANCH_COLORS[branchIdx % BRANCH_COLORS.length];
    const isSel = selectedNode.id === id;

    return (
      <div key={id} className="select-none">
        <div className="flex items-center gap-1.5 py-1">
          {hasKids ? (
            <button
              onClick={() => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }))}
              className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold border shrink-0"
              style={{ borderColor: color, color: isOpen ? color : '#fff', background: isOpen ? '#fff' : color }}
            >
              {isOpen ? '−' : node.c!.length}
            </button>
          ) : (
            <span className="w-5 h-5 flex items-center justify-center shrink-0">
              <span className="w-2 h-2 rounded-full" style={{ background: color }} />
            </span>
          )}
          <button
            onClick={() => setSelectedNode({ id, node, depth, branchIdx, path })}
            className={`text-left px-2.5 py-1 rounded-lg text-xs transition border ${
              isSel ? 'ring-2 ring-blue-500 font-bold bg-blue-50' : 'bg-white hover:bg-slate-50'
            }`}
            style={{ borderColor: depth <= 1 ? color : '#e2e8f0' }}
          >
            {node.t}
          </button>
        </div>
        {hasKids && isOpen && (
          <div className="ml-5 pl-3 border-l-2 space-y-0.5" style={{ borderColor: color + '44' }}>
            {node.c!.map((ch, idx) =>
              renderTreeNode(ch, `${id}.${idx}`, depth + 1, depth === 0 ? idx : branchIdx, [...path, ch.t])
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-blue-600" />
            로컬 LLM (오프라인 AI) · 마인드맵 · 보고서 내보내기
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            내 PC 독립 실행 로컬 LLM(Ollama/LM Studio) 연동 · 10가지 통합 마인드맵 · Excel/PDF 보고서 출력
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-lg text-xs font-medium">
          <button
            onClick={() => setTab('export')}
            className={`px-3 py-1.5 rounded-md transition ${tab === 'export' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            실무 보고서 · 내보내기
          </button>
          <button
            onClick={() => setTab('llm')}
            className={`px-3 py-1.5 rounded-md transition inline-flex items-center gap-1 ${tab === 'llm' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            <Cpu className="w-3.5 h-3.5" /> 로컬 LLM 설정·비서
          </button>
          <button
            onClick={() => setTab('mindmap')}
            className={`px-3 py-1.5 rounded-md transition ${tab === 'mindmap' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            통합 마인드맵 (10가지)
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="no-print flex items-center gap-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-4 py-2.5 rounded-xl">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {statusMsg}
        </div>
      )}

      {tab === 'llm' && (
        <div className="space-y-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-indigo-600" />
                  컴퓨터 독립 실행용 로컬 LLM 연결 (100% 오프라인 · 데이터 외부 유출 없음)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  PC에 Ollama 또는 LM Studio가 실행 중이면 인터넷 없이 등기부등본·법규·3D 매스·컨셉 스케치를 AI로 분석합니다.
                </p>
              </div>
              <button
                onClick={checkLlm}
                disabled={llmBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${llmBusy ? 'animate-spin' : ''}`} />
                로컬 LLM 연결 확인
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">로컬 엔진 종류</label>
                <select
                  value={llmConfig.provider}
                  onChange={(e) => {
                    const p = e.target.value as LocalLLMConfig['provider'];
                    onChangeLlmConfig({
                      ...llmConfig,
                      provider: p,
                      endpoint: p === 'ollama' ? 'http://127.0.0.1:11434' : 'http://127.0.0.1:1234/v1',
                    });
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="ollama">Ollama (권장 — 기본 포트 11434)</option>
                  <option value="openai_compat">LM Studio / OpenAI 호환 로컬 API (1234)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">로컬 서버 주소</label>
                <input
                  type="text"
                  value={llmConfig.endpoint}
                  onChange={(e) => onChangeLlmConfig({ ...llmConfig, endpoint: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">사용할 로컬 모델명</label>
                {availableModels.length > 0 ? (
                  <select
                    value={llmConfig.model}
                    onChange={(e) => onChangeLlmConfig({ ...llmConfig, model: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-indigo-300 bg-indigo-50 font-mono font-bold"
                  >
                    {availableModels.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={llmConfig.model}
                    onChange={(e) => onChangeLlmConfig({ ...llmConfig, model: e.target.value })}
                    placeholder="예: qwen2.5:7b 또는 gemma3:4b"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                  />
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
              <div className="font-bold text-slate-900">
                Windows PC 최초 1회 오프라인 LLM 설치 방법 (무료 · 3분):
              </div>
              <div>1. <strong>ollama.com</strong> 에서 Windows용 Ollama 설치 후 실행</div>
              <div>2. 명령 프롬프트(CMD)에서 한국어·건축 분석용 모델 1회 다운로드: <code className="px-1.5 py-0.5 rounded bg-slate-200 font-mono">ollama pull qwen2.5:7b</code> (스케치 이미지 분석까지 하려면 <code className="px-1.5 py-0.5 rounded bg-slate-200 font-mono">ollama pull gemma3:4b</code>)</div>
              <div>3. 이후 인터넷을 끊어도 본 프로그램이 내 컴퓨터의 로컬 LLM으로 등기부등본·매스·컨셉을 독립 분석합니다.</div>
              {llmConnected !== null && (
                <div className={`pt-1 font-bold ${llmConnected ? 'text-emerald-700' : 'text-amber-700'}`}>
                  현재 상태: {llmConnected ? `● 연결됨 (${availableModels.length}개 모델 사용 가능)` : '○ 대기 중 (Ollama 미실행 — 기본 규칙 기반 기능은 LLM 없이도 100% 정상 작동)'}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              프로젝트 종합 AI 건축기획 비서 (현재 대지·등기·면적·조닝 자동 주입)
            </div>
            <textarea
              rows={3}
              value={llmPrompt}
              onChange={(e) => setLlmPrompt(e.target.value)}
              className="w-full text-xs p-3 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-400"
            />
            <button
              onClick={askLocalLlm}
              disabled={llmBusy}
              className="px-4 py-2 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800 disabled:opacity-50"
            >
              {llmBusy ? '로컬 LLM 추론 중...' : '로컬 LLM에 종합 검토 요청'}
            </button>
            {llmReply && (
              <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                {llmReply}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'export' && (
        <div className="space-y-5">
          {/* Action bar */}
          <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              onClick={handleExportExcel}
              className="flex items-center gap-3 p-4 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 transition shadow-xs text-left"
            >
              <FileSpreadsheet className="w-7 h-7 shrink-0" />
              <div>
                <div className="font-bold text-sm">Excel 면적표 (.xlsx)</div>
                <div className="text-[11px] opacity-90">5개 시트 (개요·면적·조닝·컨셉·체크)</div>
              </div>
            </button>
            <button
              onClick={handleExportPDF}
              className="flex items-center gap-3 p-4 rounded-xl bg-blue-600 text-white hover:bg-blue-700 transition shadow-xs text-left"
            >
              <FileText className="w-7 h-7 shrink-0" />
              <div>
                <div className="font-bold text-sm">PDF 기획보고서</div>
                <div className="text-[11px] opacity-90">아래 A4 보고서 그대로 인쇄/저장</div>
              </div>
            </button>
            <button
              onClick={handleSaveJson}
              className="flex items-center gap-3 p-4 rounded-xl bg-slate-800 text-white hover:bg-slate-900 transition shadow-xs text-left"
            >
              <Download className="w-7 h-7 shrink-0" />
              <div>
                <div className="font-bold text-sm">프로젝트 저장 (.archplan)</div>
                <div className="text-[11px] opacity-90">모든 입력·수정 내역 JSON 저장</div>
              </div>
            </button>
            {window.archplanAPI?.isElectron ? (
              <button
                onClick={() => handleLoadJson()}
                className="flex items-center gap-3 p-4 rounded-xl bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 transition shadow-xs text-left"
              >
                <Upload className="w-7 h-7 shrink-0 text-blue-600" />
                <div>
                  <div className="font-bold text-sm">프로젝트 불러오기</div>
                  <div className="text-[11px] text-slate-500">.archplan.json 파일 열기</div>
                </div>
              </button>
            ) : (
              <label className="flex items-center gap-3 p-4 rounded-xl bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 transition shadow-xs text-left cursor-pointer">
                <Upload className="w-7 h-7 shrink-0 text-blue-600" />
                <div>
                  <div className="font-bold text-sm">프로젝트 불러오기</div>
                  <div className="text-[11px] text-slate-500">.archplan.json 파일 선택</div>
                </div>
                <input type="file" accept=".json,.archplan" onChange={handleLoadJson} className="hidden" />
              </label>
            )}
          </div>

          {/* Printable A4 Report Preview */}
          <div className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] p-6 sm:p-8 shadow-xs space-y-6">
            <div className="border-b-2 border-slate-900 pb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-blue-700 tracking-wider uppercase">Architectural Planning Report</div>
                <h1 className="text-2xl font-extrabold text-slate-900 mt-1">{project.projectName}</h1>
                <div className="text-xs text-slate-600 mt-1">
                  유형: <strong>{currentModel.code} {currentModel.title}</strong> · 발주처: {project.clientName || '미지정'} · 위치: {project.location || '미지정'}
                </div>
              </div>
              <div className="text-right text-xs text-slate-500">
                <div>ArchPlan Studio 기획보고서</div>
                <div>연면적 {grossArea.toLocaleString()}㎡ (약 {(grossArea / 3.3058).toFixed(0)}평)</div>
              </div>
            </div>

            {/* 1. Summary KPI */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">대지면적</div>
                <div className="text-base font-bold font-mono">{project.site.siteArea.toLocaleString()} ㎡</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">건폐율 / 용적률 한도</div>
                <div className="text-base font-bold font-mono">{project.site.bcrLimit}% / {project.site.farLimit}%</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">순면적 / 연면적</div>
                <div className="text-base font-bold font-mono">{Math.round(netArea).toLocaleString()} / {grossArea.toLocaleString()} ㎡</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">예상 주차대수</div>
                <div className="text-base font-bold font-mono">{Math.ceil(grossArea / Math.max(1, project.site.parkingPerSqm))} 대</div>
              </div>
            </div>

            {/* 2. Space Program */}
            <div>
              <h3 className="text-sm font-bold text-slate-900 mb-2">1. 스페이스 프로그램</h3>
              <table className="w-full text-xs border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-slate-100 text-left">
                    <th className="p-2 border border-slate-200">존</th>
                    <th className="p-2 border border-slate-200">실명</th>
                    <th className="p-2 border border-slate-200 text-right">수량</th>
                    <th className="p-2 border border-slate-200 text-right">실당(㎡)</th>
                    <th className="p-2 border border-slate-200 text-right">소계(㎡)</th>
                    <th className="p-2 border border-slate-200">비고</th>
                  </tr>
                </thead>
                <tbody>
                  {project.rooms.map((r) => (
                    <tr key={r.id}>
                      <td className="p-1.5 border border-slate-200">{r.zoneLabel}</td>
                      <td className="p-1.5 border border-slate-200 font-medium">{r.name}</td>
                      <td className="p-1.5 border border-slate-200 text-right font-mono">{r.qty}</td>
                      <td className="p-1.5 border border-slate-200 text-right font-mono">{r.unitArea}</td>
                      <td className="p-1.5 border border-slate-200 text-right font-mono font-semibold">{Math.round(r.qty * r.unitArea).toLocaleString()}</td>
                      <td className="p-1.5 border border-slate-200 text-slate-600">{r.note}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-bold">
                    <td className="p-2 border border-slate-200" colSpan={4}>순면적 합계</td>
                    <td className="p-2 border border-slate-200 text-right font-mono">{Math.round(netArea).toLocaleString()}</td>
                    <td className="p-2 border border-slate-200"></td>
                  </tr>
                  <tr>
                    <td className="p-2 border border-slate-200" colSpan={4}>공용·코어·벽체 (×{project.grossingFactor.toFixed(2)})</td>
                    <td className="p-2 border border-slate-200 text-right font-mono">{Math.round(coreArea).toLocaleString()}</td>
                    <td className="p-2 border border-slate-200"></td>
                  </tr>
                  <tr className="bg-blue-50 font-bold text-blue-900">
                    <td className="p-2 border border-slate-200" colSpan={4}>계획 연면적</td>
                    <td className="p-2 border border-slate-200 text-right font-mono">{grossArea.toLocaleString()} ㎡</td>
                    <td className="p-2 border border-slate-200"></td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* 3. Zoning */}
            <div className="print-break space-y-2">
              <h3 className="text-sm font-bold text-slate-900">2. 조닝 계획</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded border border-slate-200"><strong>수평 조닝:</strong> {project.zoning.horizontal}</div>
                <div className="p-2.5 rounded border border-slate-200"><strong>수직 조닝:</strong> {project.zoning.vertical}</div>
                <div className="p-2.5 rounded border border-slate-200"><strong>동선 분리:</strong> {project.zoning.circulation}</div>
                <div className="p-2.5 rounded border border-slate-200"><strong>인접 관계:</strong> {project.zoning.adjacency}</div>
              </div>
              <MermaidBox code={project.zoning.mermaid} />
            </div>

            {/* 4. Concept */}
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900">3. 컨셉 및 디자인 요소</h3>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div><strong>문제 정의:</strong> {project.concept.problemStatement || '-'}</div>
                <div><strong>컨셉 문장 ({project.concept.primaryConceptType}):</strong> <span className="font-bold text-blue-800">{project.concept.conceptStatement || '-'}</span></div>
                <div><strong>건축 어휘:</strong> {project.concept.chingKeywords || '-'}</div>
              </div>
              {project.concept.elements.length > 0 && (
                <table className="w-full text-xs border-collapse border border-slate-200">
                  <thead>
                    <tr className="bg-slate-100 text-left">
                      <th className="p-1.5 border border-slate-200">코드</th>
                      <th className="p-1.5 border border-slate-200">분류</th>
                      <th className="p-1.5 border border-slate-200">원칙</th>
                      <th className="p-1.5 border border-slate-200">디자인 요소</th>
                      <th className="p-1.5 border border-slate-200">사양</th>
                    </tr>
                  </thead>
                  <tbody>
                    {project.concept.elements.map((e) => (
                      <tr key={e.id}>
                        <td className="p-1.5 border border-slate-200 font-mono font-bold">{e.code}</td>
                        <td className="p-1.5 border border-slate-200">{e.category}</td>
                        <td className="p-1.5 border border-slate-200">{e.principleCode}</td>
                        <td className="p-1.5 border border-slate-200 font-medium">{e.element}</td>
                        <td className="p-1.5 border border-slate-200 text-slate-600">{e.spec}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'mindmap' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-[#fdfcfa] rounded-xl border border-black/[0.07] p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-100">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={mmQuery}
                  onChange={(e) => setMmQuery(e.target.value)}
                  placeholder="전체 10개 가지 검색 (예: 수장고, HOAI, 데이터센터, 그로싱)"
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200"
                />
              </div>
              <button onClick={() => setLevel(1)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 hover:bg-slate-50">1단계</button>
              <button onClick={() => setLevel(2)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 hover:bg-slate-50">2단계</button>
              <button onClick={() => setLevel(99)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 hover:bg-slate-50">전체</button>
            </div>
            <div className="max-h-[620px] overflow-auto pr-2">
              {renderTreeNode(mindmapData, 'root', 0, 0, [mindmapData.t])}
            </div>
          </div>

          <div className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] p-4 shadow-xs h-fit sticky top-4 space-y-3">
            <div className="text-[11px] text-slate-500">{selectedNode.path.join(' › ')}</div>
            <h3 className="text-base font-bold text-slate-900">{selectedNode.node.t}</h3>
            {selectedNode.node.d ? (
              <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4 leading-relaxed">
                {(Array.isArray(selectedNode.node.d) ? selectedNode.node.d : [selectedNode.node.d]).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-400">하위 항목을 펼쳐 세부 내용을 확인하세요.</p>
            )}
            {(selectedNode.node.c || []).length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <div className="text-[11px] font-semibold text-slate-500 mb-2">
                  하위 항목 ({selectedNode.node.c!.length}개)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedNode.node.c!.map((ch, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                        setExpanded((prev) => ({ ...prev, [selectedNode.id]: true }));
                        setSelectedNode({
                          id: `${selectedNode.id}.${idx}`,
                          node: ch,
                          depth: selectedNode.depth + 1,
                          branchIdx: selectedNode.depth === 0 ? idx : selectedNode.branchIdx,
                          path: [...selectedNode.path, ch.t],
                        });
                      }}
                      className="text-xs px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300"
                    >
                      {ch.t}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
