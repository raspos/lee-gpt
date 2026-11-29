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
  const [compareMode, setCompareMode] = useState<'early_vs_recent' | 'h1_vs_h2_2026' | '30d_vs_prev' | 'policy_event' | 'custom'>('early_vs_recent');
  const [customPeriodAStart, setCustomPeriodAStart] = useState('2025-06-04');
  const [customPeriodAEnd, setCustomPeriodAEnd] = useState('2025-12-31');
  const [customPeriodBStart, setCustomPeriodBStart] = useState('2026-06-01');
  const [customPeriodBEnd, setCustomPeriodBEnd] = useState('2026-11-25');
  const [directivesOnly, setDirectivesOnly] = useState(false);
  const [jumpMonth, setJumpMonth] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const activeDomain: TimelineDomain | null = useMemo(() => {
    if (!timelinesData || timelinesData.domains.length === 0) return null;
    return (
      timelinesData.domains.find(
        (d) => d.slug === activeSlug || d.name === activeSlug
      ) || timelinesData.domains[0]
    );
  }, [timelinesData, activeSlug]);

  // Custom period comparison calculation
  const comparisonData = useMemo(() => {
    if (!activeDomain) return null;
    if (compareMode === 'early_vs_recent') {
      return activeDomain.comparisons.early_vs_recent;
    }
    if (compareMode === 'h1_vs_h2_2026') {
      return activeDomain.comparisons.h1_vs_h2_2026;
    }

    let aStart = customPeriodAStart;
    let aEnd = customPeriodAEnd;
    let bStart = customPeriodBStart;
    let bEnd = customPeriodBEnd;
    let labelA = `기간 A (${aStart} ~ ${aEnd})`;
    let labelB = `기간 B (${bStart} ~ ${bEnd})`;

    if (compareMode === '30d_vs_prev') {
      aStart = '2026-09-27';
      aEnd = '2026-10-26';
      bStart = '2026-10-27';
      bEnd = '2026-11-25';
      labelA = '직전 30일 (09.27~10.26)';
      labelB = '최근 30일 (10.27~11.25)';
    } else if (compareMode === 'policy_event') {
      const firstPolicyDate =
        activeDomain.related_policies[0]?.policy_announced_date || '2026-06-01';
      aStart = '2025-06-04';
      aEnd = firstPolicyDate;
      bStart = firstPolicyDate;
      bEnd = '2026-11-25';
      labelA = `주요 대책 발표 이전 (~${firstPolicyDate})`;
      labelB = `주요 대책 발표 이후 (${firstPolicyDate}~)`;
    }

    const domainDocs = documents.filter((d) =>
      d.policy_major.some((m) => activeDomain.majors.includes(m))
    );
    const docsA = domainDocs.filter((d) => d.speech_date >= aStart && d.speech_date <= aEnd);
    const docsB = domainDocs.filter((d) => d.speech_date >= bStart && d.speech_date <= bEnd);

    const getTopKws = (arr: DocumentMeta[]) => {
      const cnt: Record<string, number> = {};
      arr.forEach((d) => d.keywords.forEach((k) => (cnt[k] = (cnt[k] || 0) + 1)));
      return Object.entries(cnt)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([k]) => k);
    };

    return {
      label_a: labelA,
      label_b: labelB,
      count_a: docsA.length,
      count_b: docsB.length,
      directives_a: docsA.filter((d) => d.is_directive).length,
      directives_b: docsB.filter((d) => d.is_directive).length,
      top_keywords_a: getTopKws(docsA),
      top_keywords_b: getTopKws(docsB),
      sample_quote_a: docsA[0]?.preview_quote || '해당 기간 관련 발언 없음',
      sample_quote_b: docsB[0]?.preview_quote || '해당 기간 관련 발언 없음',
    };
  }, [
    activeDomain,
    compareMode,
    customPeriodAStart,
    customPeriodAEnd,
    customPeriodBStart,
    customPeriodBEnd,
    documents,
  ]);

  if (!timelinesData || !activeDomain) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 text-sm font-mono text-neutral-500">
        발언의 흐름 타임라인 데이터를 불러오는 중입니다...
      </div>
    );
  }

  const filteredEvents = activeDomain.events.filter((ev) => {
    if (directivesOnly && !ev.is_directive) return false;
    if (jumpMonth && !ev.speech_date.startsWith(jumpMonth)) return false;
    return true;
  });

  const handleShareTimeline = () => {
    const url = `${window.location.origin}${window.location.pathname}#timeline/${activeDomain.slug}`;
    navigator.clipboard?.writeText(url);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-12">
      {/* Header & 10 Dedicated Policy Domain Tabs (Section 7-3) */}
      <header className="border-b-2 border-neutral-950 pb-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-5">
          <div>
            <span className="text-xs font-mono uppercase tracking-widest text-neutral-500">
              TIMELINE · CHRONOLOGICAL POLICY DISCOURSE ARCHIVE
            </span>
            <h1 className="text-3xl sm:text-4xl font-bold text-neutral-950 mt-1">
              발언의 흐름 — {activeDomain.name} 정책 연대기
            </h1>
          </div>
          <button
            type="button"
            onClick={handleShareTimeline}
            className="px-3.5 py-2 border border-neutral-900 text-xs font-mono hover:bg-neutral-950 hover:text-white transition-colors self-start md:self-end"
          >
            {copiedUrl ? '전용 타임라인 URL 복사됨' : `[${activeDomain.name}] 전용 타임라인 URL 공유`}
          </button>
        </div>

        {/* 10 Dedicated Policy Domain Selector */}
        <div className="flex flex-wrap gap-1.5">
          {timelinesData.domains.map((dom) => {
            const isSelected = dom.slug === activeDomain.slug;
            return (
              <button
                key={dom.slug}
                type="button"
                onClick={() => {
                  onSelectSlug(dom.slug);
                  setJumpMonth('');
                }}
                className={`px-3.5 py-2 text-xs sm:text-sm font-semibold border transition-colors min-h-[38px] ${
                  isSelected
                    ? 'bg-neutral-950 text-white border-neutral-950'
                    : 'bg-white text-neutral-800 border-neutral-300 hover:border-neutral-950'
                }`}
              >
                {dom.name}{' '}
                <span className="font-mono text-xs opacity-75">({dom.total_speeches})</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Overview Box: First Confirmed Remark, Policy Instruments, Repeated Keywords (Section 7-1) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 border-b border-neutral-300 pb-10">
        <div className="lg:col-span-6 space-y-4">
          <div className="text-xs font-mono uppercase tracking-wider text-neutral-500">
            FIRST CONFIRMED STATEMENT SINCE INAUGURATION (2025.06.04~)
          </div>
          {activeDomain.first_speech ? (
            <div className="p-5 border-2 border-neutral-950 bg-neutral-50">
              <div className="flex items-center justify-between text-xs font-mono text-neutral-600 mb-2">
                <span className="font-bold text-neutral-950">
                  최초 확인 발언일: {activeDomain.first_speech.speech_date}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenDocument(activeDomain.first_speech!.doc_id)}
                  className="underline text-neutral-900 hover:text-black"
                >
                  원문 전문 열람 →
                </button>
              </div>
              <h3 className="text-base font-bold text-neutral-950 mb-2">
                {activeDomain.first_speech.title}
              </h3>
              <blockquote className="font-serif text-sm sm:text-base text-neutral-800 leading-relaxed">
                “{activeDomain.first_speech.quote}”
              </blockquote>
            </div>
          ) : null}

          {/* Monthly Frequency Sparkline Bar */}
          <div className="pt-2">
            <div className="flex items-center justify-between text-xs font-mono text-neutral-500 mb-2">
              <span>월별 관련 발언 빈도 추이 (클릭 시 해당 월로 이동)</span>
              {jumpMonth && (
                <button
                  type="button"
                  onClick={() => setJumpMonth('')}
                  className="underline text-neutral-900"
                >
                  월 필터 해제 ({jumpMonth})
                </button>
              )}
            </div>
            <div className="grid grid-cols-9 sm:grid-cols-18 gap-1 items-end h-20 pt-4 px-2 border border-neutral-200 bg-white">
              {activeDomain.monthly_frequency.map((mf) => {
                const maxM = Math.max(
                  ...activeDomain.monthly_frequency.map((x) => x.count),
                  1
                );
                const hPct = Math.max(Math.round((mf.count / maxM) * 100), 6);
                const isSelectedMonth = jumpMonth === mf.month;
                return (
                  <button
                    key={mf.month}
                    type="button"
                    onClick={() => setJumpMonth(isSelectedMonth ? '' : mf.month)}
                    className="flex flex-col items-center justify-end h-full group"
                    title={`${mf.month}: ${mf.count}건`}
                  >
                    <div
                      className={`w-full transition-colors ${
                        isSelectedMonth
                          ? 'bg-neutral-950'
                          : 'bg-neutral-400 group-hover:bg-neutral-800'
                      }`}
                      style={{ height: `${hPct}%` }}
                    />
                    <span className="text-[9px] font-mono text-neutral-500 mt-1">
                      {mf.month.slice(5)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Policy Instruments, Repeated Keywords & Follow-up Government Policies */}
        <div className="lg:col-span-6 space-y-6">
          <div>
            <h3 className="text-sm font-bold text-neutral-950 border-b border-neutral-900 pb-1.5 mb-3">
              등장한 주요 정책 수단 및 제도적 키워드
            </h3>
            <div className="flex flex-wrap gap-2">
              {activeDomain.key_instruments.map((inst) => (
                <span
                  key={inst}
                  className="px-3 py-1.5 bg-neutral-950 text-white text-xs font-medium"
                >
                  ■ {inst}
                </span>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-neutral-950 border-b border-neutral-900 pb-1.5 mb-3">
              반복 강조된 핵심 키워드 (빈도순)
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {activeDomain.repeated_keywords.map((rk) => (
                <span
                  key={rk.keyword}
                  className="px-2.5 py-1 border border-neutral-300 text-xs text-neutral-800"
                >
                  {rk.keyword}{' '}
                  <strong className="font-mono text-neutral-950">{rk.count}</strong>
                </span>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-neutral-950 border-b border-neutral-900 pb-1.5 mb-3">
              연결된 정부 후속 정책 발표 (TRACKER)
            </h3>
            <div className="space-y-2">
              {activeDomain.related_policies.map((rp) => (
                <div
                  key={rp.policy_id}
                  onClick={() => onNavigateTracker(rp.policy_id)}
                  className="p-2.5 border border-neutral-300 hover:border-neutral-950 cursor-pointer flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono text-neutral-500 mr-2">{rp.policy_id}</span>
                    <strong className="text-neutral-950">{rp.title}</strong>
                  </div>
                  <span className="px-2 py-0.5 bg-neutral-900 text-white font-mono shrink-0">
                    {rp.current_stage}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* PERIOD COMPARISON ENGINE (Section 7-2) */}
      <section className="border-b border-neutral-300 pb-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-4 gap-2">
          <div>
            <h2 className="text-xl font-bold text-neutral-950">
              기간별 발언 비중 및 핵심 표현 비교
            </h2>
            <p className="text-xs text-neutral-600 mt-0.5">
              정책 입장의 변화 여부를 자동으로 단정하지 않고, 두 기간의 실제 발언량·지시 빈도·핵심 표현의
              차이를 나란히 대조합니다.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'early_vs_recent', label: '취임 초기 vs 최근' },
              { id: 'h1_vs_h2_2026', label: '올해 상반기 vs 하반기' },
              { id: '30d_vs_prev', label: '직전 30일 vs 최근 30일' },
              { id: 'policy_event', label: '주요 정책 발표 전후' },
              { id: 'custom', label: '사용자 선택 두 기간' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCompareMode(tab.id as typeof compareMode)}
                className={`px-3 py-1.5 text-xs font-medium border ${
                  compareMode === tab.id
                    ? 'bg-neutral-950 text-white border-neutral-950'
                    : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-950'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {compareMode === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3 bg-neutral-50 border border-neutral-300 text-xs font-mono mb-4">
            <div className="flex flex-wrap items-center gap-2">
              <strong>기간 A:</strong>
              <input
                type="date"
                min="2025-06-04"
                max="2026-11-25"
                value={customPeriodAStart}
                onChange={(e) => setCustomPeriodAStart(e.target.value)}
                className="border border-neutral-400 px-2 py-1 bg-white"
              />
              <span>~</span>
              <input
                type="date"
                min="2025-06-04"
                max="2026-11-25"
                value={customPeriodAEnd}
                onChange={(e) => setCustomPeriodAEnd(e.target.value)}
                className="border border-neutral-400 px-2 py-1 bg-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <strong>기간 B:</strong>
              <input
                type="date"
                min="2025-06-04"
                max="2026-11-25"
                value={customPeriodBStart}
                onChange={(e) => setCustomPeriodBStart(e.target.value)}
                className="border border-neutral-400 px-2 py-1 bg-white"
              />
              <span>~</span>
              <input
                type="date"
                min="2025-06-04"
                max="2026-11-25"
                value={customPeriodBEnd}
                onChange={(e) => setCustomPeriodBEnd(e.target.value)}
                className="border border-neutral-400 px-2 py-1 bg-white"
              />
            </div>
          </div>
        )}

        {comparisonData && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 border border-neutral-300 bg-white">
              <div className="flex items-center justify-between border-b border-neutral-200 pb-2 mb-3">
                <span className="font-bold text-sm text-neutral-950">
                  [비교 구간 A] {comparisonData.label_a}
                </span>
                <span className="font-mono text-xs text-neutral-600">
                  발언 {comparisonData.count_a}건 · 지시 {comparisonData.directives_a}건
                </span>
              </div>
              <div className="mb-3">
                <span className="text-xs font-mono text-neutral-500 block mb-1">
                  주요 등장 표현:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {comparisonData.top_keywords_a.map((kw) => (
                    <span
                      key={kw}
                      className="px-2 py-0.5 bg-neutral-100 text-neutral-800 text-xs"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              </div>
              <p className="text-xs sm:text-sm font-serif text-neutral-800 bg-neutral-50 p-3 border-l-2 border-neutral-400">
                “{comparisonData.sample_quote_a}”
              </p>
            </div>

            <div className="p-5 border-2 border-neutral-950 bg-white">
              <div className="flex items-center justify-between border-b border-neutral-200 pb-2 mb-3">
                <span className="font-bold text-sm text-neutral-950">
                  [비교 구간 B] {comparisonData.label_b}
                </span>
                <span className="font-mono text-xs text-neutral-900 font-semibold">
                  발언 {comparisonData.count_b}건 · 지시 {comparisonData.directives_b}건
                </span>
              </div>
              <div className="mb-3">
                <span className="text-xs font-mono text-neutral-500 block mb-1">
                  주요 등장 표현:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {comparisonData.top_keywords_b.map((kw) => (
                    <span
                      key={kw}
                      className="px-2 py-0.5 bg-neutral-900 text-white text-xs"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              </div>
              <p className="text-xs sm:text-sm font-serif text-neutral-950 bg-neutral-50 p-3 border-l-2 border-neutral-950">
                “{comparisonData.sample_quote_b}”
              </p>
            </div>
          </div>
        )}
      </section>

      {/* CHRONOLOGICAL NEWSPAPER ARCHIVE TIMELINE (Section 13-5) */}
      <section>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b-2 border-neutral-950 pb-3 mb-6 gap-3">
          <div>
            <h2 className="text-xl font-bold text-neutral-950">
              {activeDomain.name} 분야 주요 발언 연대기 ({filteredEvents.length}건)
            </h2>
            <p className="text-xs text-neutral-500">
              선별 기준: 공식 행사 유형(국무회의·연설·기자회견), 구체적 지시·수치·기한 포함 여부
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={directivesOnly}
                onChange={(e) => setDirectivesOnly(e.target.checked)}
                className="accent-neutral-950"
              />
              <span>구체적 정책 지시 포함 발언만 보기</span>
            </label>
            <select
              value={jumpMonth}
              onChange={(e) => setJumpMonth(e.target.value)}
              aria-label="특정 월로 바로 이동"
              className="border border-neutral-400 px-2.5 py-1.5 font-mono text-xs bg-white"
            >
              <option value="">전체 기간 (월별 바로 이동)</option>
              {activeDomain.monthly_frequency
                .filter((m) => m.count > 0)
                .map((m) => (
                  <option key={m.month} value={m.month}>
                    {m.month} ({m.count}건)
                  </option>
                ))}
            </select>
          </div>
        </div>

        <div className="relative pl-6 sm:pl-8 border-l-2 border-neutral-900 space-y-8">
          {filteredEvents.map((ev) => (
            <article key={ev.doc_id} className="relative group">
              <span
                className={`absolute -left-[31px] sm:-left-[39px] top-1.5 w-3.5 h-3.5 border-2 border-neutral-950 ${
                  ev.is_directive ? 'bg-neutral-950' : 'bg-white'
                }`}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <span className="text-sm font-bold text-neutral-950">{ev.speech_date}</span>
                  <span className="px-2 py-0.5 bg-neutral-100 text-neutral-800 font-sans">
                    {ev.speech_type}
                  </span>
                  {ev.is_directive && (
                    <span className="px-2 py-0.5 bg-neutral-950 text-white font-sans font-semibold">
                      정책 지시 ({ev.directive_types.slice(0, 2).join('·')})
                    </span>
                  )}
                  <span className="text-neutral-500">{ev.source_org}</span>
                </div>
                <div className="flex items-center gap-3 text-xs font-mono">
                  <button
                    type="button"
                    onClick={() => onOpenDocument(ev.doc_id)}
                    className="underline text-neutral-900 hover:text-black font-sans font-semibold"
                  >
                    발언 전문 보기 →
                  </button>
                  <a
                    href={ev.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline text-neutral-500 hover:text-neutral-900"
                  >
                    공식 원문 ↗
                  </a>
                </div>
              </div>

              <h3
                onClick={() => onOpenDocument(ev.doc_id)}
                className="text-base sm:text-lg font-bold text-neutral-950 hover:underline cursor-pointer mb-2"
              >
                {ev.title}
              </h3>

              <blockquote className="font-serif text-sm sm:text-base text-neutral-800 bg-neutral-50 p-4 border-l-2 border-neutral-400 mb-2.5 leading-relaxed">
                “{ev.quote}”
              </blockquote>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {ev.keywords.map((kw) => (
                  <span key={kw} className="px-2 py-0.5 bg-neutral-100 text-neutral-700">
                    #{kw}
                  </span>
                ))}
                {ev.mentioned_orgs.map((org) => (
                  <span
                    key={org}
                    className="px-2 py-0.5 border border-neutral-300 text-neutral-800"
                  >
                    소관: {org}
                  </span>
                ))}
                {ev.mentioned_numbers.map((num) => (
                  <span
                    key={num}
                    className="px-2 py-0.5 border border-neutral-300 font-mono text-neutral-700"
                  >
                    수치: {num}
                  </span>
                ))}
                {ev.deadlines.map((dl) => (
                  <span
                    key={dl}
                    className="px-2 py-0.5 bg-neutral-900 text-white font-mono"
                  >
                    기한: {dl}
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
};
