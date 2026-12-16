import React, { useEffect, useMemo, useState } from 'react';
import { TaxonomyConfig } from '../searchEngine';
import { DocumentMeta, StatsVerificationDataset } from '../types';
import { hasPolicyTerm } from '../engine/policyTerms';
import { sameOutletCount, sourceLabel } from '../engine/sourceLabels';

/**
 * 발언 아카이브: 기사 목록이 아니라 '발언 사건' 단위의 대통령 발언 기록.
 * 같은 발언을 전한 여러 자료는 하나의 사건 아래에 묶고, 대표 출처는 공식 원문을 우선한다.
 */
interface ArchiveViewProps {
  documents: DocumentMeta[];
  taxonomy: TaxonomyConfig | null;
  statsData: StatsVerificationDataset | null;
  initialFilterMode?: string;
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
}

interface ArchiveEvent {
  id: string;
  date: string;
  title: string;
  type: '국무회의' | '수석보좌관회의' | '업무보고' | '기자회견' | '연설·간담회' | '공식 SNS' | '언론 보도';
  official: boolean;
  cats: string[];
  rep: { docId: string; kind: string; url: string; title: string };
  sources: { docId: string; kind: string; url: string; date: string; title: string }[];
  segments: { text: string; q: boolean; a: string; kind: string; cats: string[]; dir: boolean }[];
  segmentCount: number;
}

const FILTERS = [
  { id: 'official', label: '공식 자료 확인' },
  { id: 'all', label: '전체' },
  { id: 'direct', label: '대통령 직접 발언' },
  { id: 'sns', label: '공식 SNS' },
  { id: '국무회의', label: '국무회의' },
  { id: '수석보좌관회의', label: '수석·보좌관 회의' },
  { id: '업무보고', label: '업무보고' },
  { id: '기자회견', label: '기자회견' },
  { id: '연설·간담회', label: '연설·간담회' },
  { id: 'news', label: '언론 보도' },
] as const;

const KIND_LABEL: Record<string, string> = { speech: '공식 발언록', sns: '대통령 직접 작성물 · 공식 SNS', briefing: '공식 브리핑', news: '언론 보도 인용 · 연합뉴스' };

function quoteWrap(text: string) {
  return /^[“"].*[”"]$/.test(text) ? text : `“${text}”`;
}

function fmt(d: string) {
  const [y, m, dd] = d.split('-');
  return `${y}년 ${Number(m)}월 ${Number(dd)}일`;
}

