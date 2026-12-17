import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  MapPin,
  Search,
  Upload,
  Sparkles,
  Trees,
  Plus,
  ChevronDown,
  ChevronRight,
  BookOpen,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Image as ImageIcon,
  Wand2,
  KeyRound,
  Building2,
  ClipboardCheck,
  Loader2,
} from 'lucide-react';
import regulationsJson from '../data/regulations.json';
import conceptCollectionJson from '../data/conceptCollection.json';
import {
  BriefFieldKey,
  LocalLLMConfig,
  MassingSettings,
  ProgramModel,
  ProgramsData,
  ProjectState,
  RagDocument,
} from '../types';
import {
  COMPETITION_TEMPLATES,
  applyBriefAnalysisToProject,
  getRelevantEnvFactors,
  matchZoningDistrictByName,
  parseBriefText,
  synthesizeAdaptiveProgram,
} from '../utils/briefEngine';
import { computePolygonArea, scalePolygonToArea } from '../utils/cadastralVector';
import { extractDocumentText } from '../utils/docExtractor';
import { maskPII } from '../utils/localRag';
import { SiteRegistryModule } from './SiteRegistryModule';

interface Props {
  project: ProjectState;
  programsData: ProgramsData;
  currentModel: ProgramModel;
  currentMassing: MassingSettings;
  currentLlm: LocalLLMConfig;
  onUpdateProject: (updater: (prev: ProjectState) => ProjectState) => void;
  onNextStep: () => void;
  onOpenDesignStudy?: () => void;
  onOpenMoodboard?: () => void;
}

const { zoningDistricts } = regulationsJson;

