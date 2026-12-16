import React, { useMemo, useRef, useState } from 'react';
import {
  Network,
  RotateCcw,
  Plus,
  Trash2,
  Move,
  Link2,
  BookOpen,
  Layers,
  Code2,
} from 'lucide-react';
import regulationsJson from '../data/regulations.json';
import {
  AppMode,
  ProgramModel,
  ProgramsData,
  TaxonomyData,
  ZoningEdgeItem,
  ZoningInfo,
  ZoningNodeItem,
} from '../types';
import { ensureVisualZoning, visualToMermaid } from '../utils/zoningParser';

interface Props {
  mode: AppMode;
  programsData: ProgramsData;
  taxonomyData: TaxonomyData;
  selectedModelCode: string;
  onSelectModel: (code: string) => void;
  zoning: ZoningInfo;
  onChangeZoning: (z: ZoningInfo) => void;
  onResetZoning: () => void;
}

const NODE_STYLE: Record<ZoningNodeItem['zone'], { bg: string; border: string; text: string; name: string }> = {
  ENT: { bg: '#ecfdf5', border: '#10b981', text: '#065f46', name: '주 진입' },
  SVC: { bg: '#f1f5f9', border: '#64748b', text: '#334155', name: '서비스 진입' },
  Z1: { bg: '#eff6ff', border: '#2563eb', text: '#1e3a8a', name: 'Z1 핵심' },
  Z2: { bg: '#fffbeb', border: '#f59e0b', text: '#78350f', name: 'Z2 공용·진입' },
  Z3: { bg: '#ecfdf5', border: '#16a34a', text: '#14532d', name: 'Z3 지원' },
  Z4: { bg: '#f5f3ff', border: '#7c3aed', text: '#4c1d95', name: 'Z4 관리' },
  Z5: { bg: '#f8fafc', border: '#475569', text: '#1e293b', name: 'Z5 서비스·설비' },
};

const FLOORS: { id: ZoningNodeItem['floor']; label: string; desc: string }[] = [
  { id: 'RF', label: '옥상 / PH', desc: '공조·태양광·옥상정원' },
  { id: '3F+', label: '상층부 (3F+)', desc: '정숙·관리·기준층 반복' },
  { id: '2F', label: '중층부 (2F)', desc: '핵심·지원 공간' },
  { id: '1F', label: '저층부 (1F)', desc: '주진입·로비·공공·대공간' },
  { id: 'B1', label: '지하층 (B1~)', desc: '주차·기계전기·하역·수장' },
];

const NODE_W = 140;
const NODE_H = 54;
const { zoningTheory } = regulationsJson;

