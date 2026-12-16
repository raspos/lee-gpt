import React from 'react';
import type { AnswerBlock, CitationRef, InlineSegment } from '../../engine/types';
import { inlineParts } from '../../engine/shareAnswer';

export type ViewTarget = 'TIMELINE' | 'TRACKER' | 'SIGNAL' | 'ARCHIVE';

interface Props {
  blocks: AnswerBlock[];
  vis: { visible: boolean; end: number }[];
  streaming: boolean;
  citations: CitationRef[];
  activeCite: number | null;
  onCite: (n: number) => void;
  onOpenDocument: (docId: string) => void;
  onNavigate: (view: ViewTarget, param?: string) => void;
}

const Cursor = () => <span className="lee-cursor" aria-hidden="true" />;

function CiteButton({ n, active, onClick }: { n: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`출처 ${n} 보기`}
      aria-expanded={active}
      className={`select-text inline-flex items-center justify-center min-w-[20px] h-[18px] px-1 rounded-md text-[11px] font-semibold align-[2px] transition-colors ${
        active ? 'bg-[#171717] text-white' : 'bg-[#F4F4F4] text-[#737373] hover:bg-[#E5E5E5] hover:text-[#171717]'
      }`}
    >
      {`[${n}]`}
    </button>
  );
}

function CitationCard({ c, onOpenDocument }: { c: CitationRef; onOpenDocument: (docId: string) => void }) {
  return (
    <div className="mt-2 mb-1 rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] px-4 py-3 text-[13px] leading-relaxed text-[#171717] lee-fade-in">
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-[#737373]">
        <span className="font-semibold text-[#171717]">[{c.n}]</span>
        <span>{c.date.replace(/-/g, '.')}</span>
        <span>·</span>
        <span>{c.kindLabel}</span>
        <span>·</span>
        <span>{c.attributionLabel}</span>
      </div>
      <div className="mt-1 text-[12px] text-[#737373] break-words">자료 제목: {c.title}</div>
      <div className="mt-2 flex flex-wrap gap-3 text-[12px]">
        <button type="button" onClick={() => onOpenDocument(c.docId)} className="font-medium underline underline-offset-2 hover:opacity-70">
          전문 보기
        </button>
        <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-[#737373] underline underline-offset-2 hover:text-[#171717]">
          원문 출처 ↗
        </a>
        {c.alsoIn.length > 0 && <span className="text-[#737373]">같은 발언을 전한 자료 {c.alsoIn.length}건</span>}
      </div>
    </div>
  );
}

function MiniChart({ block }: { block: Extract<AnswerBlock, { type: 'chart' }> }) {
  const pts = block.points;
  const W = 640;
  const H = 150;
  const pad = { l: 8, r: 8, t: 16, b: 28 };
  const vals = pts.map((p) => p.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(pts.length - 1, 1);
  const y = (v: number) => pad.t + (1 - (v - min) / span) * (H - pad.t - pad.b);
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return (
    <figure className="my-4">
      <figcaption className="text-[13px] font-semibold text-[#171717] mb-1">{block.caption}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${block.caption}: 최근 ${last.label} ${last.display}`}>
        <path d={d} fill="none" stroke="#171717" strokeWidth="2" />
        {pts.map((p, i) => (
          <circle key={p.label} cx={x(i)} cy={y(p.value)} r={i === pts.length - 1 ? 4 : 2.5} fill={i === pts.length - 1 ? '#171717' : '#FFFFFF'} stroke="#171717" strokeWidth="1.5">
            <title>{`${p.label} ${p.display}`}</title>
          </circle>
        ))}
        <text x={x(0)} y={H - 8} fontSize="12" fill="#737373">{pts[0].label}</text>
        <text x={x(pts.length - 1)} y={H - 8} fontSize="12" fill="#737373" textAnchor="end">{last.label}</text>
      </svg>
      <div className="text-[12px] text-[#737373]">최근 값: {last.label} {last.display}{block.note ? ` · ${block.note}` : ''}</div>
    </figure>
  );
}

export const AnswerRenderer: React.FC<Props> = ({ blocks, vis, streaming, citations, activeCite, onCite, onOpenDocument, onNavigate }) => {
  let lastVisible = -1;
  vis.forEach((v, i) => {
    if (v.visible) lastVisible = i;
  });
  const citeCard = (n: number) => {
    if (activeCite !== n) return null;
    const c = citations.find((x) => x.n === n);
    return c ? <CitationCard c={c} onOpenDocument={onOpenDocument} /> : null;
  };
  const inline = (parts: InlineSegment[]) => parts.map((s, k) => s.t === 'text' ? s.text :
    <CiteButton key={k} n={s.n} active={activeCite === s.n} onClick={() => onCite(s.n)} />);
  const activeCard = (parts: InlineSegment[]) => activeCite !== null &&
    parts.some(s => s.t === 'cite' && s.n === activeCite) && citeCard(activeCite);

  return (
    <div className="lee-answer text-[16px] leading-[1.8] text-[#171717]">
      {blocks.map((b, i) => {
        const v = vis[i];
        if (!v || !v.visible) return null;
        const isTail = streaming && i === lastVisible;
        switch (b.type) {
          case 'paragraph': {
            const parts = inlineParts(b.segments, v.end);
            return (
              <div key={i} className="my-3">
                <p>{inline(parts)}{isTail && <Cursor />}</p>
                {activeCard(parts)}
              </div>
            );
          }
          case 'heading':
            return (
              <h3 key={i} className="mt-6 mb-1 text-[17px] font-semibold tracking-tight lee-fade-in">
                {b.text}
              </h3>
            );
          case 'quotation': {
            const shownText = v.end >= 0 ? b.text.slice(0, v.end) : b.text;
            const complete = v.end < 0 || v.end >= b.text.length;
            return (
              <div key={i} className="my-3 lee-fade-in">
                <blockquote className="border-l-[3px] border-[#171717] pl-4 py-0.5">
                  {shownText.split('\n').map((line, li, arr) => {
                    const lineDone = complete || li < arr.length - 1;
                    if (!line && !lineDone) return null;
                    const open = /^[“"]/.test(line) ? '' : '“';
                    const close = lineDone && !/[”"]$/.test(line) ? '”' : '';
                    return <p key={li} className="my-1">{open}{line}{close}{complete && li === arr.length - 1 && <> <CiteButton n={b.cite} active={activeCite === b.cite} onClick={() => onCite(b.cite)} /></>}{isTail && !complete && li === arr.length - 1 && <Cursor />}</p>;
                  })}
                  {complete && <div className="text-[12px] text-[#737373] leading-snug">{b.meta}</div>}
                </blockquote>
                {complete && citeCard(b.cite)}
              </div>
            );
          }
          case 'report': {
            const shownText = v.end >= 0 ? b.text.slice(0, v.end) : b.text;
            const complete = v.end < 0 || v.end >= b.text.length;
            return (
              <div key={i} className="my-3 lee-fade-in">
                <div className="border-l-[3px] border-[#D4D4D4] pl-4 py-0.5">
                  <p className="my-1 text-[#404040]">
                    {shownText}
                    {complete && <> <CiteButton n={b.cite} active={activeCite === b.cite} onClick={() => onCite(b.cite)} /></>}
                    {isTail && <Cursor />}
                  </p>
                  {complete && <div className="text-[12px] text-[#737373] leading-snug">{b.meta} · 브리핑·보도가 전한 요지</div>}
                </div>
                {complete && citeCard(b.cite)}
              </div>
            );
          }
          case 'bullet_list':
            return (
              <ul key={i} className="my-3 list-disc pl-5 space-y-1 lee-fade-in">
                {b.items.slice(0, v.end < 0 ? undefined : v.end).map((it, k) => {
                  const parts = inlineParts(it);
                  return <li key={k} className="lee-fade-in">{inline(parts)}{activeCard(parts)}</li>;
                })}
              </ul>
            );
          case 'table':
            return (
              <figure key={i} className="my-4 lee-fade-in">
                {b.caption && <figcaption className="text-[13px] font-semibold mb-2">{b.caption}</figcaption>}
                <div className="overflow-x-auto -mx-1 px-1">
                  <table className="w-full text-[13.5px] leading-snug border-collapse min-w-[420px]">
                    <thead>
                      <tr>
                        {b.columns.map((c) => (
                          <th key={c} className="text-left font-medium text-[#737373] border-b border-[#E5E5E5] py-2 pr-3 whitespace-nowrap">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {b.rows.slice(0, v.end < 0 ? undefined : v.end).map((r, ri) => (
                        <tr key={ri} className="align-top lee-fade-in">
                          {r.map((cell, ci) => (
                            <td key={ci} className={`border-b border-[#F0F0F0] py-2 pr-3 ${ci < b.columns.length - 1 ? 'whitespace-nowrap' : ''}`}>
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {b.note && (v.end < 0 || v.end >= b.rows.length) && <div className="mt-1.5 text-[12px] text-[#737373]">{b.note}</div>}
              </figure>
            );
          case 'chart':
            return <MiniChart key={i} block={b} />;
          case 'uncertainty_notice':
            return (
              <p key={i} className="my-3 text-[#525252]">
                {v.end >= 0 ? b.text.slice(0, v.end) : b.text}
                {isTail && <Cursor />}
              </p>
            );
          case 'link_row':
            return (
              <div key={i} className="my-3 flex flex-wrap gap-2 lee-fade-in">
                {b.links.map((l) => (
                  <button
                    key={l.label}
                    type="button"
                    onClick={() => onNavigate(l.view, l.param)}
                    className="text-[13px] px-3 py-1.5 rounded-full border border-[#E5E5E5] hover:bg-[#F4F4F4] transition-colors"
                  >
                    {l.label} →
                  </button>
                ))}
              </div>
            );
          default:
            return null;
        }
      })}
    </div>
  );
};
