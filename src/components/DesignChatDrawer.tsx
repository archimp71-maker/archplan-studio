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
  '5층 테라스형 대안 B 생성',
  '편복도형으로 변경하고 복도폭 2.8m',
  '전면 이격 3m, 층고 4.2m로 조정',
  '설계공모 모의 심사 해줘',
  '조례·지침서에서 주차·일조 기준 검색',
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
    <aside className="no-print w-full lg:w-[370px] xl:w-[400px] shrink-0 bg-white border-l border-slate-200 flex flex-col h-[calc(100vh-56px)] sticky top-[56px] shadow-lg z-10">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
        <div className="min-w-0">
          <div className="text-xs font-extrabold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-400" />
            대화형 로컬 AI 디자인 디벨로퍼
          </div>
          <div className="text-[10px] text-slate-300 mt-0.5 flex items-center gap-1.5">
            <Cpu className="w-3 h-3 text-emerald-400" />
            {ollamaStatus === 'connected'
              ? `100% 로컬 Ollama 연결됨 (${ollamaModel})`
              : '100% 오프라인 내장 AGI 엔진 (외부 전송 없음)'}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {history.length > 0 && (
            <button
              onClick={onClearHistory}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              title="대화 기록 비우기"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            title="닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Quick Prompts */}
      <div className="px-3 py-2 border-b border-slate-100 bg-slate-50 flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            onClick={() => handleSend(q)}
            disabled={busy}
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-700 hover:border-blue-400 hover:text-blue-700 transition disabled:opacity-40"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/40">
        {history.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 text-xs text-slate-600 space-y-2 shadow-2xs">
            <div className="font-bold text-slate-900">대화형 설계 어시스턴트 (100% 로컬 B안)</div>
            <p className="leading-relaxed">
              자연어로 지시하면 <strong>3D 매스·이격·단선 CAD 평면·스페이스 프로그램·대안 A/B/C</strong>가 실시간 반영됩니다.
            </p>
            <div className="text-[11px] text-slate-500 space-y-1 pt-1 border-t border-slate-100">
              <div>• “지상 5층으로 올리고 상층 후퇴 3m 대안 B 생성”</div>
              <div>• “편복도형으로 변경하고 복도폭 2.8m”</div>
              <div>• “북카페 120㎡ 추가” / “연면적 2500으로 조정”</div>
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
              className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap shadow-2xs ${
                m.role === 'user'
                  ? 'bg-blue-600 text-white rounded-br-sm'
                  : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
              }`}
            >
              {m.actionsApplied && m.actionsApplied.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2">
                  {m.actionsApplied.map((act, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold"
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
                      <strong key={idx} className="font-bold text-slate-900">
                        {part.slice(2, -2)}
                      </strong>
                    );
                  }
                  if (part.startsWith('`') && part.endsWith('`')) {
                    return (
                      <code
                        key={idx}
                        className="px-1 py-0.5 rounded bg-slate-100 text-indigo-700 font-mono text-[11px]"
                      >
                        {part.slice(1, -1)}
                      </code>
                    );
                  }
                  return <React.Fragment key={idx}>{part}</React.Fragment>;
                })}
              </div>
              {m.citations && m.citations.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2 pt-2 border-t border-slate-100">
                  {m.citations.map((c, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-semibold"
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
          <div className="text-xs text-slate-500 bg-white border border-slate-200 rounded-xl px-3 py-2 inline-block">
            실시간 모델 반영 및 검토 중…
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="p-3 border-t border-slate-200 bg-white">
        <div className="flex items-center gap-2">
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
            className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-blue-500"
          />
          <button
            onClick={() => handleSend()}
            disabled={busy || !input.trim()}
            className="p-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 transition"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
