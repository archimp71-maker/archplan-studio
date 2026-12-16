import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Download,
  Pin,
  Trash2,
  Wand2,
  Palette,
  Sparkles,
  ExternalLink,
  Upload,
  CheckCircle2,
  FolderOpen,
  Layers,
  Image as ImageIcon,
  ClipboardPaste,
  FolderArchive,
} from 'lucide-react';
import {
  ConceptRefItem,
  DesignElementRow,
  ProgramModel,
  ProjectState,
  WebMediaCategory,
  WebMediaItem,
} from '../types';
import {
  analyzeReferenceImage,
  buildConceptQueryChips,
  downloadConceptImage,
  searchConceptWebMedia,
} from '../utils/webMediaSearch';
import {
  listArchivedMedia,
  syncMoodboardToArchive,
  upsertArchivedMedia,
} from '../utils/mediaArchive';

interface Props {
  project: ProjectState;
  currentModel: ProgramModel;
  onUpdateProject: (updater: (prev: ProjectState) => ProjectState) => void;
  onSendToVectorStudy: (dataUrl: string, title: string, category: WebMediaCategory) => void;
  onOpenArchivePicker: () => void;
}

const CATEGORIES: { id: WebMediaCategory; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'architecture', label: '건축·공간 사진' },
  { id: 'sculpture', label: '조형·오브제' },
  { id: 'geometry', label: '도형·패턴·다이어그램' },
  { id: 'material', label: '재료·외피' },
];

