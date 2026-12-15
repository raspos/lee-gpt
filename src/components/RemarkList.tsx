import React, { useState } from 'react';
import type { TimelineEvent } from '../types';
import { sourceKind, sourceLabel } from '../engine/sourceLabels';

export type Remark = Pick<TimelineEvent, 'segment_id' | 'paragraph_id' | 'official' |
  'doc_id' | 'speech_date' | 'title' | 'quote' | 'quotable' | 'source_org' | 'is_directive' | 'url'>;

export function SourceFilter({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="inline-flex gap-2 items-center py-2 text-sm cursor-pointer">
      <input type="checkbox" className="w-4 h-4 accent-[#171717]" checked={checked} onChange={e => onChange(e.target.checked)} />
      공식 자료만
    </label>
  );
}

export function sourceScope(officialOnly: boolean) {
  return officialOnly ? '공식 자료만' : '공식 자료 및 언론 보도';
}

export function quoteText(row: Pick<Remark, 'quotable' | 'quote'>) {
  return row.quotable && !/^[“"].*[”"]$/s.test(row.quote) ? '“' + row.quote + '”' : row.quote;
}

/** Always pass the complete population behind the selected count. Only rendering is paged. */
export function RemarkList({ rows, onOpenDocument }: {
  rows: Remark[];
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
}) {
  const [limit, setLimit] = useState(30);
  if (!rows.length) return <p className="py-5 text-sm text-neutral-600">이 조건에 해당하는 발언이 없습니다.</p>;
  return (
    <div>
      <p className="mb-3 text-xs text-neutral-600">전체 {rows.length.toLocaleString('ko-KR')}건 중 {Math.min(limit, rows.length)}건 표시 · 최신순</p>
      <div className="ml-1 pl-5 border-l border-neutral-200 space-y-7">
        {rows.slice(0, limit).map(ev => (
          <article key={ev.segment_id} data-segment-id={ev.segment_id} className="relative space-y-1.5">
            <span className={'absolute -left-[25px] top-1.5 w-2.5 h-2.5 rounded-full border border-neutral-900 ' +
              (ev.is_directive ? 'bg-neutral-900' : 'bg-white')} />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-600">
              <time className="font-semibold text-neutral-900">{ev.speech_date}</time>
              <span>{sourceLabel(sourceKind(ev), ev.quotable ? 'reported_quote' : 'reported_indirect')}
                {!ev.official && (ev.quotable ? ' · 직접 인용' : ' · 간접 인용')}
              </span>
              {ev.is_directive && <span className="px-2 py-0.5 rounded-full bg-neutral-100">지시</span>}
            </div>
            <p className="text-[15px] leading-relaxed break-words">{quoteText(ev)}</p>
            <button type="button" onClick={() => onOpenDocument(ev.doc_id)}
              className="text-sm text-neutral-700 text-left hover:underline">{ev.title}</button>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600">
              <button type="button" className="underline py-1" onClick={() => onOpenDocument(ev.doc_id)}>
                {ev.official ? '자료 보기' : '보도 보기'} · 문단 {Number(ev.paragraph_id.split('-P').pop()) || ev.paragraph_id}
              </button>
              {ev.url && <a href={ev.url} className="underline py-1" target="_blank" rel="noopener noreferrer">{ev.source_org} ↗</a>}
            </div>
          </article>
        ))}
      </div>
      {rows.length > limit && (
        <button type="button" onClick={() => setLimit(n => n + 30)}
          className="mt-5 w-full py-3 border border-neutral-200 rounded-xl text-sm hover:bg-neutral-50">
          발언 더 보기 ({rows.length - limit}건 남음)
        </button>
      )}
    </div>
  );
}
