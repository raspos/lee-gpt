import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { CitationRef } from '../../engine/types';

interface Props {
  citations: CitationRef[];
  open: boolean;
  onToggle: () => void;
  onOpenDocument: (docId: string) => void;
}

export const SourceDrawer: React.FC<Props> = ({ citations, open, onToggle, onOpenDocument }) => {
  if (citations.length === 0) return null;
  const extra = citations.reduce((a, c) => a + c.alsoIn.length, 0);
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="inline-flex items-center gap-1 text-[13px] text-[#737373] hover:text-[#171717] py-1"
      >
        <span>출처 {citations.length}건{extra > 0 ? ` · 같은 발언을 전한 자료 ${extra}건` : ''}</span>
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>
      {open && (
        <ol className="mt-2 space-y-3 text-[13px] leading-relaxed lee-fade-in">
          {citations.map((c) => (
            <li key={c.n} className="flex gap-2.5">
              <span className="shrink-0 w-6 text-[#737373] font-semibold">[{c.n}]</span>
              <div className="min-w-0">
                <div className="text-[#171717]">
                  {c.date.replace(/-/g, '.')} · {c.kindLabel}
                  {c.venue && c.venue !== '공식 SNS' && c.venue !== '연합뉴스 보도' ? ` · ${c.venue}` : ''}
                </div>
                <div className="text-[12px] text-[#737373]">{c.attributionLabel}</div>
                <div className="mt-0.5 flex flex-wrap gap-3 text-[12px]">
                  <button type="button" onClick={() => onOpenDocument(c.docId)} className="underline underline-offset-2 hover:opacity-70">
                    전문 보기
                  </button>
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-[#737373] underline underline-offset-2 hover:text-[#171717]">
                    원문 출처 ↗
                  </a>
                </div>
                {c.alsoIn.length > 0 && (
                  <div className="mt-1 text-[12px] text-[#737373]">
                    같은 발언:{' '}
                    {c.alsoIn.map((a, i) => (
                      <a key={a.url + i} href={a.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#171717] mr-2">
                        {a.date.replace(/-/g, '.')} {a.kindLabel}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};