export const ZoningModule: React.FC<Props> = ({
  mode,
  programsData,
  taxonomyData,
  selectedModelCode,
  onSelectModel,
  zoning,
  onChangeZoning,
  onResetZoning,
}) => {
  const model: ProgramModel =
    programsData.models.find((m) => m.code === selectedModelCode) || programsData.models[0];

  const [tab, setTab] = useState<'canvas' | 'vertical' | 'theory'>('canvas');
  const [tool, setTool] = useState<'drag' | 'main' | 'adjacent' | 'controlled'>('drag');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [showMermaidCode, setShowMermaidCode] = useState<boolean>(false);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null);

  const { nodes, edges } = useMemo(() => ensureVisualZoning(zoning), [zoning]);
  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;

  const commitGraph = (nextNodes: ZoningNodeItem[], nextEdges: ZoningEdgeItem[]) => {
    onChangeZoning({
      ...zoning,
      nodes: nextNodes,
      edges: nextEdges,
      mermaid: visualToMermaid(nextNodes, nextEdges),
    });
  };

  const handlePointerDownNode = (e: React.PointerEvent, node: ZoningNodeItem) => {
    e.stopPropagation();
    if (tool !== 'drag') {
      if (!connectFromId) {
        setConnectFromId(node.id);
      } else if (connectFromId !== node.id) {
        const exists = edges.some(
          (ed) => (ed.from === connectFromId && ed.to === node.id) || (ed.from === node.id && ed.to === connectFromId)
        );
        if (!exists) {
          commitGraph(nodes, [
            ...edges,
            { id: 'e_' + Date.now(), from: connectFromId, to: node.id, type: tool },
          ]);
        }
        setConnectFromId(null);
      } else {
        setConnectFromId(null);
      }
      return;
    }

    setSelectedNodeId(node.id);
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    draggingRef.current = {
      id: node.id,
      offsetX: e.clientX - rect.left - node.x,
      offsetY: e.clientY - rect.top - node.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMoveCanvas = (e: React.PointerEvent) => {
    const d = draggingRef.current;
    if (!d || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const nx = Math.max(8, Math.min(rect.width - NODE_W - 8, Math.round(e.clientX - rect.left - d.offsetX)));
    const ny = Math.max(8, Math.min(rect.height - NODE_H - 8, Math.round(e.clientY - rect.top - d.offsetY)));
    const nextNodes = nodes.map((n) => (n.id === d.id ? { ...n, x: nx, y: ny } : n));
    commitGraph(nextNodes, edges);
  };

  const handlePointerUpCanvas = () => {
    draggingRef.current = null;
  };

  const addBlock = () => {
    const id = 'N' + (nodes.length + 1) + '_' + String(Date.now()).slice(-3);
    const newNode: ZoningNodeItem = {
      id,
      label: '신규 공간',
      zone: 'Z3',
      floor: '2F',
      x: 80 + ((nodes.length * 35) % 420),
      y: 80 + ((nodes.length * 25) % 240),
    };
    commitGraph([...nodes, newNode], edges);
    setSelectedNodeId(id);
    setTool('drag');
  };

  const updateSelectedNode = (patch: Partial<ZoningNodeItem>) => {
    if (!selectedNode) return;
    commitGraph(
      nodes.map((n) => (n.id === selectedNode.id ? { ...n, ...patch } : n)),
      edges
    );
  };

  const deleteSelectedNode = () => {
    if (!selectedNode) return;
    commitGraph(
      nodes.filter((n) => n.id !== selectedNode.id),
      edges.filter((e) => e.from !== selectedNode.id && e.to !== selectedNode.id)
    );
    setSelectedNodeId(null);
  };

  const removeEdge = (edgeId: string) => {
    commitGraph(
      nodes,
      edges.filter((e) => e.id !== edgeId)
    );
  };

  const handleDropToFloor = (e: React.DragEvent, floor: ZoningNodeItem['floor']) => {
    e.preventDefault();
    const nodeId = e.dataTransfer.getData('text/plain');
    if (!nodeId) return;
    commitGraph(
      nodes.map((n) => (n.id === nodeId ? { ...n, floor } : n)),
      edges
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Network className="w-5 h-5 text-blue-600" />
            비주얼 조닝 계획 (드래그 앤 드롭 · 도서 이론 가이드)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {model.code} {model.title} — 코딩 없이 공간 블록을 마우스로 드래그해 수평·수직 조닝을 계획합니다
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedModelCode}
            onChange={(e) => onSelectModel(e.target.value)}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-800 max-w-xs"
          >
            {taxonomyData.majors.map((maj) => (
              <optgroup key={maj.code} label={`${maj.code}. ${maj.name}`}>
                {maj.mids.map((mid) => (
                  <option key={mid.code} value={mid.code}>
                    {mid.code} {mid.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            onClick={() => {
              setSelectedNodeId(null);
              setConnectFromId(null);
              onResetZoning();
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            표준 복원
          </button>
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium">
            <button
              onClick={() => setTab('canvas')}
              className={`px-2.5 py-1 rounded-md transition ${tab === 'canvas' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
            >
              수평 드래그 보드
            </button>
            <button
              onClick={() => setTab('vertical')}
              className={`px-2.5 py-1 rounded-md transition ${tab === 'vertical' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
            >
              수직 층별 드래그
            </button>
            <button
              onClick={() => setTab('theory')}
              className={`px-2.5 py-1 rounded-md transition ${tab === 'theory' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
            >
              조닝 이론 · 도서 기준
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: Interactive Drag-and-Drop Horizontal Zoning Canvas */}
      {tab === 'canvas' && (
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                onClick={() => { setTool('drag'); setConnectFromId(null); }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold border ${
                  tool === 'drag' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Move className="w-3.5 h-3.5" /> 블록 드래그 · 선택
              </button>
              <button
                onClick={() => { setTool('main'); setConnectFromId(null); }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold border ${
                  tool === 'main' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" /> 주동선 연결 (굵은선)
              </button>
              <button
                onClick={() => { setTool('adjacent'); setConnectFromId(null); }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold border ${
                  tool === 'adjacent' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" /> 인접 연결 (실선)
              </button>
              <button
                onClick={() => { setTool('controlled'); setConnectFromId(null); }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold border ${
                  tool === 'controlled' ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" /> 통제·분리 (점선)
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={addBlock}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" /> 공간 블록 추가
              </button>
              <button
                onClick={() => setShowMermaidCode((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                title="자동 생성된 다이어그램 코드 보기"
              >
                <Code2 className="w-3.5 h-3.5" />
                {showMermaidCode ? '코드 숨김' : '코드 보기'}
              </button>
            </div>
          </div>

          {tool !== 'drag' && (
            <div className="text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 px-3.5 py-2 rounded-lg">
              {connectFromId
                ? `출발 블록 선택됨 — 연결할 도착 블록을 클릭하세요. (취소하려면 같은 블록을 다시 클릭)`
                : `연결 모드: 첫 번째 블록을 클릭한 뒤 두 번째 블록을 클릭하면 선이 연결됩니다. 기존 선을 클릭하면 삭제됩니다.`}
            </div>
          )}

          {/* Canvas + Inspector */}
          <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
            <div
              ref={canvasRef}
              onPointerMove={handlePointerMoveCanvas}
              onPointerUp={handlePointerUpCanvas}
              onClick={() => setSelectedNodeId(null)}
              className="xl:col-span-3 relative h-[480px] rounded-xl border border-slate-300 bg-white overflow-hidden select-none shadow-xs"
              style={{
                backgroundImage:
                  'radial-gradient(circle, #cbd5e1 1px, transparent 1px)',
                backgroundSize: '20px 20px',
              }}
            >
              {/* SVG Edges */}
              <svg className="absolute inset-0 w-full h-full pointer-events-none">
                <defs>
                  <marker id="arrowMain" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#1e293b" />
                  </marker>
                </defs>
                {edges.map((ed) => {
                  const a = nodes.find((n) => n.id === ed.from);
                  const b = nodes.find((n) => n.id === ed.to);
                  if (!a || !b) return null;
                  const x1 = a.x + NODE_W / 2;
                  const y1 = a.y + NODE_H / 2;
                  const x2 = b.x + NODE_W / 2;
                  const y2 = b.y + NODE_H / 2;
                  const stroke =
                    ed.type === 'main' ? '#1e293b' : ed.type === 'controlled' ? '#d97706' : '#16a34a';
                  return (
                    <g
                      key={ed.id}
                      className="pointer-events-auto cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeEdge(ed.id);
                      }}
                    >
                      <title>클릭하여 연결선 삭제</title>
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={stroke}
                        strokeWidth={ed.type === 'main' ? 3 : 2}
                        strokeDasharray={ed.type === 'controlled' ? '6 4' : undefined}
                        markerEnd={ed.type === 'main' ? 'url(#arrowMain)' : undefined}
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Draggable Space Blocks */}
              {nodes.map((node) => {
                const st = NODE_STYLE[node.zone];
                const isSel = selectedNodeId === node.id;
                const isFrom = connectFromId === node.id;
                return (
                  <div
                    key={node.id}
                    onPointerDown={(e) => handlePointerDownNode(e, node)}
                    style={{
                      left: node.x,
                      top: node.y,
                      width: NODE_W,
                      height: NODE_H,
                      backgroundColor: st.bg,
                      borderColor: isFrom ? '#dc2626' : st.border,
                      color: st.text,
                    }}
                    className={`absolute rounded-xl border-2 px-2.5 py-1.5 flex flex-col justify-center shadow-xs transition-shadow ${
                      tool === 'drag' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
                    } ${isSel ? 'ring-2 ring-blue-500 shadow-md z-10' : ''} ${
                      isFrom ? 'ring-2 ring-rose-500 shadow-md z-10' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-bold opacity-80">
                      <span>{st.name}</span>
                      <span className="px-1 rounded bg-white/80">{node.floor}</span>
                    </div>
                    <div className="text-xs font-bold truncate mt-0.5" title={node.label}>
                      {node.label}
                    </div>
                  </div>
                );
              })}

              <div className="absolute bottom-2.5 left-3 text-[11px] text-slate-500 bg-white/90 px-2.5 py-1 rounded-md border border-slate-200 pointer-events-none">
                블록 드래그: 자유 이동 · 연결선 클릭: 삭제 · 블록 클릭: 우측 속성 편집
              </div>
            </div>

            {/* Selected Node Inspector */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3 h-fit">
              <div className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
                선택 블록 속성
              </div>
              {selectedNode ? (
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">공간명</label>
                    <input
                      type="text"
                      value={selectedNode.label}
                      onChange={(e) => updateSelectedNode({ label: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">존 구분</label>
                    <select
                      value={selectedNode.zone}
                      onChange={(e) =>
                        updateSelectedNode({ zone: e.target.value as ZoningNodeItem['zone'] })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    >
                      {(Object.keys(NODE_STYLE) as ZoningNodeItem['zone'][]).map((zk) => (
                        <option key={zk} value={zk}>
                          {NODE_STYLE[zk].name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">배치 층 (수직 조닝)</label>
                    <select
                      value={selectedNode.floor}
                      onChange={(e) =>
                        updateSelectedNode({ floor: e.target.value as ZoningNodeItem['floor'] })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    >
                      {FLOORS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    onClick={deleteSelectedNode}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> 이 블록 삭제
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500 leading-relaxed">
                  캔버스에서 공간 블록을 클릭하면 이름, 존 색상(Z1~Z5·진입), 배치 층을 수정하거나 삭제할 수 있습니다.
                </p>
              )}
            </div>
          </div>

          {/* 4-Axis Zoning Notes */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              { key: 'horizontal', label: '수평 조닝 (평면 영역 배분)', color: 'border-l-blue-600' },
              { key: 'vertical', label: '수직 조닝 (층별 적층 계획)', color: 'border-l-emerald-600' },
              { key: 'circulation', label: '동선 분리 (이용자 · 직원 · 서비스)', color: 'border-l-amber-500' },
              { key: 'adjacency', label: '인접 관계 (⇔ 필수 · ↔ 근접 · ✕ 분리)', color: 'border-l-violet-600' },
            ].map(({ key, label, color }) => {
              const k = key as keyof Omit<ZoningInfo, 'mermaid' | 'nodes' | 'edges'>;
              return (
                <div key={key} className={`bg-white p-4 rounded-xl border border-slate-200 border-l-4 ${color} shadow-xs`}>
                  <div className="text-xs font-bold text-slate-700 mb-1.5">{label}</div>
                  {mode === 'practice' ? (
                    <textarea
                      rows={2}
                      value={zoning[k]}
                      onChange={(e) => onChangeZoning({ ...zoning, [k]: e.target.value })}
                      className="w-full text-xs leading-relaxed p-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-400"
                    />
                  ) : (
                    <p className="text-xs text-slate-700 leading-relaxed">{zoning[k]}</p>
                  )}
                </div>
              );
            })}
          </div>

          {showMermaidCode && (
            <div className="bg-slate-900 text-slate-100 p-4 rounded-xl text-xs font-mono whitespace-pre-wrap">
              {zoning.mermaid}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Vertical Floor Stack Drag Board */}
      {tab === 'vertical' && (
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-600" />
              수직 조닝 층별 드래그 보드 (블록을 원하는 층으로 끌어다 놓으세요)
            </div>
          </div>
          <div className="space-y-2.5">
            {FLOORS.map((fl) => {
              const floorNodes = nodes.filter((n) => n.floor === fl.id);
              return (
                <div
                  key={fl.id}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleDropToFloor(e, fl.id)}
                  className="flex flex-col sm:flex-row items-stretch rounded-xl border-2 border-dashed border-slate-200 hover:border-blue-400 bg-slate-50/70 transition overflow-hidden"
                >
                  <div className="sm:w-44 p-3 bg-slate-100 border-b sm:border-b-0 sm:border-r border-slate-200 shrink-0">
                    <div className="font-bold text-xs text-slate-900">{fl.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{fl.desc}</div>
                  </div>
                  <div className="flex-1 p-3 flex flex-wrap gap-2 items-center min-h-[68px]">
                    {floorNodes.length === 0 ? (
                      <span className="text-xs text-slate-400">여기로 공간 블록을 드래그하세요</span>
                    ) : (
                      floorNodes.map((n) => {
                        const st = NODE_STYLE[n.zone];
                        return (
                          <div
                            key={n.id}
                            draggable
                            onDragStart={(e) => e.dataTransfer.setData('text/plain', n.id)}
                            style={{ backgroundColor: st.bg, borderColor: st.border, color: st.text }}
                            className="px-3 py-2 rounded-lg border-2 cursor-grab active:cursor-grabbing text-xs font-bold shadow-2xs"
                          >
                            <span className="opacity-75 mr-1.5 text-[10px]">[{st.name}]</span>
                            {n.label}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: Book & Research Report Zoning Theory Guide */}
      {tab === 'theory' && (
        <div className="space-y-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-600" />
              건축계획 조닝 4대 원리 (Ching · White · Neufert · 공공건축 기획 매뉴얼)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {zoningTheory.fourPrinciples.map((p, i) => (
                <div key={i} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-bold text-xs text-blue-900">{p.title}</div>
                  <p className="text-xs text-slate-700 mt-1 leading-relaxed">{p.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900">유형별 조닝 7대 공간 패턴</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 text-left border-y border-slate-200">
                    <th className="py-2 px-3 w-36">패턴명</th>
                    <th className="py-2 px-3 w-44">대표 적용 유형</th>
                    <th className="py-2 px-3">핵심 공간 구성 원리</th>
                    <th className="py-2 px-3">계획 시 주의사항</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {zoningTheory.sevenPatterns.map((pt, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">{pt.name}</td>
                      <td className="py-2 px-3 text-blue-700 font-medium">{pt.types}</td>
                      <td className="py-2 px-3 text-slate-700">{pt.core}</td>
                      <td className="py-2 px-3 text-amber-800">{pt.caution}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900">수직 조닝(층별 적층) 표준 원칙</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 text-left border-y border-slate-200">
                    <th className="py-2 px-3 w-36">층위</th>
                    <th className="py-2 px-3 w-64">배치 존 · 주요 기능</th>
                    <th className="py-2 px-3">건축계획 근거</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {zoningTheory.verticalRules.map((vr, i) => (
                    <tr key={i}>
                      <td className="py-2 px-3 font-bold text-slate-900">{vr.floor}</td>
                      <td className="py-2 px-3 text-emerald-800 font-semibold">{vr.zones}</td>
                      <td className="py-2 px-3 text-slate-700">{vr.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs text-slate-600">
            <div className="font-bold text-slate-800 mb-1.5">참고 도서 및 연구보고서</div>
            <ul className="list-disc pl-5 space-y-1">
              {zoningTheory.references.map((ref, i) => (
                <li key={i}>{ref}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
