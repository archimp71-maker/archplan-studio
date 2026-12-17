import React, { useRef, useState } from 'react';
import {
  FileText,
  Map as MapIcon,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Download,
  Wand2,
  MousePointerClick,
  Trash2,
  ArrowRight,
  Cpu,
} from 'lucide-react';
import { CadastralData, LocalLLMConfig, Point2D, RegistryAnalysis, SiteParams } from '../types';
import {
  extractTextFromPdfFile,
  parseRegistryText,
  renderPdfFirstPageToDataUrl,
} from '../utils/registryParser';
import {
  applySetbackToParcel,
  autoTraceParcelFromImage,
  computePolygonArea,
  createRectParcel,
  exportParcelToDXF,
  exportParcelToGeoJSON,
  exportParcelToSVG,
  scalePolygonToArea,
} from '../utils/cadastralVector';
import { runLocalLlm } from '../utils/localLlm';
import { saveTextDownload } from '../utils/fileSave';

interface Props {
  projectName: string;
  site: SiteParams;
  registry?: RegistryAnalysis;
  cadastral?: CadastralData;
  llmConfig: LocalLLMConfig;
  onChangeRegistry: (reg: RegistryAnalysis) => void;
  onApplyRegistryToSite: (address: string, areaSqm: number | null) => void;
  onChangeCadastral: (cad: CadastralData) => void;
  onGoToMassing: () => void;
}

const SAMPLE_REGISTRY = `등기사항전부증명서 (말소사항 포함)
[토지] 서울특별시 마포구 연남동 240-15
【 표 제 부 】 (토지의 표시)
1 | 2018년 5월 14일 | 서울특별시 마포구 연남동 240-15 | 대 | 648.5㎡ | 2018년 5월 14일 분할
【 갑 구 】 (소유권에 관한 사항)
1 | 소유권이전 | 2021년 3월 10일 | 소유자 김건축 (지분 2분의 1), 이설계 (지분 2분의 1)
【 을 구 】 (소유권 이외의 권리에 관한 사항)
1 | 근저당권설정 | 채권최고액 금 1,200,000,000원 | 근저당권자 주식회사 국민은행`;

function downloadText(filename: string, content: string, mime = 'text/plain;charset=utf-8'): string | null {
  return saveTextDownload(filename, content, mime);
}

