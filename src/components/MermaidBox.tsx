import React, { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';

mermaid.initialize({
  startOnLoad: false,
  theme: 'base',
  themeVariables: {
    primaryColor: '#eff6ff',
    primaryTextColor: '#1e293b',
    primaryBorderColor: '#3b82f6',
    lineColor: '#64748b',
    fontFamily: 'Pretendard, Noto Sans KR, sans-serif',
  },
  securityLevel: 'loose',
});

interface Props {
  code: string;
  className?: string;
}

export const MermaidBox: React.FC<Props> = ({ code, className = '' }) => {
  const rawId = useId();
  const safeId = 'mmd_' + rawId.replace(/[^a-zA-Z0-9]/g, '');
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string>('');

  useEffect(() => {
    let active = true;
    const trimmed = (code || '').trim();
    if (!trimmed) {
      setSvg('');
      setError('');
      return;
    }
    (async () => {
      try {
        const { svg: rendered } = await mermaid.render(safeId + '_' + Date.now(), trimmed);
        if (active) {
          setSvg(rendered);
          setError('');
        }
      } catch (err) {
        if (active) {
          setSvg('');
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [code, safeId]);

  if (error) {
    return (
      <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700 font-mono whitespace-pre-wrap">
        다이어그램 구문 오류: {error}
      </div>
    );
  }

  return (
    <div
      className={`overflow-x-auto bg-white rounded-lg border border-slate-200 p-4 flex justify-center ${className}`}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};
