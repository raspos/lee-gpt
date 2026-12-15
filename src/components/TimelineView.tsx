import React, { useMemo, useRef, useState } from 'react';
import type { DocumentMeta, TimelineDomain, TimelinesDataset } from '../types';
import { barPixels, HOUSING_TERMS, timelinePeriods, timelineSummary, type ComparisonMode, type Period } from '../engine/timelineMetrics';
import { quoteText, RemarkList, SourceFilter, sourceScope } from './RemarkList';

interface TimelineViewProps {
  timelinesData: TimelinesDataset | null;
  documents: DocumentMeta[];
  activeSlug: string;
  onSelectSlug: (slug: string) => void;
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
  onNavigateTracker: (policyId: string) => void;
}

const comparisons: [ComparisonMode, string][] = [
  ['early_vs_recent', '취임 초기 vs 최근'],
  ['h1_vs_h2_2026', '상반기 vs 하반기'],
  ['30d_vs_prev', '직전 30일 vs 최근 30일'],
];
const pill = 'rounded-full px-3 py-2 text-xs bg-neutral-100 aria-pressed:bg-neutral-900 aria-pressed:text-white hover:underline';
const countLink = 'py-1 text-sm font-medium underline underline-offset-4';

export function TimelineView(props: TimelineViewProps) {
  const { timelinesData: data, activeSlug } = props;
  const [official, setOfficial] = useState(false);
  const active = data?.domains.find(d => d.slug === activeSlug || d.name === activeSlug)
    || data?.domains.find(d => d.majors.includes(activeSlug)) || data?.domains[0];
  if (!data || !active) return <p className="p-8 text-sm">발언을 불러오고 있습니다…</p>;
  return <Timeline key={active.slug} {...props} data={data} domain={active} official={official} setOfficial={setOfficial} />;
}

