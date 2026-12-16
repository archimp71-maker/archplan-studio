import React, { useEffect, useMemo, useState } from 'react';
import {
  FolderPlus,
  FolderOpen,
  RefreshCw,
  Upload,
  ExternalLink,
  Search,
  Image as ImageIcon,
  FileCode2,
  Send,
  Sparkles,
} from 'lucide-react';
import { ReferenceFileItem } from '../types';
import conceptCollectionJson from '../data/conceptCollection.json';

interface Props {
  folderPath: string;
  onChangeFolderPath: (p: string) => void;
  onSendImageToSketch: (dataUrl: string) => void;
}

const STAGES = [
  { id: 'ALL', label: '전체 단계', query: 'architecture design diagram' },
  { id: '00_임시수집함_Inbox', label: '00 임시수집함', query: 'architecture concept board' },
  { id: '01_대지분석_SiteAnalysis', label: '01 대지분석', query: 'architecture site analysis diagram' },
  { id: '02_컨셉_다이어그램_ConceptDiagram', label: '02 컨셉·다이어그램', query: 'architecture concept parti diagram' },
  { id: '03_스페이스프로그램_SpaceProgram', label: '03 스페이스프로그램', query: 'architecture program axonometric diagram' },
  { id: '04_조닝_동선_ZoningCirculation', label: '04 조닝·동선', query: 'architecture zoning circulation diagram' },
  { id: '05_매스스터디_MassingStudy', label: '05 매스스터디', query: 'architecture massing study diagram' },
  { id: '06_평면_Plan', label: '06 평면', query: 'architectural floor plan presentation' },
  { id: '07_입면_단면_ElevationSection', label: '07 입면·단면', query: 'architectural section perspective elevation' },
  { id: '08_투시도_외부공간_PerspectiveLandscape', label: '08 투시도·외부', query: 'architectural collage visualization' },
  { id: '99_템플릿_소스_Assets', label: '99 템플릿·소스', query: 'architecture cad blocks cutouts' },
];

const MEDIA = [
  { id: 'ALL', label: '전체 매체', kw: '' },
  { id: 'A_스케치_Sketch', label: 'A 스케치', kw: 'hand sketch' },
  { id: 'B_일러스트_다이어그램_Illustrator', label: 'B 일러스트', kw: 'illustrator vector' },
  { id: 'C_캐드_도면_CAD', label: 'C 캐드(CAD)', kw: 'cad drawing lineweight' },
  { id: 'D_포토샵_콜라주_Photoshop', label: 'D 포토샵', kw: 'photoshop collage' },
  { id: 'E_3D_모형_렌더_3DModel', label: 'E 3D·모형', kw: '3d model render' },
];