export const ConceptMediaModule: React.FC<Props> = ({
  project,
  currentModel,
  onUpdateProject,
  onSendToVectorStudy,
  onOpenArchivePicker,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [category, setCategory] = useState<WebMediaCategory>('architecture');
  const [query, setQuery] = useState<string>(
    project.concept?.conceptStatement || `${currentModel.title.split(' ')[0]} 중정 빛`
  );
  const [searching, setSearching] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [results, setResults] = useState<WebMediaItem[]>([]);
  const [expandedQuery, setExpandedQuery] = useState<string>('');
  const [sourcesUsed, setSourcesUsed] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [lastSavedDir, setLastSavedDir] = useState<string>('');
  const [archiveCount, setArchiveCount] = useState<number>(0);

  const moodboard: ConceptRefItem[] = project.conceptMoodboard || [];
  const queryChips = useMemo(() => buildConceptQueryChips(project, currentModel), [project, currentModel]);

  const refreshArchiveCount = async () => {
    const all = await listArchivedMedia();
    setArchiveCount(all.length);
  };

  useEffect(() => {
    syncMoodboardToArchive(project).then(refreshArchiveCount);
  }, [project.conceptMoodboard?.length]);

  const runSearch = async (qOverride?: string, catOverride?: WebMediaCategory) => {
    const q = (qOverride ?? query).trim();
    const cat = catOverride ?? category;
    if (!q) return;
    if (qOverride !== undefined) setQuery(q);
    if (catOverride !== undefined) setCategory(cat);
    setSearching(true);
    setStatusMsg('');
    try {
      const res = await searchConceptWebMedia(q, cat, 16);
      setResults(res.items);
      setExpandedQuery(res.expandedQuery);
      setSourcesUsed(res.sources);
      if (!res.ok) {
        setStatusMsg(res.error || '검색 결과가 없습니다.');
      } else {
        setStatusMsg(
          `총 ${res.items.length}건 검색 완료 (${res.sources.join(' · ')}) — 검색어: "${res.expandedQuery}"`
        );
      }
    } catch (err) {
      setStatusMsg(`검색 오류: ${String(err)}`);
    } finally {
      setSearching(false);
    }
  };

  // Support Ctrl+V image paste directly from Pinterest / ArchDaily / Snipping Tool
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const it of Array.from(items)) {
        if (it.type.startsWith('image/')) {
          const blob = it.getAsFile();
          if (!blob) continue;
          const fr = new FileReader();
          fr.onload = async () => {
            if (typeof fr.result === 'string') {
              await addLocalDataUrlToMoodboard(fr.result, `클립보드_참고_${moodboard.length + 1}`, category);
            }
          };
          fr.readAsDataURL(blob);
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [category, moodboard.length]);

  const addLocalDataUrlToMoodboard = async (
    dataUrl: string,
    title: string,
    cat: WebMediaCategory,
    meta?: Partial<ConceptRefItem>
  ) => {
    const analysis = await analyzeReferenceImage(dataUrl);
    const archived = await upsertArchivedMedia({
      title,
      category: cat,
      source: meta?.source || 'Local',
      creator: meta?.creator,
      license: meta?.license,
      landingUrl: meta?.landingUrl,
      localPath: meta?.localPath,
      imageDataUrl: dataUrl,
      analysis,
      queryHint: query,
      projectName: project.projectName,
      modelCode: project.selectedModelCode,
    });
    await refreshArchiveCount();
    const item: ConceptRefItem = {
      id: archived.id,
      title,
      category: cat,
      source: meta?.source || 'Local',
      creator: meta?.creator,
      license: meta?.license,
      landingUrl: meta?.landingUrl,
      localPath: meta?.localPath,
      imageDataUrl: dataUrl,
      memo: analysis?.designPrompt || '',
      analysis,
      addedAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
    };
    onUpdateProject((p) => {
      const prev = p.conceptMoodboard || [];
      if (prev.some((x) => x.id === item.id)) return p;
      return { ...p, conceptMoodboard: [item, ...prev].slice(0, 18) };
    });
    setStatusMsg(
      meta?.localPath
        ? `다운로드 · 누적 자료실 축적 & 무드보드 저장 완료 (${meta.localPath})`
        : `누적 자료실 자동 축적 & 무드보드 추가 완료 — 색상·재료·조형 성향 분석됨`
    );
  };

  const handleDownloadAndPin = async (item: WebMediaItem, triggerBrowserSave = false) => {
    setDownloadingId(item.id);
    try {
      const saveDir = project.referenceFolderPath
        ? `${project.referenceFolderPath}\\02_컨셉_다이어그램_ConceptDiagram`
        : undefined;
      const res = await downloadConceptImage(item, saveDir, triggerBrowserSave);
      if (!res.ok || !res.dataUrl) {
        setStatusMsg(res.error || '이미지 다운로드 실패');
        return;
      }
      if (res.filePath) {
        const dir = res.filePath.replace(/[\\/][^\\/]+$/, '');
        setLastSavedDir(dir);
      }
      await addLocalDataUrlToMoodboard(res.dataUrl, item.title, item.category, {
        source: item.source,
        creator: item.creator,
        license: item.license,
        landingUrl: item.landingUrl,
        localPath: res.filePath,
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleLocalFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.slice(0, 4).forEach((file) => {
      const fr = new FileReader();
      fr.onload = async () => {
        if (typeof fr.result === 'string') {
          await addLocalDataUrlToMoodboard(fr.result, file.name.replace(/\.[^.]+$/, ''), category);
        }
      };
      fr.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const handleApplyToConceptElements = (ref: ConceptRefItem) => {
    const an = ref.analysis;
    const nextCode = `E-${String((project.concept.elements?.length || 0) + 1).padStart(2, '0')}`;
    const el: DesignElementRow = {
      id: `ref_el_${Date.now().toString(36)}`,
      code: nextCode,
      category: ref.category === 'material' ? '외피' : ref.category === 'sculpture' || ref.category === 'geometry' ? '매스' : '공간',
      principleCode: project.concept.principles?.[0]?.code || 'P1',
      element: `[참고] ${ref.title.slice(0, 26)}`,
      spec:
        ref.memo ||
        an?.designPrompt ||
        `${an?.materials.join(', ') || '참고 이미지'} · ${an?.formTendency || ''}`,
    };
    onUpdateProject((p) => ({
      ...p,
      concept: {
        ...p.concept,
        elements: [...(p.concept.elements || []), el],
      },
      massing: p.massing
        ? {
            ...p.massing,
            designDevNotes: [p.massing.designDevNotes, `[무드보드 반영] ${el.element}: ${el.spec}`]
              .filter(Boolean)
              .join('\n'),
          }
        : p.massing,
    }));
    setStatusMsg(`「${ref.title.slice(0, 24)}」의 조형·재료 분석을 컨셉 워크시트(${nextCode})와 디자인 노트에 반영했습니다.`);
  };

  return (
    <div className="space-y-5">
      {/* Top Search Card */}
      <section className="surface p-5 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-slate-800" strokeWidth={1.8} />
              <h3 className="text-[15px] font-semibold text-slate-900">
                컨셉 유사 미디어 · 사진 · 조형 · 도형 웹 검색 & 누적 아카이브
              </h3>
            </div>
            <p className="text-[12px] text-slate-500 mt-0.5">
              찾은 이미지는 프로젝트마다 자동 축적되며, <strong>축적 자료 선택 창</strong>에서 현재 컨셉에 적합한 이미지만 골라 무드보드·외피·3D 벡터로 반영할 수 있습니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={onOpenArchivePicker}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-900 text-[#f6f4f0] text-xs font-medium hover:bg-slate-800 lift"
            >
              <FolderArchive className="w-3.5 h-3.5" /> 축적 자료에서 적합 이미지 선택 ({archiveCount})
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleLocalFileUpload}
              className="hidden"
            />
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-black/[0.1] text-slate-700 text-xs font-medium hover:border-slate-400"
            >
              <Upload className="w-3.5 h-3.5" /> 내 사진/카메라 추가
            </button>
            {lastSavedDir && window.archplanAPI?.openPath && (
              <button
                onClick={() => window.archplanAPI?.openPath?.(lastSavedDir)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-black/[0.1] text-slate-700 text-xs font-medium hover:border-slate-400"
              >
                <FolderOpen className="w-3.5 h-3.5" /> 다운로드 폴더
              </button>
            )}
          </div>
        </div>

        {/* Category pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1 rounded-full border font-medium transition ${
                category === c.id
                  ? 'bg-slate-900 text-[#f6f4f0] border-slate-900'
                  : 'bg-white text-slate-600 border-black/[0.1] hover:border-slate-400'
              }`}
            >
              {c.label}
            </button>
          ))}
          <span className="text-[11px] text-slate-400 ml-auto hidden sm:inline-flex items-center gap-1">
            <ClipboardPaste className="w-3 h-3" /> Pinterest·ArchDaily 이미지는 Ctrl+V로 바로 붙여넣기 가능
          </span>
        </div>

        {/* Search input */}
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') runSearch();
            }}
            placeholder="한국어 또는 영문 (예: 중정 노출 콘크리트 빛, 유기적 곡선 조형, 기하학 파사드 패턴)"
            className="flex-1 px-4 py-2.5 rounded-full border border-black/[0.12] bg-white text-[13px] focus:outline-none focus:border-slate-500"
          />
          <button
            onClick={() => runSearch()}
            disabled={searching}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-slate-900 text-[#f6f4f0] text-xs font-medium hover:bg-slate-800 lift disabled:opacity-40"
          >
            <Search className="w-3.5 h-3.5" /> {searching ? '웹 검색 중...' : '유사 이미지 검색'}
          </button>
        </div>

        {/* Auto-suggested concept chips */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
          <span className="text-slate-400 inline-flex items-center gap-1 mr-1">
            <Sparkles className="w-3 h-3" /> 컨셉 추천 검색:
          </span>
          {queryChips.map((chip, idx) => (
            <button
              key={idx}
              onClick={() => runSearch(chip.query, chip.category)}
              disabled={searching}
              className="px-2.5 py-1 rounded-full bg-[#f6f4f0] border border-black/[0.08] text-slate-700 hover:border-slate-900 hover:text-slate-900 transition"
            >
              {chip.label}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div className="px-3.5 py-2 rounded-xl bg-[#f6f4f0] border border-black/[0.06] text-xs text-slate-700 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="truncate">{statusMsg}</span>
            </span>
            <button onClick={() => setStatusMsg('')} className="text-[11px] text-slate-400 hover:text-slate-700 shrink-0">
              닫기
            </button>
          </div>
        )}
      </section>

      {/* Search Results Grid */}
      {results.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-semibold text-slate-900">
              웹 검색 결과 ({results.length}건)
              {expandedQuery && (
                <span className="font-normal text-slate-500 ml-2">키워드: {expandedQuery}</span>
              )}
            </div>
            <div className="text-[11px] text-slate-400">출처: {sourcesUsed.join(' · ')}</div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {results.map((item) => {
              const busy = downloadingId === item.id;
              return (
                <div
                  key={item.id}
                  className="surface overflow-hidden flex flex-col justify-between group"
                >
                  <div className="relative bg-[#f0ede7] aspect-[4/3] overflow-hidden">
                    <img
                      src={item.thumbUrl}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition duration-300"
                    />
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-slate-900/75 text-[#f6f4f0] text-[10px] font-medium backdrop-blur-xs">
                      {item.source} · {item.license}
                    </span>
                  </div>
                  <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="text-[12px] font-semibold text-slate-900 line-clamp-2 leading-snug">
                        {item.title}
                      </div>
                      <div className="text-[10.5px] text-slate-400 truncate mt-0.5">{item.creator}</div>
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        onClick={() => handleDownloadAndPin(item, !window.archplanAPI?.isElectron)}
                        disabled={busy}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-full bg-slate-900 text-[#f6f4f0] text-[11px] font-medium hover:bg-slate-800 disabled:opacity-40"
                      >
                        <Download className="w-3 h-3" /> {busy ? '저장 중...' : '다운·참고핀'}
                      </button>
                      {item.landingUrl && (
                        <button
                          onClick={() => {
                            if (window.archplanAPI?.openExternal) window.archplanAPI.openExternal(item.landingUrl as string);
                            else window.open(item.landingUrl, '_blank', 'noopener');
                          }}
                          className="p-1.5 rounded-full border border-black/[0.1] bg-white text-slate-500 hover:text-slate-900"
                          title="원본 페이지 열기"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Pinned Concept Reference Moodboard */}
      <section className="surface p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Pin className="w-4 h-4 text-slate-800" strokeWidth={1.8} />
              <h3 className="text-[15px] font-semibold text-slate-900">
                내 프로젝트 컨셉 무드보드 ({moodboard.length})
              </h3>
            </div>
            <p className="text-[12px] text-slate-500 mt-0.5">
              다운받은 이미지에서 추출한 <strong>5색 재료 팔레트 · 조형 성향</strong>을 디자인 보드와 컨셉 워크시트에 바로 반영하거나, <strong>스케치·벡터</strong>로 넘겨 3D(SketchUp·CAD·Revit)로 발전시킬 수 있습니다.
            </p>
          </div>
        </div>

        {moodboard.length === 0 ? (
          <div className="paper-canvas rounded-2xl border border-dashed border-black/[0.12] p-8 text-center space-y-2">
            <ImageIcon className="w-6 h-6 text-slate-400 mx-auto" />
            <div className="text-[13px] font-semibold text-slate-700">아직 고정된 참고 이미지가 없습니다</div>
            <p className="text-xs text-slate-500">
              위 추천 검색어를 눌러 웹에서 건축 사진·조형·도형을 검색해 다운로드하거나, 내 사진/클립보드(`Ctrl+V`)로 추가해 보세요.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {moodboard.map((ref) => (
              <div
                key={ref.id}
                className="rounded-2xl bg-[#fdfcfa] border border-black/[0.08] overflow-hidden flex flex-col sm:flex-row"
              >
                <div className="sm:w-44 shrink-0 bg-[#f0ede7] relative min-h-[150px]">
                  <img
                    src={ref.imageDataUrl}
                    alt={ref.title}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-slate-900/75 text-white text-[10px]">
                    {ref.source}
                  </span>
                </div>

                <div className="p-3.5 flex-1 min-w-0 flex flex-col justify-between gap-2.5 text-xs">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-[13px] text-slate-900 truncate" title={ref.title}>
                        {ref.title}
                      </div>
                      <button
                        onClick={() =>
                          onUpdateProject((p) => ({
                            ...p,
                            conceptMoodboard: (p.conceptMoodboard || []).filter((x) => x.id !== ref.id),
                          }))
                        }
                        className="text-slate-400 hover:text-rose-600 shrink-0"
                        title="무드보드에서 제거"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Extracted 5-color architectural palette */}
                    {ref.analysis && ref.analysis.palette.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1">
                          {ref.analysis.palette.map((sw, i) => (
                            <div
                              key={i}
                              className="h-5 flex-1 rounded-md border border-black/[0.08]"
                              style={{ backgroundColor: sw.hex }}
                              title={`${sw.hex} (${sw.pct}%) — ${sw.materialHint}`}
                            />
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {ref.analysis.materials.map((m, i) => (
                            <span
                              key={i}
                              className="px-2 py-0.5 rounded-full bg-[#f6f4f0] border border-black/[0.07] text-[10.5px] text-slate-700"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                        <div className="text-[11px] text-slate-600 leading-relaxed">
                          <span className="font-semibold text-slate-800">{ref.analysis.formTendency}</span>
                          <span className="text-slate-400"> · </span>
                          {ref.analysis.lightTendency}
                        </div>
                      </div>
                    )}

                    <input
                      type="text"
                      value={ref.memo}
                      onChange={(e) =>
                        onUpdateProject((p) => ({
                          ...p,
                          conceptMoodboard: (p.conceptMoodboard || []).map((x) =>
                            x.id === ref.id ? { ...x, memo: e.target.value } : x
                          ),
                        }))
                      }
                      placeholder="디자인 적용 메모 (예: 남측 파사드 목재 루버 리듬 참고)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-black/[0.09] bg-white text-[11.5px]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-black/[0.06]">
                    <button
                      onClick={() => onSendToVectorStudy(ref.imageDataUrl, ref.title, ref.category)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-slate-900 text-[#f6f4f0] text-[11px] font-medium hover:bg-slate-800"
                    >
                      <Wand2 className="w-3 h-3" /> 조형·도형 벡터화
                    </button>
                    <button
                      onClick={() => handleApplyToConceptElements(ref)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-black/[0.12] text-slate-800 text-[11px] font-medium hover:border-slate-900"
                    >
                      <Palette className="w-3 h-3" /> 컨셉·외피 반영
                    </button>
                    {ref.localPath && (
                      <span className="text-[10px] text-emerald-700 inline-flex items-center gap-0.5 ml-auto">
                        <Layers className="w-3 h-3" /> PC 저장됨
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