export const SiteRegistryModule: React.FC<Props> = ({
  projectName,
  site,
  registry,
  cadastral,
  llmConfig,
  onChangeRegistry,
  onApplyRegistryToSite,
  onChangeCadastral,
  onGoToMassing,
}) => {
  const [tab, setTab] = useState<'registry' | 'cadastral'>('registry');
  const [rawInput, setRawInput] = useState<string>(registry?.rawText || '');
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [llmLoading, setLlmLoading] = useState(false);
  const [msg, setMsg] = useState('');

  // Cadastral vectorizer state
  const [traceMode, setTraceMode] = useState<'auto' | 'manual'>('auto');
  const [manualNormPts, setManualNormPts] = useState<Point2D[]>([]);
  const [tolerance, setTolerance] = useState<number>(36);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const parcelMeters =
    cadastral?.parcelMeters && cadastral.parcelMeters.length >= 3
      ? cadastral.parcelMeters
      : createRectParcel(site.siteArea);
  const parcelArea = computePolygonArea(parcelMeters);
  const previewSetback = applySetbackToParcel(parcelMeters, 2.0, 1.0, 1.5);

  const handleRegistryFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoadingPdf(true);
    setMsg('');
    try {
      let text = '';
      if (file.name.toLowerCase().endsWith('.pdf')) {
        text = await extractTextFromPdfFile(file);
      } else {
        text = await file.text();
      }
      setRawInput(text);
      const parsed = parseRegistryText(text, file.name);
      onChangeRegistry(parsed);
      setMsg(`등기부등본(${file.name}) 분석 완료 — 소재지·지목·면적·권리관계를 추출했습니다.`);
    } catch (err) {
      setMsg(`파일 읽기 오류: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingPdf(false);
    }
  };

  const handleParseText = () => {
    if (!rawInput.trim()) return;
    const parsed = parseRegistryText(rawInput, registry?.fileName || '텍스트 입력');
    onChangeRegistry(parsed);
    setMsg('등기부등본 텍스트 분석을 완료했습니다.');
  };

  const handleLlmRegistryReview = async () => {
    if (!registry?.rawText) return;
    setLlmLoading(true);
    setMsg('');
    const res = await runLocalLlm(
      llmConfig,
      '당신은 한국 건축사 및 부동산 개발 법규 전문가입니다. 등기부등본 텍스트를 분석해 (1) 대지 기본정보, (2) 소유권(갑구) 건축허가 리스크, (3) 제한물권(을구) 건축·굴착·PF 리스크, (4) 설계 전 필수 추가 확인 서류(토지이음·건축물대장 등)를 간결한 한국어 불릿으로 정리하세요.',
      `다음 등기부등본 내용을 분석해 주세요:\n\n${registry.rawText.slice(0, 6000)}`
    );
    setLlmLoading(false);
    if (res.ok) {
      onChangeRegistry({ ...registry, llmReview: res.text });
      setMsg(`로컬 LLM(${llmConfig.model}) 심층 분석 완료`);
    } else {
      const riskLines =
        registry.risks.length > 0
          ? registry.risks.map((r) => `  - [${r.level.toUpperCase()}] ${r.section} · ${r.title}: ${r.detail}`).join('\n')
          : '  - 중대 제한물권·소유권 분쟁 항목 미검출 (최신 발급본 기준 재확인 권장)';
      const offlineReview = [
        `[내장 오프라인 법규·권리 리스크 자동 진단]`,
        `1. 대지 기본정보: ${registry.address || '소재지 미상'} / 지목 ${registry.landCategory || '미확인'} / 면적 ${registry.areaSqm ? `${registry.areaSqm.toLocaleString()}㎡` : '미확인'}`,
        `2. 갑구(소유권) 검토: ${registry.ownershipSummary || '소유권 단독/공유 여부 확인 필요'} — 공유지분 시 건축허가 전 전원 동의서 확보 필수`,
        `3. 을구(제한물권) 및 탐지 리스크:\n${riskLines}`,
        `4. 설계 착수 전 필수 확인 서류: 토지이음(토지이용계획확인원), 지적도등본, 건축물대장, 도로대장(접도 2m·4m 이상 확인)`,
      ].join('\n');
      onChangeRegistry({ ...registry, llmReview: offlineReview });
      setMsg('로컬 Ollama 미실행 → 내장 오프라인 법규·권리 리스크 진단을 자동 생성했습니다.');
    }
  };

  const handleCadastralUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoadingPdf(true);
    setMsg('');
    try {
      let dataUrl = '';
      if (file.name.toLowerCase().endsWith('.pdf')) {
        dataUrl = await renderPdfFirstPageToDataUrl(file);
      } else {
        dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      }
      setManualNormPts([]);
      onChangeCadastral({
        fileName: file.name,
        imageDataUrl: dataUrl,
        parcelMeters,
        areaSqm: parcelArea,
        northAngleDeg: cadastral?.northAngleDeg || 0,
      });
      setMsg(`지적도(${file.name})를 불러왔습니다. 대상 필지 안쪽을 클릭해 자동 경계를 추출하거나 꼭짓점을 찍으세요.`);
    } catch (err) {
      setMsg(`지적도 로드 오류: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingPdf(false);
    }
  };

  const applyNormalizedPolygon = (normPts: Point2D[]) => {
    if (normPts.length < 3) return;
    const targetArea = registry?.areaSqm || site.siteArea || 500;
    const img = imgRef.current;
    const aspect = img && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1.33;
    const rawPts = normPts.map((p) => ({ x: p.x * aspect * 100, y: p.y * 100 }));
    const scaled = scalePolygonToArea(rawPts, targetArea);
    onChangeCadastral({
      ...(cadastral || { parcelMeters: scaled, areaSqm: targetArea, northAngleDeg: 0 }),
      parcelMeters: scaled,
      areaSqm: computePolygonArea(scaled),
    });
  };

  const handleCadastralClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    if (traceMode === 'auto') {
      if (!imgRef.current) return;
      const traced = autoTraceParcelFromImage(imgRef.current, nx, ny, tolerance);
      if (traced.length >= 3) {
        setManualNormPts(traced);
        applyNormalizedPolygon(traced);
        setMsg(`필지 외곽선 자동 추출 완료 (꼭짓점 ${traced.length}개, 대지면적 ${Math.round(registry?.areaSqm || site.siteArea)}㎡ 기준 축척 자동 보정)`);
      } else {
        setMsg('자동 경계를 찾지 못했습니다. 허용 오차(Tolerance)를 조절하거나 수동 점찍기 모드를 사용하세요.');
      }
    } else {
      const next = [...manualNormPts, { x: nx, y: ny }];
      setManualNormPts(next);
      if (next.length >= 3) {
        applyNormalizedPolygon(next);
      }
    }
  };

  const safeName = (projectName || 'ArchPlan').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');

  return (
    <div className="space-y-5">
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <MapIcon className="w-5 h-5 text-blue-600" />
            대지 분석 · 등기부등본 · 지적도 벡터 추출
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            토지 등기부등본 자동 분석·대지 반영 · 지적도(이미지/PDF) → DXF·SVG·GeoJSON 벡터 추출 및 3D 매스 연동
          </p>
        </div>
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg text-xs font-medium">
          <button
            onClick={() => setTab('registry')}
            className={`px-3 py-1.5 rounded-md transition ${tab === 'registry' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            등기부등본 분석
          </button>
          <button
            onClick={() => setTab('cadastral')}
            className={`px-3 py-1.5 rounded-md transition ${tab === 'cadastral' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            지적도 벡터 추출 (DXF/SVG)
          </button>
        </div>
      </div>

      {msg && (
        <div className="text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 px-4 py-2.5 rounded-xl">
          {msg}
        </div>
      )}

      {/* TAB 1: 등기부등본 분석 */}
      {tab === 'registry' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600" />
                등기부등본 첨부 (PDF / TXT) 또는 내용 붙여넣기
              </div>
              <button
                onClick={() => {
                  setRawInput(SAMPLE_REGISTRY);
                  const parsed = parseRegistryText(SAMPLE_REGISTRY, '샘플_등기부등본.txt');
                  onChangeRegistry(parsed);
                  setMsg('샘플 등기부등본을 불러와 분석했습니다.');
                }}
                className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
              >
                샘플 불러오기
              </button>
            </div>

            <label className="flex items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/40 hover:bg-blue-50 cursor-pointer text-xs font-semibold text-blue-800">
              <Upload className="w-4 h-4" />
              {loadingPdf ? 'PDF 텍스트 추출 중...' : '등기사항전부증명서 PDF / 텍스트 파일 첨부 (100% 오프라인 처리)'}
              <input type="file" accept="*/*" onChange={handleRegistryFile} className="hidden" />
            </label>

            <textarea
              rows={9}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              placeholder="인터넷등기소 PDF를 첨부하거나 표제부·갑구·을구 텍스트를 여기에 붙여넣으세요..."
              className="w-full text-xs font-mono p-3 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-400"
            />
            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleParseText}
                disabled={!rawInput.trim()}
                className="px-4 py-2 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                등기부등본 자동 분석
              </button>
              <button
                onClick={handleLlmRegistryReview}
                disabled={llmLoading || !registry?.rawText}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800 disabled:opacity-50"
              >
                <Cpu className="w-3.5 h-3.5" />
                {llmLoading ? '로컬 LLM 분석 중...' : '로컬 LLM 심층 리스크 분석'}
              </button>
            </div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900">분석 결과 및 대지(Site) 반영</div>
              {registry && (
                <button
                  onClick={() => {
                    onApplyRegistryToSite(registry.address, registry.areaSqm);
                    setMsg(
                      `대지 정보에 반영 완료: ${registry.address || '위치 유지'} / 대지면적 ${
                        registry.areaSqm ? `${registry.areaSqm}㎡` : '유지'
                      }`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  사이트(대지)에 즉시 반영
                </button>
              )}
            </div>

            {registry ? (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 col-span-3">
                    <div className="text-[11px] text-slate-500">표제부 — 소재지번</div>
                    <div className="font-bold text-slate-900 mt-0.5">{registry.address || '미추출 (직접 입력)'}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">지목</div>
                    <div className="font-bold text-blue-800 text-sm">{registry.landCategory}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 col-span-2">
                    <div className="text-[11px] text-slate-500">공부상 대지면적</div>
                    <div className="font-bold font-mono text-slate-900 text-sm">
                      {registry.areaSqm != null ? `${registry.areaSqm.toLocaleString()} ㎡ (약 ${(registry.areaSqm / 3.3058).toFixed(1)}평)` : '미추출'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 col-span-3">
                    <div className="text-[11px] text-slate-500">갑구(소유권) / 을구(제한물권) 요약</div>
                    <div className="text-slate-800 mt-0.5">
                      <strong>갑구:</strong> {registry.ownershipSummary} · <strong>을구:</strong> {registry.encumbranceSummary}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700">건축기획 법적 리스크 체크</div>
                  {registry.risks.map((r, i) => (
                    <div
                      key={i}
                      className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                        r.level === 'high'
                          ? 'bg-rose-50 border-rose-200 text-rose-900'
                          : r.level === 'medium'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      }`}
                    >
                      {r.level === 'ok' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-bold">[{r.section}] {r.title}</div>
                        <div className="text-[11px] opacity-90 mt-0.5">{r.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>

                {registry.llmReview && (
                  <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 whitespace-pre-wrap leading-relaxed">
                    <div className="font-bold text-indigo-900 mb-1 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> 로컬 LLM 심층 분석 의견
                    </div>
                    {registry.llmReview}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-400 py-12 text-center">
                왼쪽에서 등기부등본 PDF를 첨부하거나 샘플을 불러오면 자동 분석 결과가 표시됩니다.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: 지적도 입력 → 벡터 추출 */}
      {tab === 'cadastral' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                지적도 이미지 / PDF 불러오기
                <input type="file" accept="image/*,.pdf" onChange={handleCadastralUpload} className="hidden" />
              </label>
              <button
                onClick={() => setTraceMode('auto')}
                className={`inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg border ${
                  traceMode === 'auto' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" /> 자동 필지 추출 (내부 클릭)
              </button>
              <button
                onClick={() => { setTraceMode('manual'); setManualNormPts([]); }}
                className={`inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg border ${
                  traceMode === 'manual' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                <MousePointerClick className="w-3.5 h-3.5" /> 수동 꼭짓점 찍기
              </button>
              {traceMode === 'auto' && (
                <div className="flex items-center gap-1.5 text-xs text-slate-600 ml-1">
                  <span>경계 민감도:</span>
                  <input
                    type="range"
                    min={10}
                    max={80}
                    value={tolerance}
                    onChange={(e) => setTolerance(Number(e.target.value))}
                    className="w-20 accent-indigo-600"
                  />
                  <span className="font-mono">{tolerance}</span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setManualNormPts([]);
                  const rect = createRectParcel(registry?.areaSqm || site.siteArea);
                  onChangeCadastral({
                    ...(cadastral || { parcelMeters: rect, areaSqm: computePolygonArea(rect), northAngleDeg: 0 }),
                    parcelMeters: rect,
                    areaSqm: computePolygonArea(rect),
                  });
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                <Trash2 className="w-3.5 h-3.5" /> 경계 초기화
              </button>
              <button
                onClick={onGoToMassing}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
              >
                3D 법규 매스로 보내기 <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Left: Cadastral Image Trace Canvas */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-2">
              <div className="text-xs font-bold text-slate-800">
                1. 지적도 원본 ({traceMode === 'auto' ? '필지 안쪽을 1회 클릭' : '꼭짓점을 순서대로 클릭'})
              </div>
              {cadastral?.imageDataUrl ? (
                <div
                  onClick={handleCadastralClick}
                  className="relative w-full border border-slate-300 rounded-lg overflow-hidden cursor-crosshair bg-slate-100"
                >
                  <img
                    ref={imgRef}
                    src={cadastral.imageDataUrl}
                    alt="지적도"
                    className="w-full h-auto block select-none pointer-events-none"
                  />
                  {manualNormPts.length > 0 && (
                    <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <polygon
                        points={manualNormPts.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                        fill="rgba(37, 99, 235, 0.25)"
                        stroke="#1d4ed8"
                        strokeWidth="0.8"
                      />
                      {manualNormPts.map((p, i) => (
                        <circle key={i} cx={p.x * 100} cy={p.y * 100} r="1.2" fill="#dc2626" />
                      ))}
                    </svg>
                  )}
                </div>
              ) : (
                <div className="h-72 rounded-lg border-2 border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center text-xs text-slate-400 p-6 text-center">
                  <MapIcon className="w-8 h-8 mb-2 text-slate-300" />
                  토지이음·지적편집도 캡처 이미지(PNG/JPG)나 PDF를 불러오면<br />
                  대지 경계를 자동 추출해 DXF/SVG 벡터 파일로 저장할 수 있습니다.
                </div>
              )}
            </div>

            {/* Right: Extracted Vector Preview & Export */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-800">
                  2. 추출된 벡터 필지 ({parcelMeters.length}점 · 보정 면적 {Math.round(parcelArea).toLocaleString()}㎡)
                </div>
              </div>
              <div
                className="w-full h-72 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden"
                dangerouslySetInnerHTML={{
                  __html: exportParcelToSVG(parcelMeters, previewSetback, projectName),
                }}
              />
              <div className="text-[11px] text-slate-500">
                파란 실선: 대지경계선(`PARCEL_BOUNDARY`) · 초록 점선: 이격 건축가능선(`SETBACK_ENVELOPE`) · 단위: 미터(m)
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => downloadText(`${safeName}_지적도벡터.dxf`, exportParcelToDXF(parcelMeters, previewSetback))}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" /> DXF 저장 (CAD)
                </button>
                <button
                  onClick={() => downloadText(`${safeName}_지적도벡터.svg`, exportParcelToSVG(parcelMeters, previewSetback, projectName), 'image/svg+xml')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" /> SVG 저장
                </button>
                <button
                  onClick={() => downloadText(`${safeName}_지적도벡터.geojson`, exportParcelToGeoJSON(parcelMeters, projectName), 'application/geo+json')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" /> GeoJSON
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