export const StudioInputStep: React.FC<Props> = ({
  project,
  programsData,
  currentModel,
  currentMassing,
  currentLlm,
  onUpdateProject,
  onNextStep,
  onOpenDesignStudy,
  onOpenMoodboard,
}) => {
  const [briefDraft, setBriefDraft] = useState<string>(project.brief?.rawText || '');
  const [briefSource, setBriefSource] = useState<string>(project.brief?.sourceName || '요구서 직접 입력');
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string>('');
  const [showMissingFields, setShowMissingFields] = useState(false);
  const [jibunInput, setJibunInput] = useState<string>(project.location || '');
  const [jibunLoading, setJibunLoading] = useState(false);
  const [jibunMsg, setJibunMsg] = useState<string>('');
  const [briefMsg, setBriefMsg] = useState<string>('');
  const [showSiteAdvanced, setShowSiteAdvanced] = useState(false);
  const [showVworldKey, setShowVworldKey] = useState(false);
  const [showConceptGallery, setShowConceptGallery] = useState(false);
  const [showRagPanel, setShowRagPanel] = useState((project.ragDocs?.length || 0) > 0);

  // Keep Card 2 address input synced whenever brief auto-extracts or updates project.location
  useEffect(() => {
    if (project.location && project.location !== jibunInput) {
      setJibunInput(project.location);
    }
  }, [project.location]);

  // Quick lookup for which required fields were auto-filled from the brief
  const autoFilledKeys = useMemo(() => {
    const set = new Set<BriefFieldKey>();
    for (const f of project.brief?.extractedFields || []) {
      if (f.found) set.add(f.key);
    }
    return set;
  }, [project.brief?.extractedFields]);

  const briefDirty =
    briefDraft.trim().length > 0 && briefDraft.trim() !== (project.brief?.rawText || '').trim();

  const envSplit = useMemo(
    () =>
      getRelevantEnvFactors(
        currentModel.majorCode,
        project.brief?.rawText || briefDraft,
        project.extraEnvIds || []
      ),
    [currentModel.majorCode, project.brief?.rawText, briefDraft, project.extraEnvIds]
  );

  // Apply parsed brief into EVERY matching required field across Step 1, Step 2, and Step 3
  const applyBriefText = (rawText: string, sourceName: string) => {
    const cleaned = maskPII(rawText.trim());
    if (!cleaned) {
      setBriefError('분석할 요구서 텍스트가 비어 있습니다. 파일을 첨부하거나 요구사항을 붙여넣어 주세요.');
      return;
    }
    setBriefError('');
    const analysis = parseBriefText(
      cleaned,
      sourceName,
      programsData.models,
      project.site,
      project.selectedModelCode
    );

    let appliedModelTitle = currentModel.title;
    let appliedModelCode = currentModel.code;
    onUpdateProject((prev) => {
      const { nextProject, nextModel } = applyBriefAnalysisToProject(
        prev,
        analysis,
        programsData.models,
        currentMassing
      );
      appliedModelTitle = nextModel.title;
      appliedModelCode = nextModel.code;
      return nextProject;
    });

    if (analysis.extractedLocation) {
      setJibunInput(analysis.extractedLocation);
    }

    const foundCount = analysis.extractedCount ?? (analysis.extractedFields || []).filter((f) => f.found).length;
    const totalCount = analysis.totalFieldCount ?? (analysis.extractedFields || []).length;
    setBriefMsg(
      analysis.requestedRooms.length > 0
        ? `필수항목 ${foundCount}/${totalCount}개 자동 추출·입력 완료 — '${appliedModelCode} ${appliedModelTitle}' · 요구서 명시 ${analysis.requestedRooms.length}개 실 우선 반영됨`
        : `필수항목 ${foundCount}/${totalCount}개 자동 추출·입력 완료 — '${appliedModelCode} ${appliedModelTitle}' · 실 목록 없음 → 계획지 규모로 각론 자동 보정됨`
    );
  };

  const handleLoadTemplate = (tplId: string) => {
    const tpl = COMPETITION_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setBriefDraft(tpl.sampleText);
    setBriefSource(tpl.name);
    applyBriefText(tpl.sampleText, tpl.name);
  };

  const handleBriefFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBriefLoading(true);
    setBriefError('');
    setBriefMsg('');
    try {
      const res = await extractDocumentText(file);
      if (!res.ok) {
        setBriefError(res.error || '파일에서 텍스트를 추출하지 못했습니다.');
        if (res.text) setBriefDraft(res.text);
        return;
      }
      setBriefDraft(res.text);
      setBriefSource(file.name);
      applyBriefText(res.text, file.name);
    } catch (err) {
      setBriefError(`파일 읽기 오류: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBriefLoading(false);
      e.target.value = '';
    }
  };

  const handleLookupJibun = async () => {
    const addr = jibunInput.trim();
    if (!addr) return;
    setJibunLoading(true);
    setJibunMsg('');

    try {
      if (!window.archplanAPI?.lookupJibun) {
        onUpdateProject((p) => ({ ...p, location: addr }));
        setJibunMsg('웹 미리보기 모드에서는 주소만 저장됩니다. Windows EXE에서는 지번 조회 시 좌표·지적도·주변 시설이 자동 연동됩니다.');
        setJibunLoading(false);
        return;
      }

      const res = await window.archplanAPI.lookupJibun(addr, project.vworldKey || '');
      if (!res.ok) {
        setJibunMsg(res.error || '주소를 찾지 못했습니다. 시/구/동/번지를 확인해 주세요.');
        setJibunLoading(false);
        return;
      }

      const matchedDistrict = matchZoningDistrictByName(res.zoningName);

      onUpdateProject((prev) => {
        const nextSite = { ...prev.site };
        let nextCad = prev.cadastral;

        if (matchedDistrict) {
          nextSite.zoningDistrictId = matchedDistrict.id;
          nextSite.bcrLimit = matchedDistrict.bcrMax;
          nextSite.farLimit = matchedDistrict.typicalFar;
        }
        if (res.parcelMeters && res.parcelMeters.length >= 3) {
          const area = Math.round(computePolygonArea(res.parcelMeters));
          if (area > 20) nextSite.siteArea = area;
          nextCad = {
            ...(prev.cadastral || { northAngleDeg: 0 }),
            fileName: `지번 자동조회 (${addr})`,
            parcelMeters: res.parcelMeters,
            areaSqm: area > 20 ? area : nextSite.siteArea,
          };
        }

        // Fill ONLY relevant surrounding environment inputs automatically from OSM nearby data
        const nextEnv = { ...(prev.envInputs || {}) };
        if (res.nearby.roads.length && !nextEnv.road_access) {
          nextEnv.road_access = `인접 도로 감지: ${res.nearby.roads.join(', ')}`;
        }
        if (res.nearby.parks.length && !nextEnv.green_context) {
          nextEnv.green_context = `인접 공원·녹지(350m 이내): ${res.nearby.parks.join(', ')}`;
        }
        if (res.nearby.schools.length && !nextEnv.pedestrian_safety) {
          nextEnv.pedestrian_safety = `인근 학교·통학권(400m 이내): ${res.nearby.schools.join(', ')}`;
        }
        if (res.nearby.transit.length && !nextEnv.transit_civic) {
          nextEnv.transit_civic = `인근 역세권(450m 이내): ${res.nearby.transit.join(', ')}`;
        }

        // If no explicit rooms from brief, re-adapt program to updated site automatically!
        let nextRooms = prev.rooms;
        let nextNote = prev.programSourceNote;
        if (!prev.brief?.requestedRooms?.length) {
          const synth = synthesizeAdaptiveProgram(
            prev.brief,
            currentModel,
            nextSite,
            prev.grossingFactor
          );
          nextRooms = synth.rooms;
          nextNote = synth.summaryNote;
        }

        return {
          ...prev,
          location: addr,
          site: nextSite,
          cadastral: nextCad,
          envInputs: nextEnv,
          rooms: nextRooms,
          programSourceNote: nextNote,
          jibunMeta: {
            lat: res.lat,
            lon: res.lon,
            source: res.source,
            zoningName: res.zoningName || undefined,
          },
        };
      });

      const foundSummary = [
        res.source,
        res.lat && res.lon ? `좌표(${res.lat.toFixed(4)}, ${res.lon.toFixed(4)})` : '',
        res.zoningName ? `용도지역: ${res.zoningName}` : '',
        res.parcelMeters.length >= 3 ? `지적경계 ${res.parcelMeters.length}점 자동추출` : '',
        res.nearby.roads.length ? `도로 ${res.nearby.roads.length}` : '',
        res.nearby.parks.length ? `공원 ${res.nearby.parks.length}` : '',
        res.nearby.transit.length ? `역 ${res.nearby.transit.length}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      setJibunMsg(`연동 완료: ${foundSummary}`);
    } catch (err) {
      setJibunMsg(`조회 실패: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setJibunLoading(false);
    }
  };

  const handleSiteQuickChange = (
    field: 'siteArea' | 'floorsAbove' | 'zoningDistrictId' | 'bcrLimit' | 'farLimit',
    value: string | number
  ) => {
    onUpdateProject((prev) => {
      const nextSite = { ...prev.site };
      if (field === 'siteArea') {
        nextSite.siteArea = Math.max(50, Number(value) || 500);
      } else if (field === 'floorsAbove') {
        nextSite.floorsAbove = Math.max(1, Math.min(50, Number(value) || 3));
      } else if (field === 'bcrLimit') {
        nextSite.bcrLimit = Math.max(5, Math.min(95, Number(value) || 60));
      } else if (field === 'farLimit') {
        nextSite.farLimit = Math.max(20, Math.min(1500, Number(value) || 200));
      } else if (field === 'zoningDistrictId') {
        const d = zoningDistricts.find((x) => x.id === value);
        if (d) {
          nextSite.zoningDistrictId = d.id;
          nextSite.bcrLimit = d.bcrMax;
          nextSite.farLimit = d.typicalFar;
        }
      }

      const nextCad =
        field === 'siteArea' && prev.cadastral?.parcelMeters?.length
          ? {
              ...prev.cadastral,
              parcelMeters: scalePolygonToArea(prev.cadastral.parcelMeters, nextSite.siteArea),
              areaSqm: nextSite.siteArea,
            }
          : prev.cadastral;

      // Auto-adapt program immediately if brief has no explicit room list
      let nextRooms = prev.rooms;
      let nextNote = prev.programSourceNote;
      if (!prev.brief?.requestedRooms?.length) {
        const synth = synthesizeAdaptiveProgram(prev.brief, currentModel, nextSite, prev.grossingFactor);
        nextRooms = synth.rooms;
        nextNote = synth.summaryNote;
      }

      return {
        ...prev,
        site: nextSite,
        cadastral: nextCad,
        rooms: nextRooms,
        programSourceNote: nextNote,
      };
    });
  };

  const handleSketchUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onUpdateProject((p) => ({
        ...p,
        massing: { ...(p.massing || currentMassing), sketchImageDataUrl: String(reader.result) },
      }));
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRagUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    for (const file of files) {
      try {
        const res = await extractDocumentText(file);
        if (!res.ok || !res.text.trim()) continue;
        const safeText = maskPII(res.text);
        const doc: RagDocument = {
          id: `rag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          name: file.name,
          kind: /토지|계획/.test(file.name) ? 'land_plan' : /등기/.test(file.name) ? 'registry' : 'ordinance',
          text: safeText,
          addedAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
        };
        onUpdateProject((p) => ({
          ...p,
          ragDocs: [...(p.ragDocs || []), doc],
        }));
      } catch {
        // ignore unreadable file
      }
    }
    e.target.value = '';
  };

  const selectedDistrict =
    zoningDistricts.find((d) => d.id === project.site.zoningDistrictId) || zoningDistricts[3];

  const extractedFields = project.brief?.extractedFields || [];
  const foundFields = extractedFields.filter((f) => f.found);
  const missingFields = extractedFields.filter((f) => !f.found);

  return (
    <div className="space-y-5">
      {/* Editorial page title */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-1">
        <div>
          <div className="eyebrow">Step 01 · Input</div>
          <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.03em] text-slate-900 mt-1.5">
            핵심 입력
          </h2>
          <p className="text-[13px] text-slate-500 mt-1.5 max-w-xl leading-relaxed">
            요구서·지침서를 첨부하거나 붙여넣으면 사업명·대지·용도·층수·컨셉·주변환경·스페이스 프로그램 등 필수 항목을 자동 추출해 아래 입력란에 바로 반영합니다.
          </p>
        </div>
        <button
          onClick={onNextStep}
          className="inline-flex items-center gap-2 pl-4 pr-3.5 py-2 rounded-full bg-slate-900 text-[#f6f4f0] text-[12.5px] font-medium hover:bg-slate-800 shadow-sm lift"
        >
          맞춤형 계획으로 <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* CARD 1: 요구서 / 설계공모지침서 */}
      <section className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-4 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="step-index">1</span>
            <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-400" strokeWidth={1.8} />
              요구서 · 설계공모지침서 자동 추출
            </h3>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
              필수항목 자동 입력 · 스페이스 최우선
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) handleLoadTemplate(e.target.value);
              }}
              className="text-xs px-3 py-1.5 rounded-full border border-black/[0.1] bg-white font-medium text-slate-700 max-w-full"
            >
              <option value="" disabled>
                공모지침서 · 요구서 샘플 불러오기 (8종)
              </option>
              {COMPETITION_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-900/15 bg-white text-slate-800 text-xs font-semibold hover:border-slate-900 cursor-pointer">
              {briefLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {briefLoading ? '문서 읽는 중…' : '지침서 첨부 (PDF·DOCX·HWPX·XLSX·TXT)'}
              <input
                type="file"
                accept="*/*"
                onChange={handleBriefFile}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* Mobile & Desktop visible Project Title + Client strip (synced with extracted brief) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="bg-slate-50 rounded-xl p-2.5 border border-black/[0.07]">
            <label className="flex items-center justify-between text-[11px] font-semibold text-slate-500 mb-1">
              <span className="inline-flex items-center gap-1">
                <Building2 className="w-3 h-3 text-slate-400" /> 사업명 · 프로젝트명
              </span>
              {autoFilledKeys.has('projectName') && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                  요구서 반영
                </span>
              )}
            </label>
            <input
              type="text"
              value={project.projectName}
              onChange={(e) => onUpdateProject((p) => ({ ...p, projectName: e.target.value }))}
              placeholder="사업명 또는 프로젝트명"
              className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-black/[0.1] font-semibold text-slate-900 focus:outline-none focus:border-slate-400"
            />
          </div>
          <div className="bg-slate-50 rounded-xl p-2.5 border border-black/[0.07]">
            <label className="flex items-center justify-between text-[11px] font-semibold text-slate-500 mb-1">
              <span>발주처 · 건축주</span>
              {autoFilledKeys.has('clientName') && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                  요구서 반영
                </span>
              )}
            </label>
            <input
              type="text"
              value={project.clientName}
              onChange={(e) => onUpdateProject((p) => ({ ...p, clientName: e.target.value }))}
              placeholder="예: ○○구청 / 민간 건축주"
              className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-black/[0.1] text-slate-800 focus:outline-none focus:border-slate-400"
            />
          </div>
        </div>

        <textarea
          value={briefDraft}
          onChange={(e) => setBriefDraft(e.target.value)}
          rows={5}
          placeholder="요구서·설계공모지침서 텍스트를 붙여넣거나 위 버튼으로 PDF·DOCX·HWPX·엑셀 파일을 첨부하세요.&#10;예) 사업명: 서초 구립도서관 신축 / 위치: 서울 서초구 방배동 812-5 / 용도지역: 제2종일반주거지역 / 대지면적: 1,600㎡ / 연면적: 2,800㎡ / 지상 3층 지하 1층 / 주차 25대 / - 종합자료실 750㎡ / - 어린이자료실 360㎡"
          className="w-full rounded-xl border border-black/[0.08] bg-white p-3 text-xs leading-relaxed text-slate-800 focus:bg-white focus:outline-none focus:border-slate-400"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              onClick={() => applyBriefText(briefDraft, briefSource)}
              disabled={!briefDraft.trim() || briefLoading}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full font-medium disabled:opacity-40 transition ${
                briefDirty
                  ? 'bg-emerald-700 text-white hover:bg-emerald-800 shadow-sm'
                  : 'bg-slate-900 text-[#f6f4f0] hover:bg-slate-800'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              {briefDirty ? '변경된 요구서에서 필수항목 자동 추출 · 입력' : '요구서 필수항목 자동 추출 · 입력'}
            </button>
            <span className="text-[11px] text-slate-500">
              현재 매칭 유형: <strong className="text-blue-700">{currentModel.code} {currentModel.title}</strong>
            </span>
          </div>

          {project.brief && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {project.brief.certifications.slice(0, 3).map((c) => (
                <span key={c} className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold">
                  {c}
                </span>
              ))}
            </div>
          )}
        </div>

        {briefError && (
          <div className="text-xs text-rose-900 bg-rose-50 border border-rose-200 px-3.5 py-2.5 rounded-xl flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{briefError}</span>
          </div>
        )}

        {briefMsg && (
          <div className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 rounded-xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-medium">{briefMsg}</span>
          </div>
        )}

        {/* TRANSPARENT EXTRACTION & AUTO-FILL REPORT MATRIX */}
        {project.brief && extractedFields.length > 0 && (
          <div className="rounded-2xl border border-emerald-200/80 bg-[#f6f9f6] p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <ClipboardCheck className="w-4 h-4 text-emerald-700" />
                <span>요구서 필수항목 자동 추출 · 반영 현황</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-700 text-white text-[10.5px] font-mono">
                  {foundFields.length} / {extractedFields.length} 자동 입력됨
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span>출처: {project.brief.sourceName}</span>
                {missingFields.length > 0 && (
                  <button
                    onClick={() => setShowMissingFields((v) => !v)}
                    className="px-2 py-0.5 rounded-full border border-black/[0.1] bg-white text-slate-600 hover:text-slate-900 font-medium"
                  >
                    {showMissingFields ? '미기재 항목 접기' : `문서 미기재 ${missingFields.length}건 보기`}
                  </button>
                )}
              </div>
            </div>

            {foundFields.length === 0 ? (
              <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                문서에서 프로그램 필수 항목(면적·층수·용도지역·실 목록 등)을 찾지 못했습니다. 문서 텍스트가 정상적으로 읽혔는지 위 입력창을 확인해 주세요.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                {foundFields.map((f) => (
                  <div
                    key={f.key}
                    className="rounded-xl bg-white border border-emerald-200/70 px-3 py-2 flex flex-col justify-between gap-1"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-500">{f.label}</span>
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 shrink-0">
                        → {f.targetSection}
                      </span>
                    </div>
                    <div className="text-[12.5px] font-semibold text-slate-900 leading-snug break-words">
                      {f.displayValue}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Extracted Space Program quick preview */}
            {project.brief.requestedRooms.length > 0 && (
              <div className="rounded-xl bg-white border border-black/[0.07] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                  <span className="font-semibold text-slate-800">
                    요구서에서 자동 추출된 실 목록 ({project.brief.requestedRooms.length}개 실 · 2단계 스페이스 프로그램에 즉시 반영됨)
                  </span>
                  <button
                    onClick={onNextStep}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    2단계 스페이스표에서 수정 <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {project.brief.requestedRooms.slice(0, 12).map((r, idx) => (
                    <span
                      key={`${r.name}_${idx}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 border border-black/[0.07] text-[11px] text-slate-800"
                    >
                      <span className="font-semibold">{r.name}</span>
                      <span className="font-mono text-slate-500">
                        {r.qty > 1 ? `${r.qty}실×` : ''}
                        {Math.round(r.area).toLocaleString()}㎡
                      </span>
                    </span>
                  ))}
                  {project.brief.requestedRooms.length > 12 && (
                    <span className="px-2 py-1 text-[11px] text-slate-500">
                      외 {project.brief.requestedRooms.length - 12}개 실
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Missing fields (transparently tell user what wasn't in the brief) */}
            {showMissingFields && missingFields.length > 0 && (
              <div className="rounded-xl bg-white/80 border border-dashed border-black/[0.12] p-3 text-[11.5px] space-y-1.5">
                <div className="font-semibold text-slate-600">
                  문서에 명시되지 않아 기본값/기존값을 유지한 항목 (아래 카드에서 직접 입력 가능)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {missingFields.map((f) => (
                    <span
                      key={f.key}
                      className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-[11px]"
                    >
                      {f.label}: {f.displayValue}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {project.brief?.conflicts && project.brief.conflicts.length > 0 && (
          <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl space-y-1">
            {project.brief.conflicts.map((c, idx) => (
              <div key={idx} className="flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>{c}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* CARD 2: 지번 입력 -> 지적도 · 토지계획 자동 연동 */}
      <section className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-4 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="step-index">2</span>
            <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-slate-400" strokeWidth={1.8} />
              지번 입력 · 지적도 · 토지계획 자동 연동
            </h3>
            {autoFilledKeys.has('location') && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10.5px] font-semibold">
                위치 요구서 반영됨
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowVworldKey((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg hover:bg-slate-100"
            >
              <KeyRound className="w-3 h-3" /> VWorld 무료키(선택)
            </button>
            <button
              onClick={() => setShowSiteAdvanced((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 bg-white hover:border-slate-400 px-2.5 py-1 rounded-lg border border-black/[0.1]"
            >
              {showSiteAdvanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              등기부 PDF · 지적도 이미지 벡터화
            </button>
          </div>
        </div>

        {/* Jibun Search Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={jibunInput}
            onChange={(e) => {
              setJibunInput(e.target.value);
              onUpdateProject((p) => ({ ...p, location: e.target.value }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleLookupJibun();
            }}
            placeholder="지번 또는 도로명 주소 입력 (예: 서울특별시 마포구 연남동 223-14)"
            className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl border border-black/[0.12] bg-white text-xs font-semibold focus:outline-none focus:border-slate-400"
          />
          <button
            onClick={handleLookupJibun}
            disabled={jibunLoading || !jibunInput.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-slate-900 text-[#f6f4f0] text-xs font-semibold hover:bg-slate-800 disabled:opacity-40"
          >
            <Search className="w-3.5 h-3.5" />
            {jibunLoading ? '조회 중…' : '지번 자동 조회'}
          </button>
        </div>

        {showVworldKey && (
          <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-black/[0.08] rounded-xl px-3 py-2 text-xs">
            <span className="font-semibold text-slate-600">국토부 VWorld 무료 API 키:</span>
            <input
              type="text"
              value={project.vworldKey || ''}
              onChange={(e) => onUpdateProject((p) => ({ ...p, vworldKey: e.target.value }))}
              placeholder="미입력 시 무료 OpenStreetMap 자동조회 (입력 시 지적필지 폴리곤+용도지역 직연동)"
              className="flex-1 min-w-[220px] px-2.5 py-1 rounded-lg border border-black/[0.12] bg-white font-mono text-[11px]"
            />
          </div>
        )}

        {jibunMsg && (
          <div className="text-xs text-slate-800 bg-emerald-50/70 border border-emerald-200 px-3 py-2 rounded-xl">
            {jibunMsg}
          </div>
        )}

        {/* Essential 4-field Site Envelope Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 pt-1 text-xs">
          <div className={`rounded-xl p-2.5 border ${autoFilledKeys.has('siteArea') ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-black/[0.08]'}`}>
            <label className="flex items-center justify-between text-[11px] font-semibold text-slate-500 mb-1">
              <span>대지면적 (㎡)</span>
              {autoFilledKeys.has('siteArea') && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9.5px]">반영</span>
              )}
            </label>
            <input
              type="number"
              min={50}
              value={Math.round(project.site.siteArea)}
              onChange={(e) => handleSiteQuickChange('siteArea', e.target.value)}
              className="w-full bg-white px-2 py-1 rounded-lg border border-black/[0.12] font-mono font-semibold text-slate-900"
            />
          </div>
          <div className={`rounded-xl p-2.5 border ${autoFilledKeys.has('zoningDistrict') ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-black/[0.08]'}`}>
            <label className="flex items-center justify-between text-[11px] font-semibold text-slate-500 mb-1">
              <span>용도지역</span>
              {autoFilledKeys.has('zoningDistrict') && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9.5px]">반영</span>
              )}
            </label>
            <select
              value={selectedDistrict.id}
              onChange={(e) => handleSiteQuickChange('zoningDistrictId', e.target.value)}
              className="w-full bg-white px-2 py-1 rounded-lg border border-black/[0.12] font-semibold text-slate-900"
            >
              {zoningDistricts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.bcrMax}/{d.typicalFar}%)
                </option>
              ))}
            </select>
          </div>
          <div className={`rounded-xl p-2.5 border ${autoFilledKeys.has('bcrLimit') || autoFilledKeys.has('farLimit') ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-black/[0.08]'}`}>
            <label className="flex items-center justify-between text-[11px] font-semibold text-slate-500 mb-1">
              <span>건폐 / 용적률 (%)</span>
              {(autoFilledKeys.has('bcrLimit') || autoFilledKeys.has('farLimit')) && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9.5px]">반영</span>
              )}
            </label>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={5}
                max={95}
                value={project.site.bcrLimit}
                onChange={(e) => handleSiteQuickChange('bcrLimit', e.target.value)}
                title="건폐율 상한 (%)"
                className="w-1/2 bg-white px-1.5 py-1 rounded-lg border border-black/[0.12] font-mono font-semibold text-slate-900"
              />
              <span className="text-slate-400">/</span>
              <input
                type="number"
                min={20}
                max={1500}
                value={project.site.farLimit}
                onChange={(e) => handleSiteQuickChange('farLimit', e.target.value)}
                title="용적률 상한 (%)"
                className="w-1/2 bg-white px-1.5 py-1 rounded-lg border border-black/[0.12] font-mono font-semibold text-slate-900"
              />
            </div>
            <div className="text-[10px] text-slate-500 font-mono mt-1">
              최대 {Math.round((project.site.siteArea * project.site.farLimit) / 100).toLocaleString()}㎡
            </div>
          </div>
          <div className={`rounded-xl p-2.5 border ${autoFilledKeys.has('floors') ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-black/[0.08]'}`}>
            <label className="flex items-center justify-between text-[11px] font-semibold text-slate-500 mb-1">
              <span>계획 지상 층수</span>
              {autoFilledKeys.has('floors') && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9.5px]">반영</span>
              )}
            </label>
            <input
              type="number"
              min={1}
              max={50}
              value={project.site.floorsAbove}
              onChange={(e) => handleSiteQuickChange('floorsAbove', e.target.value)}
              className="w-full bg-white px-2 py-1 rounded-lg border border-black/[0.12] font-mono font-semibold text-slate-900"
            />
          </div>
        </div>

        {/* Collapsible Advanced Site Registry & Cadastral Vectorizer */}
        {showSiteAdvanced && (
          <div className="pt-3 border-t border-black/[0.08]">
            <SiteRegistryModule
              projectName={project.projectName}
              site={project.site}
              registry={project.registry}
              cadastral={project.cadastral}
              llmConfig={currentLlm}
              onChangeRegistry={(registry) => onUpdateProject((p) => ({ ...p, registry }))}
              onApplyRegistryToSite={(address, areaSqm) =>
                onUpdateProject((p) => {
                  const nextArea = areaSqm && areaSqm > 0 ? areaSqm : p.site.siteArea;
                  const nextSite = { ...p.site, siteArea: nextArea };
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
                    site: nextSite,
                    cadastral: nextCad,
                  };
                })
              }
              onChangeCadastral={(cadastral) => onUpdateProject((p) => ({ ...p, cadastral }))}
              onGoToMassing={onNextStep}
            />
          </div>
        )}
      </section>

      {/* CARD 3 & CARD 4: Two-column clean layout for Concept Sketch & Adaptive Environment */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* CARD 3: 개념 스케치 인풋 */}
        <section className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-4 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="step-index">3</span>
              <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900 flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-slate-400" strokeWidth={1.8} />
                개념 스케치 · 컨셉 인풋
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-black/[0.1] bg-white text-slate-700 text-[11px] font-medium hover:border-slate-400 cursor-pointer">
                <Upload className="w-3 h-3" /> 스케치 업로드
                <input type="file" accept="image/*" onChange={handleSketchUpload} className="hidden" />
              </label>
              {onOpenMoodboard && (
                <button
                  onClick={onOpenMoodboard}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-black/[0.1] bg-white text-slate-700 text-[11px] font-medium hover:border-slate-900"
                >
                  <Search className="w-3 h-3 text-slate-500" /> 웹 사진·조형 검색
                </button>
              )}
              <button
                onClick={() => setShowConceptGallery((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-black/[0.1] bg-white text-slate-700 text-[11px] font-medium hover:border-slate-400"
              >
                <Sparkles className="w-3 h-3 text-slate-400" /> 내장 레퍼런스 ({conceptCollectionJson.bundledBoards.length})
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span>핵심 컨셉 한 줄</span>
              {autoFilledKeys.has('concept') && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                  요구서 반영
                </span>
              )}
            </div>
            <input
              type="text"
              value={project.concept.conceptStatement}
              onChange={(e) =>
                onUpdateProject((p) => ({
                  ...p,
                  concept: { ...p.concept, conceptStatement: e.target.value },
                }))
              }
              placeholder="핵심 컨셉 한 줄 (예: 남측 공원으로 열린 계단식 중정 도서관)"
              className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none focus:border-slate-400 ${
                autoFilledKeys.has('concept')
                  ? 'border-emerald-200 bg-emerald-50/30'
                  : 'border-black/[0.08] bg-white'
              }`}
            />
          </div>

          {currentMassing.sketchImageDataUrl ? (
            <div className="space-y-2">
              <div className="relative rounded-xl border border-black/[0.08] overflow-hidden bg-slate-100 h-44">
                <img
                  src={currentMassing.sketchImageDataUrl}
                  alt="개념 스케치"
                  className="w-full h-full object-contain"
                />
                <button
                  onClick={() =>
                    onUpdateProject((p) => ({
                      ...p,
                      massing: { ...(p.massing || currentMassing), sketchImageDataUrl: undefined },
                    }))
                  }
                  className="absolute top-2 right-2 px-2 py-1 rounded-lg bg-slate-900/75 text-white text-[10px] font-semibold hover:bg-rose-600"
                >
                  제거
                </button>
              </div>
              {onOpenDesignStudy && (
                <button
                  onClick={onOpenDesignStudy}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-slate-900 text-[#f6f4f0] text-xs font-medium hover:bg-slate-800"
                >
                  <Wand2 className="w-3.5 h-3.5" /> 이 스케치·사진을 벡터로 변환해 3D(SketchUp·CAD·Revit) 스터디 열기
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-black/[0.12] bg-white h-32 flex flex-col items-center justify-center text-center p-4 text-xs text-slate-500">
              <div>손스케치·현장사진·그림을 올리거나 위 '내장 레퍼런스'에서 컨셉 보드를 선택하세요.</div>
              <div className="text-[11px] text-slate-400 mt-1">
                3단계 [스케치·벡터]에서 일러스트처럼 벡터 변환 후 SketchUp·CAD·Revit 3D 매스로 바로 연동합니다.
              </div>
            </div>
          )}

          {showConceptGallery && (
            <div className="grid grid-cols-3 gap-2 pt-1">
              {conceptCollectionJson.bundledBoards.map((b) => (
                <button
                  key={b.id}
                  onClick={() => {
                    onUpdateProject((p) => ({
                      ...p,
                      massing: { ...(p.massing || currentMassing), sketchImageDataUrl: b.file },
                    }));
                    setShowConceptGallery(false);
                  }}
                  className="text-left rounded-lg border border-black/[0.08] overflow-hidden hover:border-violet-500 transition group"
                >
                  <img src={b.file} alt={b.title} className="w-full h-16 object-cover group-hover:scale-105 transition" />
                  <div className="p-1.5 text-[10px] font-semibold text-slate-700 truncate">{b.stage}</div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* CARD 4: 맞춤형 주변환경 인풋 (Progressive Disclosure) */}
        <section className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-4 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="step-index">4</span>
              <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900 flex items-center gap-2">
                <Trees className="w-4 h-4 text-slate-400" strokeWidth={1.8} />
                맞춤형 주변환경 인풋
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full">
              {currentModel.code} 맞춤 {envSplit.visible.length}개만 표시
            </span>
          </div>

          <div className="space-y-2.5">
            {envSplit.visible.map((env) => {
              const fromBrief = Boolean(project.brief?.extractedEnvInputs?.[env.id]);
              return (
                <div key={env.id}>
                  <label className="flex items-center justify-between text-[11.5px] font-medium text-slate-600 mb-1.5">
                    <span>{env.label}</span>
                    {fromBrief && (
                      <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9.5px] font-semibold">
                        요구서 자동입력
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={project.envInputs?.[env.id] || ''}
                    onChange={(e) =>
                      onUpdateProject((p) => ({
                        ...p,
                        envInputs: { ...(p.envInputs || {}), [env.id]: e.target.value },
                      }))
                    }
                    placeholder={env.placeholder}
                    className={`w-full px-3 py-1.5 rounded-lg border text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-slate-400 ${
                      fromBrief ? 'border-emerald-200 bg-emerald-50/30' : 'border-black/[0.08] bg-white'
                    }`}
                  />
                </div>
              );
            })}
          </div>

          {envSplit.hidden.length > 0 && (
            <div className="pt-1 flex items-center gap-2">
              <Plus className="w-3.5 h-3.5 text-slate-400" />
              <select
                defaultValue=""
                onChange={(e) => {
                  const id = e.target.value;
                  if (!id) return;
                  onUpdateProject((p) => ({
                    ...p,
                    extraEnvIds: Array.from(new Set([...(p.extraEnvIds || []), id])),
                  }));
                  e.target.value = '';
                }}
                className="text-[11px] font-semibold text-slate-600 bg-white border border-black/[0.09] rounded-full px-3 py-1"
              >
                <option value="" disabled>
                  + 필요한 주변환경 항목 추가 ({envSplit.hidden.length}개 숨김)
                </option>
                {envSplit.hidden.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>
      </div>

      {/* CARD 5: Optional Compact Municipal Ordinance / Local RAG Dropzone */}
      <section className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] px-5 py-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            onClick={() => setShowRagPanel((v) => !v)}
            className="flex items-center gap-2 text-xs font-semibold text-slate-800 text-left"
          >
            {showRagPanel ? <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />}
            <BookOpen className="w-4 h-4 text-teal-600 shrink-0" />
            <span>선택 · 지자체 조례 / 토지이용계획원 문서 첨부 (로컬 출처 인용 RAG · 개인정보 자동 마스킹)</span>
            {(project.ragDocs?.length || 0) > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 text-[10px] shrink-0">
                {project.ragDocs?.length}건 등록됨
              </span>
            )}
          </button>

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> 조례·계획 문서 추가
            <input
              type="file"
              multiple
              accept="*/*"
              onChange={handleRagUpload}
              className="hidden"
            />
          </label>
        </div>

        {showRagPanel && (
          <div className="mt-3 pt-3 border-t border-black/[0.05] space-y-2">
            {(project.ragDocs || []).length === 0 ? (
              <div className="text-xs text-slate-500">
                등록된 문서가 없습니다. 지자체 건축조례·주차장조례·지구단위계획 문서를 올리면 2·3단계 AI 대화에서 조항 원문을 인용해 검토합니다.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {(project.ragDocs || []).map((doc) => (
                  <div
                    key={doc.id}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-black/[0.08] text-xs"
                  >
                    <span className="font-semibold text-slate-800">{doc.name}</span>
                    <span className="text-[10px] text-slate-400">
                      ({Math.round(doc.text.length / 100) / 10}천자)
                    </span>
                    {doc.kind !== 'brief' && (
                      <button
                        onClick={() => {
                          setBriefDraft(doc.text);
                          setBriefSource(doc.name);
                          applyBriefText(doc.text, doc.name);
                        }}
                        className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10.5px] font-semibold hover:bg-emerald-100"
                        title="이 문서에서 필수항목을 자동 추출해 프로그램에 입력합니다"
                      >
                        요구서로 자동 추출
                      </button>
                    )}
                    <button
                      onClick={() =>
                        onUpdateProject((p) => ({
                          ...p,
                          ragDocs: (p.ragDocs || []).filter((d) => d.id !== doc.id),
                        }))
                      }
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
