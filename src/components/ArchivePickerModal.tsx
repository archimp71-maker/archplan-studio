import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Search,
  Sparkles,
  Check,
  Pin,
  Palette,
  Wand2,
  Trash2,
  Upload,
  FolderArchive,
  SlidersHorizontal,
} from 'lucide-react';
import {
  ConceptRefItem,
  DesignElementRow,
  ProgramModel,
  ProjectState,
  WebMediaCategory,
} from '../types';
import {
  ArchivedMediaItem,
  archiveItemToConceptRef,
  deleteArchivedMedia,
  listArchivedMedia,
  markArchivedMediaUsed,
  scoreArchiveForProject,
  upsertArchivedMedia,
} from '../utils/mediaArchive';
import { analyzeReferenceImage } from '../utils/webMediaSearch';

interface Props {
  open: boolean;
  onClose: () => void;
  project: ProjectState;
  currentModel: ProgramModel;
  onUpdateProject: (updater: (prev: ProjectState) => ProjectState) => void;
  onSendToVectorStudy: (dataUrl: string, title: string, category: WebMediaCategory) => void;
}

const CAT_FILTERS: { id: WebMediaCategory; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'architecture', label: '건축·공간' },
  { id: 'sculpture', label: '조형·오브제' },
  { id: 'geometry', label: '도형·패턴' },
  { id: 'material', label: '재료·외피' },
];