function Timeline({ domain, data, official, setOfficial, onSelectSlug, onOpenDocument, onNavigateTracker }:
  TimelineViewProps & { domain: TimelineDomain; data: TimelinesDataset; official: boolean; setOfficial: (value: boolean) => void }) {
  const [compareMode, setCompareMode] = useState<ComparisonMode>('early_vs_recent');
  const [directivesOnly, setDirectivesOnly] = useState(false);
  const [period, setPeriod] = useState<Period | undefined>();
  const [showTopics, setShowTopics] = useState(false);
  const list = useRef<HTMLElement>(null);
  const all = useMemo(() => timelineSummary(domain.events.filter(ev => !official || ev.official)), [domain, official]);
  const scope = directivesOnly ? all.directives : all.rows;
  const selected = timelineSummary(scope, period);
  const periods = timelinePeriods(data.updated_at.slice(0, 10))[compareMode];
  const monthly = domain.monthly_frequency.map(({ month }) => ({
    month, count: scope.filter(ev => ev.speech_date.startsWith(month)).length,
  }));
  const max = Math.max(1, ...monthly.map(item => item.count));
  const drill = (range?: Period, only = directivesOnly) => {
    setPeriod(range);
    setDirectivesOnly(only);
    requestAnimationFrame(() => {
      list.current?.focus({ preventScroll: true });
      list.current?.scrollIntoView({ block: 'start' });
    });
  };
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6 text-neutral-900">
      <header className="space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">발언 타임라인 — {domain.name}</h1>
          <button type="button" onClick={() => setShowTopics(!showTopics)} aria-expanded={showTopics}
            aria-controls="timeline-topics" className="text-sm py-2 underline underline-offset-4">
            전체 주제 {data.domains.length}개 {showTopics ? '접기' : '보기'}
          </button>
        </div>
        <nav hidden={!showTopics} id="timeline-topics" aria-label="타임라인 주제" className="space-y-4 pb-4">
          {[...new Set(data.domains.map(d => d.group || '정책 분야'))].map(group => (
            <div key={group} className="flex flex-wrap gap-1.5">
              <strong className="w-full text-xs text-neutral-600">{group}</strong>
              {data.domains.filter(d => (d.group || '정책 분야') === group).map(d => (
                <button key={d.slug} type="button" aria-pressed={d.slug === domain.slug}
                  className={pill} onClick={() => { setShowTopics(false); onSelectSlug(d.slug); }}>{d.name}</button>
              ))}
            </div>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-x-4">
          <button type="button" className={countLink} onClick={() => drill(undefined, false)}>관련 발언 {all.rows.length}건</button>
          <button type="button" className={countLink} onClick={() => drill(undefined, true)}>정책 지시 {all.directives.length}건</button>
          <SourceFilter checked={official} onChange={setOfficial} />
        </div>
        <p className="text-xs text-neutral-600 leading-relaxed">
          취임 이후 ~ {data.updated_at.slice(0, 10)} · {sourceScope(official)} · 발언 수, 그래프, 비교와 목록에 적용
        </p>
        <details className="text-xs leading-relaxed text-neutral-600">
          <summary className="cursor-pointer py-1 underline underline-offset-2">집계 기준</summary>
          <p>주제어를 포함한 문장이 있는 개별 발언을 셉니다. 서로 다른 자료에서 날짜가 이틀 이내이고 문장 유사도가 60% 이상인 발언은 하나로 묶습니다. 같은 문서 안의 서로 다른 발언은 각각 한 건입니다.</p>
          <p>정책 신호는 정책 분야 분류를, 주제 분석은 별도 검색어를 사용합니다. 타임라인은 주제별 문장 검색을 사용하므로 건수가 다를 수 있습니다. 공식 자료만 선택하면 주제에 맞는 공식 근거가 있는 발언만 표시합니다.</p>
          {domain.slug === 'real-estate'
            ? <p>아래 단어 중 하나 이상이 등장하는 문장을 찾습니다. ‘전세계’는 전세로 세지 않습니다. 검색어는 {HOUSING_TERMS.join(', ')}입니다.</p>
            : <p>자주 일치한 주제어 · {all.keywords.join(', ') || '없음'}</p>}
        </details>
      </header>

      <section aria-label="월별 발언 추이">
        <div className="flex flex-wrap gap-2 items-baseline justify-between">
          <h2 className="text-sm font-semibold">월별 {directivesOnly ? '지시' : '발언'} 추이</h2>
          <span className="text-xs text-neutral-600">막대를 누르면 해당 월 목록으로 이동</span>
        </div>
        <div className="flex overflow-x-auto pb-2 mt-2" tabIndex={0} role="group" aria-label="월별 발언 건수">
          {monthly.map(({ month, count }) => {
            const focused = period?.label === month;
            return (
              <button key={month} type="button" aria-pressed={focused} title={month + ': ' + count + '건'}
                aria-label={month + ' ' + count + '건'} onClick={() => drill(focused ? undefined : {
                  label: month, start: month + '-01', end: month + '-31',
                })}
                className="group flex-1 min-w-[44px] py-1 rounded-md hover:bg-neutral-100 aria-pressed:bg-neutral-100">
                <span className="flex h-28 items-end justify-center">
                  <span data-month={month} data-count={count} style={{ height: barPixels(count, max) }}
                    className={'block w-4/5 rounded-t-sm group-hover:bg-neutral-700 ' + (focused ? 'bg-neutral-900' : 'bg-neutral-400')} />
                </span>
                <span className="block border-t border-neutral-300 pt-1 text-[11px] text-neutral-600">{month.replace('-', '.')}</span>
                <span className="block text-xs font-medium tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">시기별 {directivesOnly ? '지시' : '발언'} 비교</h2>
          <div className="flex flex-wrap gap-1.5">
            {comparisons.map(([id, label]) => (
              <button type="button" key={id} aria-pressed={compareMode === id} className={pill}
                onClick={() => { setCompareMode(id); setPeriod(undefined); }}>{label}</button>
            ))}
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          {periods.map(range => {
            const { rows, directives, keywords } = timelineSummary(scope, range);
            const first = rows[0];
            return (
              <div key={range.label} className="bg-neutral-50 border rounded-xl p-3 text-xs space-y-1.5">
                <strong>{range.label}</strong>
                <p className="text-neutral-600">{range.start} ~ {range.end}</p>
                <div className="flex gap-3">
                  {!directivesOnly && <button className={countLink} type="button" onClick={() => drill(range)}>발언 {rows.length}건</button>}
                  <button className={countLink} type="button" onClick={() => drill(range, true)}>지시 {directives.length}건</button>
                </div>
                {first ? <>
                  <p className="text-neutral-600">핵심어 · {keywords.slice(0, 5).join(', ')}</p>
                  <button type="button" onClick={() => onOpenDocument(first.doc_id)}
                    className="text-left leading-relaxed hover:underline">
                    <span className="block text-neutral-600">{first.speech_date} · {first.source_org} · {first.quotable ? '직접 인용' : '간접 인용'}</span>
                    <span className="line-clamp-3">{quoteText(first)}</span>
                  </button>
                </> : <p>해당 기간 기록 없음</p>}
              </div>
            );
          })}
        </div>
      </section>

      <section ref={list} aria-label="타임라인 근거 목록" tabIndex={-1} className="space-y-3 scroll-mt-4 focus:outline-none">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-2">
          <h2 className="text-base font-semibold">시간순 발언 ({selected.rows.length}건)</h2>
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={directivesOnly} onChange={e => setDirectivesOnly(e.target.checked)}
              className="w-4 h-4 accent-neutral-900" /> 지시 포함 발언만
          </label>
        </div>
        <p className="flex flex-wrap items-center gap-2 text-xs text-neutral-600">
          {domain.name} · {period ? period.label : '취임 이후 전체'} · {sourceScope(official)}
          {period && <button type="button" onClick={() => setPeriod(undefined)} className="underline py-1">기간 해제</button>}
        </p>
        <RemarkList rows={selected.rows} key={[period?.start, period?.end, official, directivesOnly].join('/')} onOpenDocument={onOpenDocument} />
      </section>

      {domain.related_policies.length > 0 && <section>
        <h2 className="text-sm font-semibold">같은 분야 정책 이행 과제</h2>
        {domain.related_policies.map(p => (
          <button type="button" key={p.policy_id} onClick={() => onNavigateTracker(p.policy_id)}
            className="w-full flex flex-wrap justify-between gap-2 py-3 text-sm text-left border-b hover:underline">
            <span>{p.title}</span><span className="text-neutral-600">{p.current_stage} →</span>
          </button>
        ))}
      </section>}
    </div>
  );
}
