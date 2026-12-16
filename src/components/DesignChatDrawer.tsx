import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Sparkles,
  X,
  Cpu,
  CheckCircle2,
  BookOpen,
  Trash2,
} from 'lucide-react';
import { ChatMessage, ProgramModel, ProjectState } from '../types';
import { runDesignTurn } from '../utils/designAgent';
import { DEFAULT_LLM_CONFIG, listLocalModels } from '../utils/localLlm';
import { DesignSubTab } from '../modules/InteractiveDesignBoard';

interface Props {
  open: boolean;
  onClose: () => void;
  project: ProjectState;
  currentModel: ProgramModel;
  onApplyPatch: (patch: Partial<ProjectState>, switchDesignTab?: DesignSubTab) => void;
  onAppendMessages: (msgs: ChatMessage[]) => void;
  onClearHistory: () => void;
}

const QUICK_PROMPTS = [
  '스케치 사례분석 · 설계 제언',
  '5층 테라스형 대안 B 생성',
  '스케치업에 대지·매스·조닝 보내줘',
  '편복도형으로 변경하고 복도폭 2.8m',
  '설계공모 모의 심사 해줘',
];

export const DesignChatDrawer: React.FC<Props> = ({
  open,
  onClose,
  project,
  currentModel,
  onApplyPatch,
  onAppendMessages,
  onClearHistory,
}) => {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [ollamaStatus, setOllamaStatus] = useState<'checking' | 'connected' | 'offline'>('checking');
  const [ollamaModel, setOllamaModel] = useState<string>('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const history = project.chatHistory || [];

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const cfg = project.llmConfig || DEFAULT_LLM_CONFIG;
    listLocalModels(cfg).then((res) => {
      if (!alive) return;
      if (res.ok) {
        setOllamaStatus('connected');
        setOllamaModel(res.models[0] || cfg.model);
      } else {
        setOllamaStatus('offline');
      }
    });
    return () => {
      alive = false;
    };
  }, [open, project.llmConfig]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [history.length, open]);

  if (!open) return null;

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || busy) return;
    if (!customText) setInput('');
    setBusy(true);

    const now = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    const userMsg: ChatMessage = {
      id: `u_${Date.now().toString(36)}`,
      role: 'user',
      text,
      timestamp: now,
    };

    try {
      const result = await runDesignTurn(text, project, currentModel, ollamaStatus === 'connected');
      if (Object.keys(result.patch).length > 0 || result.switchDesignTab) {
        onApplyPatch(result.patch, result.switchDesignTab);
      }
      const assistantMsg: ChatMessage = {
        id: `a_${Date.now().toString(36)}`,
        role: 'assistant',
        text: result.reply,
        actionsApplied: result.actionsApplied,
        citations: result.citations,
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
      };
      onAppendMessages([userMsg, assistantMsg]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="no-print w-full lg:w-[370px] xl:w-[400px] shrink-0 bg-[#fdfcfa] border-l border-black/[0.07] flex flex-col h-[calc(100vh-60px)] sticky top-[60px] z-10 animate-fade">
      {/* Header */}
      <div className="px-5 py-4 border-b border-black/[0.07] flex items-center justify-between">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold tracking-[-0.015em] text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-slate-400" strokeWidth={1.8} />
            디자인 대화
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <Cpu className="w-3 h-3 hidden" />
            {ollamaStatus === 'connected'
              ? `100% 로컬 Ollama 연결됨 (${ollamaModel})`
              : '100% 오프라인 내장 AGI 엔진 (외부 전송 없음)'}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {history.length > 0 && (
            <button
              onClick={onClearHistory}
              className="p-1.5 rounded-full text-slate-400 hover:text-slate-900 hover:bg-black/[0.05]"
              title="대화 기록 비우기"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-900 hover:bg-black/[0.05]"
            title="닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Quick Prompts */}
      <div className="px-4 py-3 border-b border-black/[0.06] flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            onClick={() => handleSend(q)}
            disabled={busy}
            className="text-[11.5px] font-medium px-3 py-1 rounded-full bg-white border border-black/[0.09] text-slate-600 hover:border-slate-400 hover:text-slate-900 transition disabled:opacity-40"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-[#f6f4f0]/60">
        {history.length === 0 && (
          <div className="bg-[#fdfcfa] rounded-2xl border border-black/[0.07] p-5 text-xs text-slate-600 space-y-2.5 shadow-xs">
            <div className="font-semibold text-[13px] text-slate-900">대화형 설계 어시스턴트 · Ollama 없어도 작동</div>
            <p className="leading-relaxed">
              별도 AI 설치나 구독 없이 <strong>스케치 사례분석·설계 제언·3D 매스·단선 평면·대안 A/B/C·3D(SketchUp/CAD/Revit) 전송</strong>이 바로 동작합니다.
            </p>
            <div className="text-[11px] text-slate-500 space-y-1 pt-1 border-t border-black/[0.06]">
              <div>• “스케치 사례분석 · 설계 제언”</div>
              <div>• “지상 5층으로 올리고 상층 후퇴 3m 대안 B 생성”</div>
              <div>• “스케치업에 대지·매스·조닝 보내줘”</div>
              <div>• “편복도형으로 변경하고 복도폭 2.8m”</div>
              <div>• “설계공모 모의 심사 해줘”</div>
            </div>
          </div>
        )}

        {history.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[92%] rounded-2xl px-4 py-3 text-[12.5px] leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-slate-900 text-[#f6f4f0] rounded-br-sm'
                  : 'bg-white border border-black/[0.07] text-slate-700 rounded-bl-sm shadow-xs'
              }`}
            >
              {m.actionsApplied && m.actionsApplied.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2">
                  {m.actionsApplied.map((act, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[10.5px] font-medium"
                    >
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" /> {act}
                    </span>
                  ))}
                </div>
              )}
              <div>
                {m.text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, idx) => {
                  if (part.startsWith('**') && part.endsWith('**')) {
                    return (
                      <strong key={idx} className="font-semibold text-slate-900">
                        {part.slice(2, -2)}
                      </strong>
                    );
                  }
                  if (part.startsWith('`') && part.endsWith('`')) {
                    return (
                      <code
                        key={idx}
                        className="px-1 py-0.5 rounded bg-black/[0.05] text-slate-800 font-mono text-[11px]"
                      >
                        {part.slice(1, -1)}
                      </code>
                    );
                  }
                  return <React.Fragment key={idx}>{part}</React.Fragment>;
                })}
              </div>
              {m.citations && m.citations.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2 pt-2 border-t border-black/[0.06]">
                  {m.citations.map((c, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 text-[10.5px] font-medium"
                    >
                      <BookOpen className="w-2.5 h-2.5" /> {c}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <span className="text-[10px] text-slate-400 mt-0.5 px-1">{m.timestamp}</span>
          </div>
        ))}
        {busy && (
          <div className="text-xs text-slate-500 bg-white border border-black/[0.07] rounded-full px-3.5 py-2 inline-block animate-pulse">
            실시간 모델 반영 및 검토 중…
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="p-4 border-t border-black/[0.07]">
        <div className="flex items-center gap-2 bg-white rounded-full border border-black/[0.1] pl-4 pr-1.5 py-1.5 shadow-xs focus-within:border-slate-400">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="예: 5층 중정 테라스 대안 B 생성, 모의 심사..."
            className="flex-1 bg-transparent text-[12.5px] focus:outline-none !shadow-none"
          />
          <button
            onClick={() => handleSend()}
            disabled={busy || !input.trim()}
            className="p-2 rounded-full bg-slate-900 text-[#f6f4f0] hover:bg-slate-800 disabled:opacity-40 transition"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
