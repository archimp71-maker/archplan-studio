import React, { useMemo, useState } from 'react';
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
} from 'lucide-react';
import regulationsJson from '../data/regulations.json';
import conceptCollectionJson from '../data/conceptCollection.json';
import {
  LocalLLMConfig,
  MassingSettings,
  ProgramModel,
  ProgramsData,
  ProjectState,
  RagDocument,
} from '../types';
import {
  COMPETITION_TEMPLATES,
  findParkingForMajor,
  getRelevantEnvFactors,
  matchZoningDistrictByName,
  parseBriefText,
  synthesizeAdaptiveProgram,
} from '../utils/briefEngine';
import { computePolygonArea, scalePolygonToArea } from '../utils/cadastralVector';
import { extractTextFromPdfFile } from '../utils/registryParser';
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
}) => {
  const [briefDraft, setBriefDraft] = useState<string>(project.brief?.rawText || '');
  const [briefSource, setBriefSource] = useState<string>(project.brief?.sourceName || '요구서 직접 입력');
  const [jibunInput, setJibunInput] = useState<string>(project.location || '');
  const [jibunLoading, setJibunLoading] = useState(false);
  const [jibunMsg, setJibunMsg] = useState<string>('');
  const [briefMsg, setBriefMsg] = useState<string>('');
  const [showSiteAdvanced, setShowSiteAdvanced] = useState(false);
  const [showVworldKey, setShowVworldKey] = useState(false);
  const [showConceptGallery, setShowConceptGallery] = useState(false);
  const [showRagPanel, setShowRagPanel] = useState((project.ragDocs?.length || 0) > 0);

  const envSplit = useMemo(
    () =>
      getRelevantEnvFactors(
        currentModel.majorCode,
        project.brief?.rawText || briefDraft,
        project.extraEnvIds || []
      ),
    [currentModel.majorCode, project.brief?.rawText, briefDraft, project.extraEnvIds]
  );

  // Apply parsed brief with Priority 1 (brief rooms) -> Priority 2 (각론 + 계획지 자동 보정)
  const applyBriefText = (rawText: string, sourceName: string) => {
    const cleaned = maskPII(rawText.trim());
    if (!cleaned) return;
    const analysis = parseBriefText(
      cleaned,
      sourceName,
      programsData.models,
      project.site,
      project.selectedModelCode
    );
    const nextModel =
      programsData.models.find((m) => m.code === analysis.inferredModelCode) || currentModel;
    const park = findParkingForMajor(nextModel.majorCode);

    // Extract project title if stated
    const titleMatch = cleaned.match(/(?:사업명|프로젝트명|과업명)\s*[:：]\s*([^\n]+)/);
    const nextName = titleMatch ? titleMatch[1].trim().slice(0, 48) : project.projectName;

    onUpdateProject((prev) => {
      const nextSite = {
        ...prev.site,
        siteArea: analysis.targetSiteArea || prev.site.siteArea,
        floorsAbove: analysis.targetFloors || prev.site.floorsAbove,
        bcrLimit:
          analysis.maxBcrOverride && analysis.maxBcrOverride < prev.site.bcrLimit
            ? analysis.maxBcrOverride
            : prev.site.bcrLimit,
        parkingStandardId: park.id,
        parkingPerSqm: park.sqmPerSpace,
      };
      const synth = synthesizeAdaptiveProgram(
        analysis,
        nextModel,
        nextSite,
        nextModel.grossingFactor
      );
      const nextRagDocs: RagDocument[] = [
        ...(prev.ragDocs || []).filter((d) => d.kind !== 'brief'),
        {
          id: 'brief_main',
          name: sourceName,
          kind: 'brief',
          text: cleaned,
          addedAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
        },
      ];
      return {
        ...prev,
        projectName: nextName,
        selectedModelCode: nextModel.code,
        site: nextSite,
        brief: analysis,
        rooms: synth.rooms,
        programSourceNote: synth.summaryNote,
        grossingFactor: nextModel.grossingFactor,
        zoning: { ...nextModel.zoning },
        ragDocs: nextRagDocs,
      };
    });

    setBriefMsg(
      analysis.requestedRooms.length > 0
        ? `분석 완료: '${nextModel.code} ${nextModel.title}' 매칭 · 요구서 명시 ${analysis.requestedRooms.length}개 실 우선 적용됨`
        : `분석 완료: '${nextModel.code} ${nextModel.title}' 매칭 · 요구서 실 목록 없음 → 건축계획 각론을 계획지 규모에 맞춰 자동 보정됨`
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
    try {
      const text = file.name.toLowerCase().endsWith('.pdf')
        ? await extractTextFromPdfFile(file)
        : await file.text();
      setBriefDraft(text);
      setBriefSource(file.name);
      applyBriefText(text, file.name);
    } catch (err) {
      setBriefMsg(`파일 읽기 오류: ${err instanceof Error ? err.message : String(err)}`);
    }
    e.target.value = '';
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

  const handleSiteQuickChange = (field: 'siteArea' | 'floorsAbove' | 'zoningDistrictId', value: string | number) => {
    onUpdateProject((prev) => {
      const nextSite = { ...prev.site };
      if (field === 'siteArea') {
        nextSite.siteArea = Math.max(50, Number(value) || 500);
      } else if (field === 'floorsAbove') {
        nextSite.floorsAbove = Math.max(1, Math.min(50, Number(value) || 3));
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
        const raw = file.name.toLowerCase().endsWith('.pdf')
          ? await extractTextFromPdfFile(file)
          : await file.text();
        const safeText = maskPII(raw);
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

  return (
    <div className="space-y-4">
      {/* Compact Intro Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        <div>
          <h2 className="text-base font-extrabold text-slate-900">
            1단계 · 핵심 입력 (요구서 · 지번/지적 · 개념 스케치 · 맞춤 주변환경)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            복잡한 설정을 한꺼번에 띄우지 않고, 입력하신 요구서와 용도에 필요한 항목만 자동으로 골라 다음 단계에 연결합니다.
          </p>
        </div>
        <button
          onClick={onNextStep}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 shadow-xs transition"
        >
          2단계 맞춤형 계획 보기 <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* CARD 1: 요구서 / 설계공모지침서 */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-blue-600 text-white text-xs font-extrabold flex items-center justify-center">
              1
            </span>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-blue-600" />
              요구서 · 설계공모지침서 인풋
            </h3>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              스페이스 프로그램 최우선 적용
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) handleLoadTemplate(e.target.value);
              }}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 font-semibold text-slate-700"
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
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-xs font-bold hover:bg-blue-100 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              지침서 PDF / TXT 첨부
              <input type="file" accept=".pdf,.txt,.md" onChange={handleBriefFile} className="hidden" />
            </label>
          </div>
        </div>

        <textarea
          value={briefDraft}
          onChange={(e) => setBriefDraft(e.target.value)}
          rows={4}
          placeholder="클라이언트 요구서 또는 설계공모지침서 핵심 내용을 붙여넣거나 위에서 PDF/샘플을 선택하세요.&#10;예) 용도: 공공도서관 / 대지면적: 1,600㎡ / 연면적: 2,800㎡ / - 종합자료실 750㎡ / - 어린이자료실 360㎡ ... (실 목록을 비워두면 계획지 규모에 맞게 건축계획 각론이 자동 보정됩니다)"
          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs leading-relaxed text-slate-800 focus:bg-white focus:outline-none focus:border-blue-400"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              onClick={() => applyBriefText(briefDraft, briefSource)}
              disabled={!briefDraft.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white font-bold hover:bg-slate-800 disabled:opacity-40"
            >
              <Wand2 className="w-3.5 h-3.5" /> 요구서 분석 · 맞춤형 자동 적용
            </button>
            <span className="text-[11px] text-slate-500">
              현재 매칭 유형: <strong className="text-blue-700">{currentModel.code} {currentModel.title}</strong>
            </span>
          </div>

          {project.brief && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {project.brief.certifications.slice(0, 3).map((c) => (
                <span key={c} className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold border border-indigo-200">
                  {c}
                </span>
              ))}
            </div>
          )}
        </div>

        {briefMsg && (
          <div className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{briefMsg}</span>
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
      <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white text-xs font-extrabold flex items-center justify-center">
              2
            </span>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-emerald-600" />
              지번 입력 · 지적도 · 토지계획 자동 연동
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowVworldKey((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg hover:bg-slate-100"
            >
              <KeyRound className="w-3 h-3" /> VWorld 무료키(선택)
            </button>
            <button
              onClick={() => setShowSiteAdvanced((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg border border-blue-200"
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
            onChange={(e) => setJibunInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleLookupJibun();
            }}
            placeholder="지번 또는 도로명 주소 입력 (예: 서울특별시 마포구 연남동 223-14)"
            className="flex-1 min-w-[260px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold focus:outline-none focus:border-emerald-500"
          />
          <button
            onClick={handleLookupJibun}
            disabled={jibunLoading || !jibunInput.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-40"
          >
            <Search className="w-3.5 h-3.5" />
            {jibunLoading ? '조회 중…' : '지번 자동 조회'}
          </button>
        </div>

        {showVworldKey && (
          <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
            <span className="font-semibold text-slate-600">국토부 VWorld 무료 API 키:</span>
            <input
              type="text"
              value={project.vworldKey || ''}
              onChange={(e) => onUpdateProject((p) => ({ ...p, vworldKey: e.target.value }))}
              placeholder="미입력 시 무료 OpenStreetMap 자동조회 (입력 시 지적필지 폴리곤+용도지역 직연동)"
              className="flex-1 min-w-[240px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono text-[11px]"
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
          <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">대지면적 (㎡)</label>
            <input
              type="number"
              min={50}
              value={Math.round(project.site.siteArea)}
              onChange={(e) => handleSiteQuickChange('siteArea', e.target.value)}
              className="w-full bg-white px-2 py-1 rounded-lg border border-slate-300 font-mono font-bold text-slate-900"
            />
          </div>
          <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">용도지역</label>
            <select
              value={selectedDistrict.id}
              onChange={(e) => handleSiteQuickChange('zoningDistrictId', e.target.value)}
              className="w-full bg-white px-2 py-1 rounded-lg border border-slate-300 font-semibold text-slate-900"
            >
              {zoningDistricts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.bcrMax}/{d.typicalFar}%)
                </option>
              ))}
            </select>
          </div>
          <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">건폐율 / 용적률 (%)</label>
            <div className="font-mono font-bold text-slate-900 py-1">
              {project.site.bcrLimit}% / {project.site.farLimit}%
              <span className="text-[10px] font-normal text-slate-500 ml-1">
                (최대 {Math.round((project.site.siteArea * project.site.farLimit) / 100).toLocaleString()}㎡)
              </span>
            </div>
          </div>
          <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">계획 지상 층수</label>
            <input
              type="number"
              min={1}
              max={50}
              value={project.site.floorsAbove}
              onChange={(e) => handleSiteQuickChange('floorsAbove', e.target.value)}
              className="w-full bg-white px-2 py-1 rounded-lg border border-slate-300 font-mono font-bold text-slate-900"
            />
          </div>
        </div>

        {/* Collapsible Advanced Site Registry & Cadastral Vectorizer */}
        {showSiteAdvanced && (
          <div className="pt-3 border-t border-slate-200">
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
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-violet-600 text-white text-xs font-extrabold flex items-center justify-center">
                3
              </span>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-violet-600" />
                개념 스케치 · 컨셉 인풋
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-violet-200 bg-violet-50 text-violet-800 text-[11px] font-bold hover:bg-violet-100 cursor-pointer">
                <Upload className="w-3 h-3" /> 스케치 업로드
                <input type="file" accept="image/*" onChange={handleSketchUpload} className="hidden" />
              </label>
              <button
                onClick={() => setShowConceptGallery((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-[11px] font-semibold hover:bg-slate-100"
              >
                <Sparkles className="w-3 h-3 text-amber-500" /> 내장 레퍼런스 ({conceptCollectionJson.bundledBoards.length})
              </button>
            </div>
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
            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none focus:border-violet-400"
          />

          {currentMassing.sketchImageDataUrl ? (
            <div className="relative rounded-xl border border-slate-200 overflow-hidden bg-slate-100 h-44">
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
                className="absolute top-2 right-2 px-2 py-1 rounded-lg bg-slate-900/75 text-white text-[10px] font-bold hover:bg-rose-600"
              >
                제거
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 h-32 flex flex-col items-center justify-center text-center p-4 text-xs text-slate-500">
              <div>손스케치 이미지를 올리거나 위 '내장 레퍼런스'에서 컨셉 보드를 선택하세요.</div>
              <div className="text-[11px] text-slate-400 mt-1">
                3단계 디자인 보드에서 직접 스케치하고 AI 대화로 3D 매스를 발전시킬 수 있습니다.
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
                  className="text-left rounded-lg border border-slate-200 overflow-hidden hover:border-violet-500 transition group"
                >
                  <img src={b.file} alt={b.title} className="w-full h-16 object-cover group-hover:scale-105 transition" />
                  <div className="p-1.5 text-[10px] font-semibold text-slate-700 truncate">{b.stage}</div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* CARD 4: 맞춤형 주변환경 인풋 (Progressive Disclosure) */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-amber-500 text-white text-xs font-extrabold flex items-center justify-center">
                4
              </span>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Trees className="w-4 h-4 text-amber-600" />
                맞춤형 주변환경 인풋
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
              {currentModel.code} 맞춤 {envSplit.visible.length}개만 표시
            </span>
          </div>

          <div className="space-y-2.5">
            {envSplit.visible.map((env) => (
              <div key={env.id}>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">{env.label}</label>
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
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-amber-400"
                />
              </div>
            ))}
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
                className="text-[11px] font-semibold text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1"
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
      <section className="bg-white rounded-2xl border border-slate-200 px-5 py-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            onClick={() => setShowRagPanel((v) => !v)}
            className="flex items-center gap-2 text-xs font-bold text-slate-800"
          >
            {showRagPanel ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
            <BookOpen className="w-4 h-4 text-teal-600" />
            선택 · 지자체 조례 / 토지이용계획원 PDF 첨부 (로컬 출처 인용 RAG · 개인정보 자동 마스킹)
            {(project.ragDocs?.length || 0) > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 text-[10px]">
                {project.ragDocs?.length}건 등록됨
              </span>
            )}
          </button>

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-xs font-bold hover:bg-teal-100 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> 조례·계획 PDF 추가
            <input type="file" multiple accept=".pdf,.txt,.md" onChange={handleRagUpload} className="hidden" />
          </label>
        </div>

        {showRagPanel && (
          <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
            {(project.ragDocs || []).length === 0 ? (
              <div className="text-xs text-slate-500">
                등록된 문서가 없습니다. 지자체 건축조례·주차장조례·지구단위계획 PDF를 올리면 2·3단계 AI 대화에서 조항 원문을 인용해 검토합니다.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {(project.ragDocs || []).map((doc) => (
                  <div
                    key={doc.id}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                  >
                    <span className="font-semibold text-slate-800">{doc.name}</span>
                    <span className="text-[10px] text-slate-400">
                      ({Math.round(doc.text.length / 100) / 10}천자)
                    </span>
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