export const ArchiveView: React.FC<ArchiveViewProps> = ({ documents, taxonomy, initialFilterMode, onOpenDocument }) => {
  const docs = useMemo(() => new Map(documents.map(d => [d.doc_id, d])), [documents]);
  const [events, setEvents] = useState<ArchiveEvent[] | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('official');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState('');
  const pageSize = 20;

  useEffect(() => {
    fetch('./data/events.json', { cache: 'no-cache' })
      .then((r) => r.json())
      .then((d) => setEvents(d.events || []))
      .catch(() => setEvents([]));
  }, []);

  useEffect(() => {
    if (initialFilterMode === 'directives') setFilter('official');
  }, [initialFilterMode]);

  const filtered = useMemo(() => {
    if (!events) return [];
    const terms = q.trim().split(/\s+/).filter(Boolean);
    return events.filter((e) => {
      switch (filter) {
        case 'official':
          if (!e.official) return false;
          break;
        case 'direct':
          if (!e.segments.some(s => s.a === 'direct')) return false;
          break;
        case 'sns':
          if (e.type !== '공식 SNS') return false;
          break;
        case 'news':
          if (!e.sources.some((s) => s.kind === 'news')) return false;
          break;
        case 'all':
          break;
        default:
          if (e.type !== filter) return false;
      }
      if (cat && !e.cats.includes(cat)) return false;
      if (terms.length) {
        const hay = `${e.title} ${e.sources.map(s => s.title).join(" ")} ${e.segments.map((s) => s.text).join(' ')}`;
        if (!terms.every((t) => hasPolicyTerm(hay, t))) return false;
      }
      return true;
    });
  }, [events, filter, cat, q]);

  useEffect(() => setPage(1), [filter, cat, q]);
  const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 text-[#171717]">
      <header className="pb-4 border-b border-[#E5E5E5]">
        <h1 className="text-2xl font-bold tracking-tight">발언 아카이브</h1>
        <p className="mt-1 text-[13px] text-[#737373]">
          취임 이후 자료를 회의·행사별로 묶었습니다. 공식 자료를 우선 표시합니다. 보도로만 확인된 기록의 날짜는 보도일일 수 있습니다.
        </p>
      </header>

      <div className="mt-4 -mx-1 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="자료 유형">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-[13px] border transition-colors ${
              filter === f.id ? 'bg-[#171717] text-white border-[#171717]' : 'border-[#E5E5E5] hover:bg-[#F4F4F4]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="mt-3 flex flex-col sm:flex-row gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="발언 내용·회의명으로 찾기"
          aria-label="발언 아카이브 검색"
          className="flex-1 rounded-xl border border-[#E5E5E5] px-3.5 py-2 text-[14px] focus:outline-none focus:border-[#A3A3A3]"
        />
        <select
          value={cat}
          onChange={(e) => setCat(e.target.value)}
          aria-label="정책 분야"
          className="rounded-xl border border-[#E5E5E5] px-3 py-2 text-[14px] bg-white"
        >
          <option value="">모든 분야</option>
          {(taxonomy?.categories || []).map((c) => (
            <option key={c.major} value={c.major}>
              {c.major}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-3 text-[12.5px] text-[#737373]">{events ? `${filtered.length.toLocaleString()}개 발언 사건` : '불러오는 중…'}</div>

      <ul className="mt-2 divide-y divide-[#EFEFEF]">
        {slice.map((e) => {
          const news = e.sources.filter((s) => s.kind === 'news');
          const selected = filter === 'news' ? news[0] : undefined;
          const rep = selected || e.rep;
          const primary = docs.get(rep.docId);
          const outletCount = primary ? sameOutletCount(primary) : 0;
          const officialSources = e.sources.filter((s) => s.kind !== 'news');
          const leads = selected ? e.segments.filter(s => s.kind === 'news') : e.segments;
          const lead = leads.find((s) => s.q) || leads[0];
          const open = openId === e.id;
          return (
            <li key={e.id} className="py-4">
              <div className="flex flex-wrap items-baseline gap-x-2 text-[12.5px] text-[#737373]">
                <span>{fmt(selected?.date || e.date)}</span>
                <span>·</span>
                <span>{selected ? '언론 보도' : e.type === '수석보좌관회의' ? '수석·보좌관 회의' : e.type}</span>
                {primary?.chair && <span>주재 · {primary.chair}</span>}
                {e.cats.slice(0, 3).map((c) => (
                  <span key={c} className="px-1.5 rounded bg-[#F4F4F4] text-[#525252]">
                    {c}
                  </span>
                ))}
              </div>
              <h2 className="mt-1 text-[16px] font-semibold leading-snug">{selected?.title || e.title}</h2>
              {lead && (
                <p className="mt-1.5 text-[14.5px] leading-relaxed text-[#262626]">
                  {lead.q ? quoteWrap(lead.text) : lead.text}
                  <span className="ml-1 text-[12px] text-[#525252]">({sourceLabel(lead.kind || rep.kind, lead.a)})</span>
                </p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                <button type="button" onClick={() => onOpenDocument(rep.docId)} className="font-medium underline underline-offset-2 hover:opacity-70">
                  {KIND_LABEL[rep.kind] || '원문'} 보기
                </button>
                <a href={rep.url} target="_blank" rel="noopener noreferrer" className="text-[#737373] underline underline-offset-2 hover:text-[#171717]">
                  출처 ↗
                </a>
                {officialSources.length > 1 && <span className="text-[#737373]">공식 자료 {officialSources.length}건</span>}
                {news.length > 0 && (e.official ? <span className="text-[#737373]">관련 보도 문서 {news.length}건</span> : <span className="text-[#525252]">언론 보도로만 확인 · 공식 발언록 미확보</span>)}
                {outletCount > 1 && <span className="text-[#525252]">연합뉴스 동일 매체 보도 {outletCount}건</span>}
                {(e.segmentCount > 1 || e.sources.length > 1) && (
                  <button type="button" onClick={() => setOpenId(open ? '' : e.id)} className="text-[#737373] underline underline-offset-2 hover:text-[#171717]" aria-expanded={open}>
                    {open ? '접기' : `발언 ${e.segmentCount}건 · 자료 ${e.sources.length}건 펼치기`}
                  </button>
                )}
              </div>
              {open && (
                <div className="mt-3 pl-3 border-l-2 border-[#E5E5E5] space-y-2 text-[13.5px] leading-relaxed">
                  {e.segments.map((s, i) => (
                    <p key={i} className="text-[#404040]">
                      {s.q ? quoteWrap(s.text) : s.text}
                      <span className="ml-1 text-xs text-neutral-600">({sourceLabel(s.kind || rep.kind, s.a)}{s.dir && ' · 대통령 지시'})</span>
                    </p>
                  ))}
                  {e.segmentCount > e.segments.length && <p className="text-[12px] text-[#9A9A9A]">외 {e.segmentCount - e.segments.length}건은 원문에서 확인할 수 있습니다.</p>}
                  <div className="pt-1 text-[12px] text-[#737373] space-y-0.5">
                    {e.sources.map((s) => (
                      <div key={s.docId}>
                        <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#171717]">
                          {s.date.replace(/-/g, '.')} {KIND_LABEL[s.kind]}
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {pages > 1 && (
        <nav className="mt-6 flex items-center justify-center gap-3 text-[13px]" aria-label="페이지">
          <button type="button" disabled={page === 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 rounded-lg border border-[#E5E5E5] disabled:opacity-40">
            이전
          </button>
          <span className="text-[#737373]">
            {page} / {pages}
          </span>
          <button type="button" disabled={page === pages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 rounded-lg border border-[#E5E5E5] disabled:opacity-40">
            다음
          </button>
        </nav>
      )}
    </div>
  );
};