export const ReferenceModule: React.FC<Props> = ({
  folderPath,
  onChangeFolderPath,
  onSendImageToSketch,
}) => {
  const [files, setFiles] = useState<ReferenceFileItem[]>([]);
  const [exists, setExists] = useState<boolean>(false);
  const [stageFilter, setStageFilter] = useState<string>('ALL');
  const [mediaFilter, setMediaFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [lightbox, setLightbox] = useState<{ item: ReferenceFileItem; url: string } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  const isElectron = !!window.archplanAPI?.isElectron;

  const scan = async (dir = folderPath) => {
    if (!window.archplanAPI?.refScanFolder) return;
    setBusy(true);
    const res = await window.archplanAPI.refScanFolder(dir);
    setBusy(false);
    setExists(res.exists);
    setFiles(res.files || []);
    if (res.ok) {
      setStatusMsg(`스캔 완료: 총 ${res.files.length}개 자료 감지 (${dir})`);
    }
  };

  useEffect(() => {
    if (isElectron && folderPath) {
      scan(folderPath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderPath]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (stageFilter !== 'ALL' && f.stage !== stageFilter) return false;
      if (mediaFilter !== 'ALL' && f.media !== mediaFilter) return false;
      if (q && !f.name.toLowerCase().includes(q) && !f.relPath.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [files, stageFilter, mediaFilter, search]);

  // Lazy-load image thumbnails for visible filtered items (first 36)
  useEffect(() => {
    if (!window.archplanAPI?.refReadImage) return;
    let active = true;
    const toLoad = filtered.filter((f) => f.isImage && !thumbs[f.fullPath]).slice(0, 36);
    if (toLoad.length === 0) return;
    (async () => {
      for (const item of toLoad) {
        if (!active) break;
        const r = await window.archplanAPI!.refReadImage!(item.fullPath);
        if (active && r.ok && r.dataUrl) {
          setThumbs((prev) => ({ ...prev, [item.fullPath]: r.dataUrl! }));
        }
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered]);

  const handleInitFolders = async () => {
    if (!window.archplanAPI?.refInitFolders) {
      setStatusMsg('Windows EXE 앱에서 실행하면 내 PC 드라이브에 47개 폴더가 즉시 생성됩니다.');
      return;
    }
    const res = await window.archplanAPI.refInitFolders(folderPath);
    if (res.ok) {
      setStatusMsg(`완료! ${folderPath} 아래에 분류 폴더를 생성했습니다 (신규 ${res.created}개).`);
      await scan(folderPath);
      window.archplanAPI.openPath?.(folderPath);
    } else {
      setStatusMsg(`폴더 생성 오류: ${res.error}`);
    }
  };

  const handlePickFolder = async () => {
    if (!window.archplanAPI?.refPickFolder) return;
    const res = await window.archplanAPI.refPickFolder(folderPath);
    if (res.ok && res.folderPath) {
      onChangeFolderPath(res.folderPath);
    }
  };

  const handleImport = async () => {
    if (!window.archplanAPI?.refImportFiles) return;
    const targetStage = stageFilter === 'ALL' ? '00_임시수집함_Inbox' : stageFilter;
    const res = await window.archplanAPI.refImportFiles(folderPath, targetStage, mediaFilter);
    if (res.ok) {
      setStatusMsg(`${res.copied}개 파일을 [${targetStage}] 폴더로 복사했습니다.`);
      await scan(folderPath);
    } else if (!res.canceled && res.error) {
      setStatusMsg(`가져오기 오류: ${res.error}`);
    }
  };

  const openSearchSite = (site: 'pinterest' | 'archdaily' | 'behance' | 'issuu') => {
    const stObj = STAGES.find((s) => s.id === stageFilter) || STAGES[0];
    const mdObj = MEDIA.find((m) => m.id === mediaFilter) || MEDIA[0];
    const q = encodeURIComponent(`${stObj.query} ${mdObj.kw}`.trim());
    const url =
      site === 'pinterest'
        ? `https://www.pinterest.com/search/pins/?q=${q}`
        : site === 'archdaily'
        ? `https://www.archdaily.com/search/projects?q=${q}`
        : site === 'behance'
        ? `https://www.behance.net/search/projects?search=${q}`
        : `https://issuu.com/search?q=${q}`;
    if (window.archplanAPI?.openExternal) {
      window.archplanAPI.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Folder Controls */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <ImageIcon className="w-5 h-5 text-blue-600" />
              로컬 레퍼런스 라이브러리 · 무드보드
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              내 PC에 47개 분류 폴더(8단계 × 5매체)를 1클릭 생성하고, 수집한 스케치·일러스트·CAD·포토샵 자료를 바로 열람·연동합니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleInitFolders}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
            >
              <FolderPlus className="w-4 h-4" />
              47개 분류 폴더 자동 생성
            </button>
            <button
              onClick={() => window.archplanAPI?.openPath?.(folderPath)}
              disabled={!isElectron}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-50"
            >
              <FolderOpen className="w-3.5 h-3.5" /> 탐색기 열기
            </button>
            <button
              onClick={() => scan()}
              disabled={!isElectron || busy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> 새로고침
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-slate-600">로컬 저장 경로:</span>
          <input
            type="text"
            value={folderPath}
            onChange={(e) => onChangeFolderPath(e.target.value)}
            className="flex-1 min-w-[260px] px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-xs bg-slate-50"
          />
          <button
            onClick={handlePickFolder}
            disabled={!isElectron}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-slate-700 disabled:opacity-50"
          >
            폴더 변경
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 px-4 py-2.5 rounded-xl">
          {statusMsg}
        </div>
      )}

      {/* Bundled Concept Data Collection Boards (100% Offline Built-in) */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-blue-600" />
              내장 건축 디자인 컨셉 레퍼런스 보드 (오프라인 즉시 사용 · 수집 인덱스 {conceptCollectionJson.totalCollected}건)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Architectural Design Concept Data Collection 수집 보드를 클릭해 개념 스케치·디자인 보드로 바로 적용할 수 있습니다.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {conceptCollectionJson.bundledBoards.map((b) => (
            <div
              key={b.id}
              className="group rounded-xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col"
            >
              <div className="aspect-[4/3] bg-slate-200 overflow-hidden relative">
                <img
                  src={b.file}
                  alt={b.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                />
                <span className="absolute top-1.5 left-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900/75 text-white">
                  {b.stage}
                </span>
              </div>
              <div className="p-2 flex-1 flex flex-col justify-between gap-1.5">
                <div className="text-[11px] font-semibold text-slate-800 line-clamp-2 leading-snug">
                  {b.title}
                </div>
                <button
                  onClick={() => {
                    onSendImageToSketch(b.file);
                    setStatusMsg(`'${b.title}' 보드를 개념 스케치 레퍼런스로 적용했습니다.`);
                  }}
                  className="w-full py-1 px-2 rounded-md text-[10px] font-bold bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white transition flex items-center justify-center gap-1"
                >
                  <Send className="w-3 h-3" /> 컨셉 스케치 적용
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Curated Web Search Launcher */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-2.5">
        <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-amber-500" />
          선택한 단계·매체 키워드로 레퍼런스 바로 검색 (저장 후 아래 '자료 가져오기'로 분류)
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => openSearchSite('pinterest')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-rose-600 text-white hover:bg-rose-700"
          >
            Pinterest 검색 <ExternalLink className="w-3 h-3" />
          </button>
          <button
            onClick={() => openSearchSite('archdaily')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-sky-700 text-white hover:bg-sky-800"
          >
            ArchDaily 도면·사례 <ExternalLink className="w-3 h-3" />
          </button>
          <button
            onClick={() => openSearchSite('behance')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
          >
            Behance 포트폴리오 <ExternalLink className="w-3 h-3" />
          </button>
          <button
            onClick={() => openSearchSite('issuu')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-orange-600 text-white hover:bg-orange-700"
          >
            Issuu 건축보고서 <ExternalLink className="w-3 h-3" />
          </button>
          <div className="flex-1" />
          <button
            onClick={handleImport}
            disabled={!isElectron}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800 disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            현재 분류 폴더로 자료 가져오기
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {STAGES.map((st) => (
            <button
              key={st.id}
              onClick={() => setStageFilter(st.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                stageFilter === st.id
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
          <div className="flex flex-wrap gap-1.5">
            {MEDIA.map((m) => (
              <button
                key={m.id}
                onClick={() => setMediaFilter(m.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                  mediaFilter === m.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="파일명 검색..."
              className="w-full pl-8 pr-2.5 py-1 text-xs rounded-lg border border-slate-200"
            />
          </div>
        </div>
      </div>

      {/* Moodboard Gallery */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center space-y-2 text-xs text-slate-500">
          <ImageIcon className="w-10 h-10 mx-auto text-slate-300" />
          <div className="font-bold text-slate-700">
            {exists
              ? '현재 선택한 분류에 저장된 레퍼런스 파일이 없습니다.'
              : '아직 레퍼런스 폴더가 생성되지 않았습니다.'}
          </div>
          <div>
            상단의 <strong>[47개 분류 폴더 자동 생성]</strong> 버튼을 누른 뒤, Pinterest·ArchDaily 등에서 캡처/다운로드한 이미지·CAD·PSD 파일을{' '}
            <strong>[현재 분류 폴더로 자료 가져오기]</strong>로 추가하세요.
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {filtered.map((item) => {
            const url = thumbs[item.fullPath];
            return (
              <div
                key={item.fullPath}
                className="bg-[#fdfcfa] rounded-xl border border-black/[0.07] overflow-hidden shadow-xs hover:shadow-md transition flex flex-col"
              >
                {item.isImage ? (
                  <button
                    onClick={() => url && setLightbox({ item, url })}
                    className="h-40 bg-slate-100 flex items-center justify-center overflow-hidden"
                  >
                    {url ? (
                      <img src={url} alt={item.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[11px] text-slate-400">로딩 중...</span>
                    )}
                  </button>
                ) : (
                  <button
                    onClick={() => window.archplanAPI?.openPath?.(item.fullPath)}
                    className="h-40 bg-slate-50 flex flex-col items-center justify-center gap-1.5 text-slate-600 hover:bg-blue-50"
                  >
                    <FileCode2 className="w-9 h-9 text-blue-600" />
                    <span className="text-xs font-bold uppercase">{item.ext.replace('.', '')} 파일</span>
                    <span className="text-[10px] text-slate-400">클릭해 연결 프로그램으로 열기</span>
                  </button>
                )}
                <div className="p-2.5 text-xs space-y-1.5 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="font-bold text-slate-800 truncate" title={item.name}>
                      {item.name}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {item.stage.split('_')[0]} · {item.media.split('_')[0]} ({Math.max(1, Math.round(item.size / 1024))} KB)
                    </div>
                  </div>
                  <div className="flex items-center gap-1 pt-1">
                    <button
                      onClick={() => window.archplanAPI?.openPath?.(item.fullPath)}
                      className="flex-1 text-[11px] py-1 rounded bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700"
                    >
                      열기
                    </button>
                    {item.isImage && url && (
                      <button
                        onClick={() => {
                          onSendImageToSketch(url);
                          setStatusMsg(`'${item.name}' 이미지를 6번 탭 컨셉 스케치 보드로 보냈습니다.`);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1 text-[11px] py-1 rounded bg-indigo-50 hover:bg-indigo-100 font-semibold text-indigo-700"
                      >
                        <Send className="w-3 h-3" /> 스케치로
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-4xl w-full overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
              <div className="font-bold text-slate-900 truncate">{lightbox.item.relPath}</div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    onSendImageToSketch(lightbox.url);
                    setLightbox(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold"
                >
                  컨셉 스케치 보드로 보내기
                </button>
                <button
                  onClick={() => setLightbox(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 font-semibold"
                >
                  닫기
                </button>
              </div>
            </div>
            <div className="bg-slate-900 p-4 flex justify-center">
              <img src={lightbox.url} alt={lightbox.item.name} className="max-h-[72vh] object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