export const ArchivePickerModal: React.FC<Props> = ({
  open,
  onClose,
  project,
  currentModel,
  onUpdateProject,
  onSendToVectorStudy,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [items, setItems] = useState<ArchivedMediaItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filterCat, setFilterCat] = useState<WebMediaCategory>('all');
  const [searchText, setSearchText] = useState('');
  const [sortBy, setSortBy] = useState<'fit' | 'recent' | 'used'>('fit');
  const [toast, setToast] = useState('');

  const reload = async () => {
    const all = await listArchivedMedia();
    setItems(all);
  };

  useEffect(() => {
    if (open) {
      setSelectedIds([]);
      setToast('');
      reload();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const scored = useMemo(
    () => scoreArchiveForProject(items, project, currentModel),
    [items, project, currentModel]
  );

  const visible = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    let list = scored.filter(({ item }) => {
      if (filterCat !== 'all' && item.category !== filterCat) return false;
      if (!q) return true;
      const hay = `${item.title} ${item.tags.join(' ')} ${(item.projectNames || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
    if (sortBy === 'recent') {
      list = list.slice().sort((a, b) => (b.item.createdAt || '').localeCompare(a.item.createdAt || ''));
    } else if (sortBy === 'used') {
      list = list.slice().sort((a, b) => (b.item.usedCount || 0) - (a.item.usedCount || 0));
    }
    return list;
  }, [scored, filterCat, searchText, sortBy]);

  if (!open) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedItems = items.filter((x) => selectedIds.includes(x.id));
  const pinnedIds = new Set((project.conceptMoodboard || []).map((m) => m.id));

  const handleSelectTop3 = () => {
    setSelectedIds(visible.slice(0, 3).map((v) => v.item.id));
  };

  const handleApplyToMoodboard = async (alsoAddConceptElements: boolean) => {
    if (selectedItems.length === 0) return;
    await markArchivedMediaUsed(selectedIds, project.projectName, project.selectedModelCode);
    const refs: ConceptRefItem[] = selectedItems.map(archiveItemToConceptRef);

    onUpdateProject((p) => {
      const existing = p.conceptMoodboard || [];
      const existingIds = new Set(existing.map((e) => e.id));
      const mergedMood = [...refs.filter((r) => !existingIds.has(r.id)), ...existing].slice(0, 20);

      if (!alsoAddConceptElements) {
        return { ...p, conceptMoodboard: mergedMood };
      }

      const prevEls = p.concept.elements || [];
      const addedEls: DesignElementRow[] = selectedItems.map((it, idx) => ({
        id: `arc_el_${Date.now().toString(36)}_${idx}`,
        code: `E-${String(prevEls.length + idx + 1).padStart(2, '0')}`,
        category: it.category === 'material' ? '외피' : it.category === 'sculpture' || it.category === 'geometry' ? '매스' : '공간',
        principleCode: p.concept.principles?.[0]?.code || 'P1',
        element: `[축적자료] ${it.title.slice(0, 24)}`,
        spec: it.analysis?.designPrompt || `${it.tags.slice(0, 4).join(', ')}`,
      }));
      return {
        ...p,
        conceptMoodboard: mergedMood,
        concept: { ...p.concept, elements: [...prevEls, ...addedEls] },
        massing: p.massing
          ? {
              ...p.massing,
              designDevNotes: [
                p.massing.designDevNotes,
                ...addedEls.map((e) => `[축적자료 반영] ${e.element}: ${e.spec}`),
              ]
                .filter(Boolean)
                .join('\n'),
            }
          : p.massing,
      };
    });

    setToast(
      alsoAddConceptElements
        ? `선택한 ${selectedItems.length}장을 무드보드와 컨셉 워크시트(외피·매스 요소)에 일괄 반영했습니다.`
        : `선택한 ${selectedItems.length}장을 현재 프로젝트 무드보드에 반영했습니다.`
    );
    setTimeout(() => onClose(), 600);
  };

  const handleSendFirstToVector = async () => {
    const first = selectedItems[0];
    if (!first) return;
    await markArchivedMediaUsed([first.id], project.projectName, project.selectedModelCode);
    onSendToVectorStudy(first.imageDataUrl, first.title, first.category);
    onClose();
  };

  const handleUploadMore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.slice(0, 6).forEach((file) => {
      const fr = new FileReader();
      fr.onload = async () => {
        if (typeof fr.result !== 'string') return;
        const analysis = await analyzeReferenceImage(fr.result);
        await upsertArchivedMedia({
          title: file.name.replace(/\.[^.]+$/, ''),
          category: filterCat === 'all' ? 'architecture' : filterCat,
          source: 'Local',
          imageDataUrl: fr.result,
          analysis,
          projectName: project.projectName,
          modelCode: project.selectedModelCode,
        });
        await reload();
      };
      fr.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const modalNode = (
    <div
      onClick={onClose}
      className="no-print fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm animate-fade flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#f6f4f0] w-full max-w-5xl max-h-[90vh] rounded-3xl shadow-2xl border border-black/[0.08] flex flex-col overflow-hidden animate-rise"
      >
        {/* Header */}
        <div className="bg-[#fdfcfa] border-b border-black/[0.07] px-5 py-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[15px] font-semibold text-slate-900 flex items-center gap-2">
              <FolderArchive className="w-4 h-4 text-slate-700" strokeWidth={1.8} />
              축적 자료에서 적합한 이미지 선택 · 반영 ({items.length}장 누적됨)
            </div>
            <p className="text-[11.5px] text-slate-500 mt-0.5">
              여러 프로젝트에서 검색·다운로드·추가한 이미지가 자동 축적됩니다. 현재 컨셉(<strong>{project.concept?.conceptStatement || currentModel.title}</strong>) 적합도순으로 골라 반영하세요.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input ref={fileRef} type="file" accept="image/*" multiple onChange={handleUploadMore} className="hidden" />
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-black/[0.1] text-xs font-medium text-slate-700 hover:border-slate-400"
            >
              <Upload className="w-3.5 h-3.5" /> 사진 축적 추가
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-black/[0.05]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter & Sort toolbar */}
        <div className="bg-[#fdfcfa]/80 border-b border-black/[0.06] px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {CAT_FILTERS.map((c) => (
              <button
                key={c.id}
                onClick={() => setFilterCat(c.id)}
                className={`px-2.5 py-1 rounded-full border font-medium transition ${
                  filterCat === c.id
                    ? 'bg-slate-900 text-[#f6f4f0] border-slate-900'
                    : 'bg-white text-slate-600 border-black/[0.1] hover:border-slate-400'
                }`}
              >
                {c.label}
              </button>
            ))}
            <button
              onClick={handleSelectTop3}
              disabled={visible.length === 0}
              className="ml-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200 font-medium hover:bg-blue-100 disabled:opacity-40"
            >
              <Sparkles className="w-3 h-3" /> 적합 Top 3 자동 선택
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="키워드·프로젝트명 필터"
                className="pl-8 pr-3 py-1 rounded-full border border-black/[0.1] bg-white text-xs w-44 focus:outline-none focus:border-slate-500"
              />
            </div>
            <div className="inline-flex items-center gap-1 bg-black/[0.04] p-0.5 rounded-full text-[11px]">
              <SlidersHorizontal className="w-3 h-3 text-slate-400 ml-1.5" />
              {(
                [
                  ['fit', '적합도순'],
                  ['recent', '최신순'],
                  ['used', '자주 쓴 순'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setSortBy(id)}
                  className={`px-2.5 py-1 rounded-full font-medium transition ${
                    sortBy === id ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {toast && (
            <div className="mb-3 px-4 py-2 rounded-xl bg-slate-900 text-[#f6f4f0] text-xs">{toast}</div>
          )}

          {visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-black/[0.12] bg-white p-10 text-center space-y-2">
              <FolderArchive className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="text-[13.5px] font-semibold text-slate-800">축적된 참고 이미지가 아직 없습니다</div>
              <p className="text-xs text-slate-500">
                [레퍼런스·무드보드]에서 웹 검색 후 이미지를 다운받거나 위 [사진 축적 추가]로 넣으면 프로젝트가 바뀌어도 이곳에 계속 쌓입니다.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {visible.map(({ item, fitScore, fitReasons }) => {
                const selected = selectedIds.includes(item.id);
                const alreadyPinned = pinnedIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    onClick={() => toggleSelect(item.id)}
                    className={`cursor-pointer rounded-2xl bg-[#fdfcfa] border overflow-hidden transition flex flex-col justify-between ${
                      selected
                        ? 'border-slate-900 ring-2 ring-slate-900/15 shadow-sm'
                        : 'border-black/[0.08] hover:border-slate-400'
                    }`}
                  >
                    <div className="relative aspect-[16/10] bg-[#ece8e0] overflow-hidden">
                      <img src={item.imageDataUrl} alt={item.title} className="w-full h-full object-cover" />
                      <div className="absolute top-2 left-2 flex items-center gap-1">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                            fitScore >= 70
                              ? 'bg-emerald-700 text-white'
                              : fitScore >= 50
                                ? 'bg-slate-900/85 text-white'
                                : 'bg-white/90 text-slate-700'
                          }`}
                        >
                          적합 {fitScore}%
                        </span>
                        {alreadyPinned && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-medium">
                            현재 보드 핀됨
                          </span>
                        )}
                      </div>
                      <div
                        className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center border transition ${
                          selected
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'bg-white/85 border-black/[0.2] text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </div>
                    </div>

                    <div className="p-3 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-slate-900 truncate" title={item.title}>
                          {item.title}
                        </div>
                        <button
                          onClick={async (e) => {
                            e.stopPropagation();
                            await deleteArchivedMedia(item.id);
                            setSelectedIds((prev) => prev.filter((x) => x !== item.id));
                            await reload();
                          }}
                          className="text-slate-400 hover:text-rose-600 shrink-0"
                          title="아카이브에서 영구 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {fitReasons.map((r, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 text-[10px] font-medium"
                          >
                            {r}
                          </span>
                        ))}
                      </div>

                      {item.analysis?.palette && item.analysis.palette.length > 0 && (
                        <div className="flex items-center gap-1">
                          {item.analysis.palette.map((sw, i) => (
                            <span
                              key={i}
                              className="h-3.5 flex-1 rounded-sm border border-black/[0.08]"
                              style={{ backgroundColor: sw.hex }}
                              title={sw.materialHint}
                            />
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[10.5px] text-slate-400 pt-1 border-t border-black/[0.05]">
                        <span className="truncate">
                          {item.projectNames?.length ? `이력: ${item.projectNames[0]}` : item.source}
                        </span>
                        <span className="shrink-0 font-mono">활용 {item.usedCount || 1}회</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer action bar */}
        <div className="bg-[#fdfcfa] border-t border-black/[0.07] px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-slate-600">
            선택됨: <strong className="text-slate-900">{selectedIds.length}장</strong>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleSendFirstToVector}
              disabled={selectedIds.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-black/[0.12] text-slate-800 font-medium hover:border-slate-900 disabled:opacity-40"
            >
              <Wand2 className="w-3.5 h-3.5" /> 선택 1장 → 조형·도형 벡터화
            </button>
            <button
              onClick={() => handleApplyToMoodboard(false)}
              disabled={selectedIds.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-black/[0.12] text-slate-800 font-medium hover:border-slate-900 disabled:opacity-40"
            >
              <Pin className="w-3.5 h-3.5" /> 무드보드에 반영 ({selectedIds.length})
            </button>
            <button
              onClick={() => handleApplyToMoodboard(true)}
              disabled={selectedIds.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-slate-900 text-[#f6f4f0] font-medium hover:bg-slate-800 disabled:opacity-40"
            >
              <Palette className="w-3.5 h-3.5" /> 무드보드 + 컨셉·외피 일괄 반영
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
