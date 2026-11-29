import React, { useMemo, useState } from 'react';
import { DocumentMeta, TimelineDomain, TimelinesDataset } from '../types';

interface TimelineViewProps {
  timelinesData: TimelinesDataset | null;
  documents: DocumentMeta[];
  activeSlug: string;
  onSelectSlug: (slug: string) => void;
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
  onNavigateTracker: (policyId: string) => void;
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  timelinesData,
  documents,
  activeSlug,
  onSelectSlug,
  onOpenDocument,
  onNavigateTracker,
}) => {
  const [compareMode, setCompareMode] = useState<
    'early_vs_recent' | 'h1_vs_h2_2026' | '30d_vs_prev'
  >('early_vs_recent');
  const [directivesOnly, setDirectivesOnly] = useState(false);
  const [jumpMonth, setJumpMonth] = useState('');
  const [limit, setLimit] = useState(30);

  const activeDomain: TimelineDomain | null = useMemo(() => {
    if (!timelinesData || timelinesData.domains.length === 0) return null;
    return (
      timelinesData.domains.find(
        (d) =>
          d.slug === activeSlug ||
          d.name === activeSlug ||
          d.majors.includes(activeSlug)
      ) || timelinesData.domains[0]
    );
  }, [timelinesData, activeSlug]);

  const comparisonData = useMemo(() => {
    if (!activeDomain) return null;
    if (compareMode === 'early_vs_recent') {
      return activeDomain.comparisons.early_vs_recent;
    }
    if (compareMode === 'h1_vs_h2_2026') {
      return activeDomain.comparisons.h1_vs_h2_2026;
    }
    if (activeDomain.comparisons['30d_vs_prev']) return activeDomain.comparisons['30d_vs_prev'];
    const domainDocs = documents.filter((d) =>
      d.policy_major.some((m) => activeDomain.majors.includes(m))
    );
    const docsA = domainDocs.filter(
      (d) => d.speech_date >= '2026-09-30' && d.speech_date <= '2026-10-29'
    );
    const docsB = domainDocs.filter(
      (d) => d.speech_date >= '2026-10-30' && d.speech_date <= '2026-11-29'
    );
    const getTopKws = (arr: DocumentMeta[]) => {
      const cnt: Record<string, number> = {};
      arr.forEach((d) =>
        d.keywords.forEach((k) => (cnt[k] = (cnt[k] || 0) + 1))
      );
      return Object.entries(cnt)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k]) => k);
    };
    return {
      label_a: '직전 30일',
      label_b: '최근 30일',
      count_a: docsA.length,
      count_b: docsB.length,
      directives_a: docsA.filter((d) => d.is_directive).length,
      directives_b: docsB.filter((d) => d.is_directive).length,
      top_keywords_a: getTopKws(docsA),
      top_keywords_b: getTopKws(docsB),
      sample_quote_a: docsA[0]?.preview_quote || '해당 기간 발언 없음',
      sample_quote_b: docsB[0]?.preview_quote || '해당 기간 발언 없음',
      sample_quotable_a: false,
      sample_quotable_b: false,
    };
  }, [activeDomain, compareMode, documents]);

  if (!timelinesData || !activeDomain) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12 text-sm text-[#737373]">
        데이터를 불러오는 중입니다...
      </div>
    );
  }

  const filteredEvents = [...activeDomain.events]
    .filter((ev) => {
      if (directivesOnly && !ev.is_directive) return false;
      if (jumpMonth && !ev.speech_date.startsWith(jumpMonth)) return false;
      return true;
    })
    .sort((a, b) => b.speech_date.localeCompare(a.speech_date));

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-10 text-[#171717]">
      {/* Header & 10 Policy Domain Pills */}
      <header className="space-y-4 border-b border-[#E5E5E5] pb-5">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight">
            발언 타임라인 — {activeDomain.name}
          </h1>
          <span className="text-xs text-[#737373]">
            관련 발언 {activeDomain.total_speeches}건 · 정책 지시{' '}
            {activeDomain.directive_speeches}건
          </span>
        </div>

        <div className="space-y-3">
          {[...new Set(timelinesData.domains.map(d => d.group || '정책 분야'))].map(group => (
            <div key={group} className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#737373] w-full sm:w-28">{group}</span>
              {timelinesData.domains.filter(d => (d.group || '정책 분야') === group).map(dom => (
                <button key={dom.slug} type="button" aria-pressed={dom.slug === activeDomain.slug}
                  onClick={() => { onSelectSlug(dom.slug); setJumpMonth(''); setLimit(30); }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors ${dom.slug === activeDomain.slug ? 'bg-[#171717] text-white' : 'bg-[#F4F4F4] text-[#737373] hover:text-[#171717]'}`}>
                  {dom.name}
                </button>
              ))}
            </div>
          ))}
        </div>
      </header>

      {/* Monthly Frequency Sparkline & Period Comparison */}
      <section className="space-y-6">
        <div>
          <div className="flex items-center justify-between text-xs text-[#737373] mb-2">
            <span>월별 발언 추이 (막대 클릭 시 해당 월 필터)</span>
            {jumpMonth && (
              <button
                type="button"
                onClick={() => setJumpMonth('')}
                className="underline text-[#171717]"
              >
                {jumpMonth} 필터 해제
              </button>
            )}
          </div>
          <div className="grid grid-cols-9 sm:grid-cols-18 gap-1.5 items-end h-20 pt-3 px-3 border border-[#E5E5E5] rounded-xl bg-[#FFFFFF]">
            {activeDomain.monthly_frequency.map((mf) => {
              const maxM = Math.max(
                ...activeDomain.monthly_frequency.map((x) => x.count),
                1
              );
              const hPct = mf.count === 0 ? 0 : Math.max(Math.round((mf.count / maxM) * 100), 8);
              const isSelectedMonth = jumpMonth === mf.month;
              return (
                <button
                  key={mf.month}
                  type="button"
                  onClick={() =>
                    setJumpMonth(isSelectedMonth ? '' : mf.month)
                  }
                  className="flex flex-col items-center justify-end h-full group"
                  title={`${mf.month}: ${mf.count}건`}
                >
                  <div
                    className={`w-full rounded-t-sm transition-colors ${
                      isSelectedMonth
                        ? 'bg-[#171717]'
                        : 'bg-[#D4D4D4] group-hover:bg-[#737373]'
                    }`}
                    style={{ height: `${hPct}%` }}
                  />
                  <span className="text-[9px] text-[#737373] mt-1">
                    {mf.month.slice(5)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Period Comparison */}
        {comparisonData && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">시기별 발언 비교</h2>
              <div className="flex gap-1.5 text-xs">
                {[
                  { id: 'early_vs_recent', label: '취임 초기 vs 최근' },
                  { id: 'h1_vs_h2_2026', label: '상반기 vs 하반기' },
                  { id: '30d_vs_prev', label: '직전 30일 vs 최근 30일' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setCompareMode(t.id as typeof compareMode)}
                    className={`px-2.5 py-1 rounded-full ${
                      compareMode === t.id
                        ? 'bg-[#171717] text-[#FFFFFF]'
                        : 'bg-[#F4F4F4] text-[#737373]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-[#F9F9F9] border border-[#E5E5E5] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <strong className="text-[#171717]">
                    {comparisonData.label_a}
                  </strong>
                  <span className="text-[#737373]">
                    발언 {comparisonData.count_a}건 · 지시{' '}
                    {comparisonData.directives_a}건
                  </span>
                </div>
                <div className="text-xs text-[#737373]">
                  핵심어: {comparisonData.top_keywords_a.join(', ') || '-'}
                </div>
                <p className="text-xs text-[#171717] leading-relaxed line-clamp-3">
                  {comparisonData.sample_quote_a ? (comparisonData.sample_quotable_a === false ? comparisonData.sample_quote_a : '“' + comparisonData.sample_quote_a + '”') : '해당 기간 발언 없음'}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#F9F9F9] border border-[#171717] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <strong className="text-[#171717]">
                    {comparisonData.label_b}
                  </strong>
                  <span className="text-[#737373]">
                    발언 {comparisonData.count_b}건 · 지시{' '}
                    {comparisonData.directives_b}건
                  </span>
                </div>
                <div className="text-xs text-[#737373]">
                  핵심어: {comparisonData.top_keywords_b.join(', ') || '-'}
                </div>
                <p className="text-xs text-[#171717] leading-relaxed line-clamp-3">
                  {comparisonData.sample_quote_b ? (comparisonData.sample_quotable_b === false ? comparisonData.sample_quote_b : '“' + comparisonData.sample_quote_b + '”') : '해당 기간 발언 없음'}
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Connected Policy Implementation Trackers */}
      {activeDomain.related_policies.length > 0 && (
        <section className="space-y-2">
          <div className="text-xs font-medium text-[#737373]">
            연결된 정책 이행 과제
          </div>
          <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5]">
            {activeDomain.related_policies.map((rp) => (
              <div
                key={rp.policy_id}
                onClick={() => onNavigateTracker(rp.policy_id)}
                className="py-2.5 flex items-center justify-between gap-3 text-sm cursor-pointer hover:bg-[#F9F9F9] px-1"
              >
                <span className="font-medium text-[#171717] truncate">
                  {rp.title}
                </span>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#F4F4F4] text-[#171717] shrink-0">
                  {rp.current_stage} →
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Chronological Speech Stream */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-[#E5E5E5] pb-2">
          <h2 className="text-base font-semibold">
            시간순 주요 발언 ({filteredEvents.length}건)
          </h2>
          <label className="inline-flex items-center gap-1.5 text-xs text-[#737373] cursor-pointer">
            <input
              type="checkbox"
              checked={directivesOnly}
              onChange={(e) => setDirectivesOnly(e.target.checked)}
              className="accent-[#171717]"
            />
            <span>지시 포함 발언만</span>
          </label>
        </div>

        <div className="relative pl-5 border-l border-[#E5E5E5] space-y-7">
          {filteredEvents.slice(0, limit).map((ev) => (
            <article key={ev.doc_id} className="relative space-y-1.5">
              <span
                className={`absolute -left-[25px] top-1.5 w-2.5 h-2.5 rounded-full border border-[#171717] ${
                  ev.is_directive ? 'bg-[#171717]' : 'bg-[#FFFFFF]'
                }`}
              />
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#737373]">
                <span className="font-semibold text-[#171717]">
                  {ev.speech_date}
                </span>
                <span>·</span>
                <span>{ev.speech_type}</span>
                {ev.is_directive && (
                  <span className="px-2 py-0.5 rounded-full bg-[#F4F4F4] text-[#171717] font-medium">
                    지시
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => onOpenDocument(ev.doc_id)}
                className="text-base font-semibold text-[#171717] hover:underline text-left block"
              >
                {ev.title}
              </button>
              <p className="text-sm text-[#737373] leading-relaxed">
                {ev.quotable === false ? ev.quote : '“' + ev.quote + '”'}
              </p>
              <div className="flex items-center gap-3 text-xs text-[#737373] pt-0.5">
                <button
                  type="button"
                  onClick={() => onOpenDocument(ev.doc_id)}
                  className="underline hover:text-[#171717]"
                >
                  전문 확인
                </button>
                <a
                  href={ev.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:text-[#171717]"
                >
                  원문 출처({ev.source_org.split(' ')[0]}) ↗
                </a>
              </div>
            </article>
          ))}
        </div>
        {filteredEvents.length > limit && <button type="button" onClick={() => setLimit(n => n + 30)} className="w-full py-3 border border-[#E5E5E5] rounded-xl text-sm hover:bg-[#F9F9F9]">발언 더 보기 ({filteredEvents.length - limit}건)</button>}
      </section>
    </div>
  );
};
