import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronUp, ExternalLink, Share2 } from 'lucide-react';
import type { StreamUnit } from '../../engine/streamPlan';
import type { TopicAnalysisReport, TopicEvidenceQuote, TopicTimelineItem } from '../../engine/topicAnalysis';
import { visibility } from '../../engine/streamPlan';
import { useStreamingResponse, type StreamStatus } from '../../hooks/useStreamingResponse';
import { AnswerTurn, type Turn } from '../chat/AnswerTurn';
import type { ViewTarget } from '../chat/AnswerRenderer';
import { PromptComposer } from '../chat/PromptComposer';

interface TopicAnalysisPageProps {
  report: TopicAnalysisReport | null;
  loading: boolean;
  error?: string;
  aiMode: boolean;
  aiChecking?: boolean;
  onChangeSearchMode: (mode: 'basic' | 'ai') => void;
  engineReady: boolean;
  turns: Turn[];
  streamStatus: Record<string, StreamStatus>;
  busy: boolean;
  onAskInTopic: (question: string, analysisSection?: string) => void;
  onStop: () => void;
  onRetry: (turnId: string) => void;
  onStatus: (id: string, s: StreamStatus) => void;
  registerControls: (id: string, c: { stop: () => void; finish: () => void } | null) => void;
  onProgress: () => void;
  onOpenDocument: (docId: string) => void;
  onNavigate: (view: ViewTarget, param?: string) => void;
  onBackHome: () => void;
}

const Cursor = () => <span className="lee-cursor" aria-hidden="true" />;

function pushTypingChunks(
  units: StreamUnit[],
  blockIndex: number,
  text: string,
  firstDelay: number,
  stepDelay: number,
  maxChars = 16
) {
  const tokens = Array.from(text.matchAll(/\S+\s*/g));
  let end = 0;
  let start = 0;
  let words = 0;
  for (const tok of tokens) {
    end = (tok.index ?? end) + tok[0].length;
    words++;
    if (words >= 3 || end - start >= maxChars) {
      units.push({ block: blockIndex, end, delay: start === 0 ? firstDelay : stepDelay });
      start = end;
      words = 0;
    }
  }
  if (start < text.length || units.every((u) => u.block !== blockIndex)) {
    units.push({ block: blockIndex, end: text.length, delay: start === 0 ? firstDelay : stepDelay });
  }
}

function buildTopicStreamPlan(report: TopicAnalysisReport | null): { units: StreamUnit[]; totalBlocks: number; featCount: number } {
  if (!report) return { units: [], totalBlocks: 0, featCount: 0 };
  const featuredList = report.timeline.filter((t) => t.isFeatured);
  const featSource = (featuredList.length ? featuredList : report.timeline.slice(-4)).slice();
  // 기본 최신순(desc) 기준으로 타이핑 스트림 순서 구성
  const featDesc = featSource.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const featCount = report.stats.remarkCount > 0 ? featDesc.length : 0;

  const axes = [
    report.analyses.policyShift,
    report.analyses.consistency,
    report.analyses.messageContext,
    report.analyses.fadeOut,
    report.analyses.wordsAndActions,
  ];

  const units: StreamUnit[] = [];
  featDesc.forEach((item, idx) => {
    pushTypingChunks(units, idx, item.text, idx === 0 ? 40 : 80, 34, 18);
  });

  axes.forEach((ax, idx) => {
    const headBlock = featCount + idx * 2;
    const sumBlock = headBlock + 1;
    pushTypingChunks(units, headBlock, ax.headline, 90, 30, 14);
    pushTypingChunks(units, sumBlock, ax.summary, 60, 28, 18);
  });

  const maxTotalMs = 3200;
  const totalDelay = units.reduce((acc, u) => acc + u.delay, 0);
  if (totalDelay > maxTotalMs) {
    const ratio = maxTotalMs / totalDelay;
    for (const u of units) {
      u.delay = Math.max(18, Math.round(u.delay * ratio));
    }
  }
  if (units.length > 0) units[0].delay = 0;

  return { units, totalBlocks: featCount + axes.length * 2, featCount };
}

function EvidenceQuoteRow({
  q,
  onOpenDocument,
}: {
  q: TopicEvidenceQuote;
  onOpenDocument: (docId: string) => void;
}) {
  return (
    <div className="border-l-2 border-[#D4D4D4] pl-3.5 py-0.5 space-y-1">
      <div className="flex flex-wrap items-center gap-x-2 text-[12px] text-[#737373]">
        {q.label && <span className="font-medium text-[#171717]">{q.label}</span>}
        <span className="font-mono">{q.date.replace(/-/g, '.')}</span>
        <span>·</span>
        <span>{q.attributionLabel} · {q.venue || q.sourceOrg}</span>
      </div>
      <p className={`text-[14px] leading-[1.7] ${q.quotable ? 'text-[#171717]' : 'text-[#404040]'}`}>
        {q.quotable ? `“${q.text}”` : q.text}
      </p>
      <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#737373]">
        <button
          type="button"
          onClick={() => onOpenDocument(q.docId)}
          className="underline underline-offset-2 hover:text-[#171717]"
        >
          전문 보기
        </button>
        <a
          href={q.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-[#171717]"
        >
          원문 ↗ <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}

export const TopicAnalysisPage: React.FC<TopicAnalysisPageProps> = ({
  report,
  loading,
  error,
  aiMode,
  aiChecking = false,
  onChangeSearchMode,
  engineReady,
  turns,
  busy,
  onAskInTopic,
  onStop,
  onRetry,
  onStatus,
  registerControls,
  onProgress,
  onOpenDocument,
  onNavigate,
  onBackHome,
}) => {
  const [copied, setCopied] = useState(false);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [showAllTimeline, setShowAllTimeline] = useState(false);
  const [directivesOnly, setDirectivesOnly] = useState(false);
  const [directOnly, setDirectOnly] = useState(false);
  const [officialOnly, setOfficialOnly] = useState(false);
  const [chronoOrder, setChronoOrder] = useState<'asc' | 'desc'>('desc');
  const [openAxes, setOpenAxes] = useState<Record<string, boolean>>({});
  const [topicInput, setTopicInput] = useState('');
  const [activeAxisContext, setActiveAxisContext] = useState<string>('');

  // 새 주제로 이동할 때마다 타임라인 최신순 기본값 및 필터 상태 초기화
  useEffect(() => {
    setScopeOpen(false);
    setSelectedMonth('');
    setShowAllTimeline(false);
    setDirectivesOnly(false);
    setDirectOnly(false);
    setOfficialOnly(false);
    setChronoOrder('desc');
    setOpenAxes({});
    setTopicInput('');
    setActiveAxisContext('');
  }, [report?.slug]);

  const streamPlan = useMemo(() => buildTopicStreamPlan(report), [report]);
  const streamKey = report ? `${report.slug}-${report.contentHash}` : 'empty';
  const { shown, status: pageStreamStatus, finish: finishStream } = useStreamingResponse(
    report ? streamPlan.units : null,
    streamKey,
    false
  );
  const pageStreaming = pageStreamStatus === 'streaming';
  const vis = useMemo(
    () => visibility(streamPlan.units, shown, streamPlan.totalBlocks),
    [streamPlan, shown]
  );

  let tailBlock = -1;
  vis.forEach((v, i) => {
    if (v.visible) tailBlock = i;
  });

  const shareUrl = () => {
    navigator.clipboard?.writeText(window.location.href).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const toggleAxis = (key: string) => {
    finishStream();
    setOpenAxes((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Chart, headline and drill-down all consume this same population.
  const scopedTimeline = useMemo(() => (report?.timeline || []).filter(item =>
    (!officialOnly || item.official) && (!directivesOnly || item.isDirective) && (!directOnly || item.quotable)
  ), [report, directivesOnly, directOnly, officialOnly]);
  const monthly = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of scopedTimeline) {
      const month = item.date.slice(0, 7);
      counts.set(month, (counts.get(month) || 0) + 1);
    }
    return (report?.monthly || []).map(m => ({ month: m.month, count: counts.get(m.month) || 0 }));
  }, [report, scopedTimeline]);
  const visibleTimeline = useMemo<TopicTimelineItem[]>(() => {
    if (!report) return [];
    let list = scopedTimeline.filter(item => !selectedMonth || item.date.startsWith(selectedMonth));
    if (!showAllTimeline && !selectedMonth && !directivesOnly && !directOnly && !officialOnly) {
      const featured = list.filter((item) => item.isFeatured);
      if (featured.length > 0) list = featured;
    }
    return [...list].sort((a, b) =>
      chronoOrder === 'desc' ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)
    );
  }, [report, scopedTimeline, selectedMonth, directivesOnly, directOnly, officialOnly, showAllTimeline, chronoOrder]);

  if (loading && !report) {
    return (
      <div className="max-w-[760px] mx-auto px-4 sm:px-6 py-16 space-y-4">
        <div className="h-8 w-44 bg-[#F4F4F4] rounded animate-pulse" />
        <div className="h-20 w-full bg-[#FAFAFA] rounded-xl animate-pulse" />
        <p className="text-[13px] text-[#737373]">발언 원문을 불러와 분석하고 있습니다…</p>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="max-w-[760px] mx-auto px-4 sm:px-6 py-16 space-y-4">
        <button type="button" onClick={onBackHome} className="inline-flex items-center gap-1.5 text-sm text-[#737373] hover:text-[#171717]">
          <ArrowLeft className="w-4 h-4" /> 돌아가기
        </button>
        <p className="text-[15px] text-[#171717]">{error || '주제 분석 데이터를 불러오지 못했습니다.'}</p>
      </div>
    );
  }

  const { stats, analyses } = report;
  const maxMonthCount = Math.max(...monthly.map((m) => m.count), 1);
  const useStreamSliceForTimeline =
    pageStreaming && chronoOrder === 'desc' && !showAllTimeline && !selectedMonth && !directivesOnly && !directOnly && !officialOnly;

  const axisSlice = (axisIdx: number, headline: string, summary: string) => {
    const hBlock = streamPlan.featCount + axisIdx * 2;
    const sBlock = hBlock + 1;
    const hv = vis[hBlock];
    const sv = vis[sBlock];
    const visible = !pageStreaming || !!hv?.visible;
    const shownHeadline = hv && hv.visible ? (hv.end >= 0 ? headline.slice(0, hv.end) : headline) : '';
    const shownSummary = sv && sv.visible ? (sv.end >= 0 ? summary.slice(0, sv.end) : summary) : '';
    const cursorOnHead = pageStreaming && tailBlock === hBlock;
    const cursorOnSummary = pageStreaming && tailBlock === sBlock;
    const doneAxis = !pageStreaming || (!!sv?.visible && sv.end >= summary.length);
    return { visible, shownHeadline, shownSummary, cursorOnHead, cursorOnSummary, doneAxis };
  };

  const s01 = axisSlice(0, analyses.policyShift.headline, analyses.policyShift.summary);
  const s02 = axisSlice(1, analyses.consistency.headline, analyses.consistency.summary);
  const s03 = axisSlice(2, analyses.messageContext.headline, analyses.messageContext.summary);
  const s04 = axisSlice(3, analyses.fadeOut.headline, analyses.fadeOut.summary);
  const s05 = axisSlice(4, analyses.wordsAndActions.headline, analyses.wordsAndActions.summary);

  return (
    <article className="max-w-[760px] mx-auto px-4 sm:px-6 pt-5 pb-20 text-[#171717]">
      {/* 상단 최소 내비게이션 */}
      <div className="flex items-center justify-between pb-4">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1 text-[13px] text-[#737373] hover:text-[#171717]"
        >
          <ArrowLeft className="w-4 h-4" />
          다른 주제
        </button>
        <button
          type="button"
          onClick={shareUrl}
          aria-label="분석 페이지 공유"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] text-[#737373] hover:bg-[#F4F4F4] hover:text-[#171717]"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
          {copied ? '복사됨' : '공유'}
        </button>
      </div>

      {/* 1. 주제명 & 2. 관련 발언 수와 집계 기간 */}
      <header className="pb-6 border-b border-[#E5E5E5] space-y-2 lee-fade-in">
        <h1 className="text-[28px] sm:text-[34px] font-bold tracking-tight leading-tight">
          {report.title}
        </h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-[#525252]">
          <span>
            <button type="button" className="underline underline-offset-2" onClick={() => {
              finishStream(); setShowAllTimeline(true); setSelectedMonth('');
            }}>발언 <strong className="font-mono text-[#171717]">{scopedTimeline.length.toLocaleString()}건</strong></button> · 수록 기간 {stats.periodLabel}
          </span>
          <button
            type="button"
            onClick={() => {
              finishStream();
              setScopeOpen((v) => !v);
            }}
            className="text-[12px] text-[#8A8A8A] underline underline-offset-2 hover:text-[#171717]"
          >
            {scopeOpen ? '집계 기준 닫기' : '집계 기준'}
          </button>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-[#525252]">
          <input type="checkbox" checked={officialOnly} className="accent-[#171717]" onChange={e => {
            finishStream(); setOfficialOnly(e.target.checked); setShowAllTimeline(true);
          }} />
          공식 자료만 보기 · 발언 수, 월별 그래프와 목록에 적용
        </label>
        {scopeOpen && (
          <div className="mt-2 pt-2.5 border-t border-[#F0F0F0] text-[12.5px] text-[#525252] space-y-1">
            <p>{report.scopeNote} 날짜 차이 이틀 이내의 중복 인용은 한 발언으로 집계합니다. 정책 신호는 복수 분야 분류를, 발언 타임라인은 주제별 확장 검색어를 사용합니다.</p>
            <p>{report.aiEnriched ? "AI 보강 분석" : "수록 자료 기반 자동 집계"} · 아래 통계와 분석 본문은 공식 자료와 언론 보도를 합친 전체 기간 기준입니다.</p>
            <p className="text-[#737373]">
              문서 {stats.documentCount}건 · 교차 출처 {stats.sourceCount}건 · 직접 인용 {stats.directCount}건 · 간접 인용 {stats.indirectCount}건 · 정책 지시 {stats.directiveCount}건 · 갱신 {stats.updatedAt.replace(/-/g, '.')}
            </p>
          </div>
        )}
      </header>

      {/* 3. 월별 발언 빈도 그래프 (과거→최근 순서 유지) */}
      <section className="py-6 border-b border-[#E5E5E5] space-y-2 lee-fade-in">
        {selectedMonth && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                finishStream();
                setSelectedMonth('');
              }}
              className="text-[12px] text-[#171717] underline underline-offset-2"
            >
              {selectedMonth} 필터 해제
            </button>
          </div>
        )}
        <div className="overflow-x-auto">
          <div
            className="grid items-end gap-1 h-24 min-w-[340px]"
            style={{ gridTemplateColumns: `repeat(${Math.max(monthly.length, 1)}, minmax(0, 1fr))` }}
          >
            {monthly.map((m) => {
              const pct = m.count === 0 ? 0 : Math.max(10, Math.round((m.count / maxMonthCount) * 100));
              const active = selectedMonth === m.month;
              return (
                <button
                  key={m.month}
                  type="button"
                  data-monthly-bar={m.month}
                  onClick={() => {
                    finishStream();
                    setShowAllTimeline(true);
                    setSelectedMonth(active ? '' : m.month);
                  }}
                  title={`${m.month}: ${m.count}건`}
                  className="flex flex-col items-center justify-end h-full group focus:outline-none"
                >
                  <span className="text-[10px] font-mono text-[#737373] mb-0.5 h-3">
                    {m.count > 0 ? m.count : ''}
                  </span>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-[2px] transition-colors ${
                        active ? 'bg-[#171717]' : m.count > 0 ? 'bg-[#C4C4C4] group-hover:bg-[#171717]' : 'bg-[#F3F3F3]'
                      }`}
                      style={{ height: `${m.count > 0 ? pct : 3}%` }}
                    />
                  </div>
                  <span className={`text-[9.5px] font-mono mt-1 ${active ? 'text-[#171717] font-semibold' : 'text-[#9A9A9A]'}`}>
                    {m.month.slice(2).replace('-', '.')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. 실제 발언 타임라인 (기본 최신순, 과거순 선택 옵션 유지) */}
      <section className="py-7 border-b border-[#E5E5E5] space-y-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-[#171717]">실제 발언 타임라인
            <span className="block text-xs text-[#626262]">{selectedMonth || '전체 기간'} · {showAllTimeline ? '목록' : '대표 발언'} {visibleTimeline.length}건</span>
          </h2>
          {report.timeline.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#737373]">
              {showAllTimeline && (
                <>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={directivesOnly} onChange={(e) => setDirectivesOnly(e.target.checked)} className="accent-[#171717]" />
                    지시
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={directOnly} onChange={(e) => setDirectOnly(e.target.checked)} className="accent-[#171717]" />
                    직접 인용
                  </label>
                </>
              )}
              <button
                type="button"
                data-timeline-sort-toggle
                onClick={() => {
                  finishStream();
                  setChronoOrder((o) => (o === 'desc' ? 'asc' : 'desc'));
                }}
                className="underline underline-offset-2 hover:text-[#171717]"
              >
                {chronoOrder === 'desc' ? '과거순 보기' : '최신순 보기'}
              </button>
            </div>
          )}
        </div>

        {visibleTimeline.length === 0 ? (
          <p className="text-[14px] text-[#737373] py-4">
            {stats.remarkCount === 0
              ? `‘${report.title}’ 관련으로 확인된 공개 발언이 없습니다.`
              : '해당 조건의 발언이 없습니다.'}
          </p>
        ) : (
          <div className="relative pl-4 border-l border-[#E0E0E0] space-y-5">
            {visibleTimeline.map((item, idx) => {
              const tv = useStreamSliceForTimeline ? vis[idx] : undefined;
              if (useStreamSliceForTimeline && (!tv || !tv.visible)) return null;
              const shownText =
                tv && tv.end >= 0 && tv.end < item.text.length ? item.text.slice(0, tv.end) : item.text;
              const completeItem = !tv || tv.end < 0 || tv.end >= item.text.length;
              const isTailItem = useStreamSliceForTimeline && tailBlock === idx;

              return (
                <div key={item.id} data-timeline-date={item.date} className="relative space-y-1 lee-fade-in">
                  <span className="absolute -left-[20.5px] top-2 w-2 h-2 rounded-full bg-[#171717]" />
                  <div className="flex flex-wrap items-center gap-x-2 text-[12px] text-[#737373]">
                    <span className="font-mono text-[#171717]">{item.date.replace(/-/g, '.')}</span>
                    <span>{item.attributionLabel}</span>
                    {showAllTimeline && (
                      <>
                        <span>·</span>
                        <span>{item.subtopic}</span>
                        <span>·</span>
                        <span>{item.contextCategory}</span>
                      </>
                    )}
                  </div>
                  <p className={`text-[15px] leading-[1.7] ${item.quotable ? 'text-[#171717]' : 'text-[#404040]'}`}>
                    {item.quotable ? `“${shownText}${completeItem ? '”' : ''}` : shownText}
                    {isTailItem && <Cursor />}
                  </p>
                  {completeItem && (
                    <div className="flex items-center gap-3 text-[12px] text-[#8A8A8A]">
                      <button
                        type="button"
                        onClick={() => onOpenDocument(item.docId)}
                        className="underline underline-offset-2 hover:text-[#171717]"
                      >
                        원문 보기
                      </button>
                      {showAllTimeline && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-[#171717]"
                        >
                          출처 ({item.sourceOrg.split(' ')[0]}) <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {report.timeline.length > 5 && (!useStreamSliceForTimeline || (vis[Math.max(0, streamPlan.featCount - 1)]?.visible ?? true)) && (
          <button
            type="button"
            data-timeline-expand
            onClick={() => {
              finishStream();
              setShowAllTimeline(v => !v);
              if (showAllTimeline) {
                setSelectedMonth(''); setDirectOnly(false); setDirectivesOnly(false); setOfficialOnly(false);
              }
            }}
            className="inline-flex items-center gap-1 text-[13px] text-[#525252] hover:text-[#171717]"
          >
            {showAllTimeline ? (
              <>
                필터 초기화 · 대표 발언만 보기 <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                전체 발언 {report.timeline.length}건 보기 <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        )}
      </section>

      {/* 5. 다섯 가지 분석 결과 (AI ON/OFF와 무관하게 사전 생성 데이터 동일 제공, 타이핑 스트리밍 적용) */}
      <section className="divide-y divide-[#E5E5E5]">
        {/* 01 말의 변화 */}
        {s01.visible && (
          <div className="py-6 space-y-2 lee-fade-in">
            <div className="text-[12px] font-medium text-[#737373]">말의 변화</div>
            <h3 className="text-[19px] sm:text-[21px] font-bold tracking-tight leading-snug">
              {s01.shownHeadline}
              {s01.cursorOnHead && <Cursor />}
            </h3>
            {s01.shownSummary && (
              <p className="text-[14.5px] leading-[1.7] text-[#333333]">
                {s01.shownSummary}
                {s01.cursorOnSummary && <Cursor />}
              </p>
            )}
            {s01.doneAxis && (
              <div>
                <button
                  type="button"
                  onClick={() => toggleAxis('01')}
                  className="inline-flex items-center gap-1 text-[12.5px] text-[#737373] hover:text-[#171717] mt-1"
                >
                  {openAxes['01'] ? '근거 접기' : '근거 보기'}
                  {openAxes['01'] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
            {openAxes['01'] && (
              <div className="pt-3 space-y-4">
                {analyses.policyShift.firstShiftDate && (
                  <p className="text-[12.5px] text-[#525252]">
                    최초 확인일: <span className="font-mono text-[#171717]">{analyses.policyShift.firstShiftDate.replace(/-/g, '.')}</span>
                    {' · '}
                    <span>{analyses.policyShift.changeType}</span>
                  </p>
                )}
                {analyses.policyShift.detailAnalysis && (
                  <p className="text-[13.5px] leading-[1.7] text-[#333333]">{analyses.policyShift.detailAnalysis}</p>
                )}
                {analyses.policyShift.dimensions.length > 0 && (
                  <table className="w-full text-[13px] border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E5E5] text-left text-[#737373]">
                        <th className="py-1.5 pr-3 font-medium">비교</th>
                        <th className="py-1.5 pr-3 font-medium">이전</th>
                        <th className="py-1.5 font-medium">최근</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F0F0]">
                      {analyses.policyShift.dimensions.map((d) => (
                        <tr key={d.label}>
                          <td className="py-1.5 pr-3 text-[#525252]">{d.label}</td>
                          <td className="py-1.5 pr-3">{d.before}</td>
                          <td className="py-1.5 font-medium">{d.after}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <div className="space-y-3">
                  {[...analyses.policyShift.earlyQuotes, ...analyses.policyShift.recentQuotes].map((q) => (
                    <EvidenceQuoteRow key={q.id} q={q} onOpenDocument={onOpenDocument} />
                  ))}
                </div>
                {(analyses.policyShift.counterQuotes?.length || analyses.policyShift.counterNote) && (
                  <div className="space-y-2.5 pt-1">
                    <div className="text-[12.5px] font-medium text-[#525252]">반대·예외 근거 탐색</div>
                    {analyses.policyShift.counterNote && (
                      <p className="text-[13px] text-[#525252]">{analyses.policyShift.counterNote}</p>
                    )}
                    {analyses.policyShift.counterQuotes?.map((q) => (
                      <EvidenceQuoteRow key={`c01-${q.id}`} q={q} onOpenDocument={onOpenDocument} />
                    ))}
                  </div>
                )}
                {analyses.policyShift.caveat && <p className="text-[12px] text-[#8A8A8A]">{analyses.policyShift.caveat}</p>}
              </div>
            )}
          </div>
        )}

        {/* 02 말의 일관성 */}
        {s02.visible && (
          <div className="py-6 space-y-2 lee-fade-in">
            <div className="text-[12px] font-medium text-[#737373]">시기별 정책 입장 비교</div>
            <h3 className="text-[19px] sm:text-[21px] font-bold tracking-tight leading-snug">
              {s02.shownHeadline}
              {s02.cursorOnHead && <Cursor />}
            </h3>
            {s02.shownSummary && (
              <p className="text-[14.5px] leading-[1.7] text-[#333333]">
                {s02.shownSummary}
                {s02.cursorOnSummary && <Cursor />}
              </p>
            )}
            {s02.doneAxis && (
              <div>
                <button
                  type="button"
                  onClick={() => toggleAxis('02')}
                  className="inline-flex items-center gap-1 text-[12.5px] text-[#737373] hover:text-[#171717] mt-1"
                >
                  {openAxes['02'] ? '근거 접기' : '근거 보기'}
                  {openAxes['02'] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
            {openAxes['02'] && (
              <div className="pt-3 space-y-4">
                {analyses.consistency.detailAnalysis && (
                  <p className="text-[13.5px] leading-[1.7] text-[#333333]">{analyses.consistency.detailAnalysis}</p>
                )}
                {analyses.consistency.principles.map((p) => (
                  <div key={p.principle} className="space-y-2">
                    <div className="text-[13.5px] font-semibold">
                      {p.principle} <span className="font-mono font-normal text-[12px] text-[#737373] ml-1">{p.spanLabel}</span>
                    </div>
                    <div className="space-y-2.5">
                      {p.quotes.map((q) => (
                        <EvidenceQuoteRow key={q.id} q={q} onOpenDocument={onOpenDocument} />
                      ))}
                    </div>
                  </div>
                ))}
                {(analyses.consistency.counterQuotes?.length || analyses.consistency.counterNote) && (
                  <div className="space-y-2.5 pt-1">
                    <div className="text-[12.5px] font-medium text-[#525252]">반대·예외 근거 탐색</div>
                    {analyses.consistency.counterNote && (
                      <p className="text-[13px] text-[#525252]">{analyses.consistency.counterNote}</p>
                    )}
                    {analyses.consistency.counterQuotes?.map((q) => (
                      <EvidenceQuoteRow key={`c02-${q.id}`} q={q} onOpenDocument={onOpenDocument} />
                    ))}
                  </div>
                )}
                {analyses.consistency.caveat && <p className="text-[12px] text-[#8A8A8A]">{analyses.consistency.caveat}</p>}
              </div>
            )}
          </div>
        )}

        {/* 03 말의 온도차 */}
        {s03.visible && (
          <div className="py-6 space-y-2 lee-fade-in">
            <div className="text-[12px] font-medium text-[#737373]">발언 상황별 강조점</div>
            <h3 className="text-[19px] sm:text-[21px] font-bold tracking-tight leading-snug">
              {s03.shownHeadline}
              {s03.cursorOnHead && <Cursor />}
            </h3>
            {s03.shownSummary && (
              <p className="text-[14.5px] leading-[1.7] text-[#333333]">
                {s03.shownSummary}
                {s03.cursorOnSummary && <Cursor />}
              </p>
            )}
            {s03.doneAxis && (
              <div>
                <button
                  type="button"
                  onClick={() => toggleAxis('03')}
                  className="inline-flex items-center gap-1 text-[12.5px] text-[#737373] hover:text-[#171717] mt-1"
                >
                  {openAxes['03'] ? '근거 접기' : '근거 보기'}
                  {openAxes['03'] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
            {openAxes['03'] && (
              <div className="pt-3 space-y-4">
                {analyses.messageContext.sameIssue && (
                  <p className="text-[12.5px] text-[#525252]">비교 사안: {analyses.messageContext.sameIssue}</p>
                )}
                {analyses.messageContext.detailAnalysis && (
                  <p className="text-[13.5px] leading-[1.7] text-[#333333]">{analyses.messageContext.detailAnalysis}</p>
                )}
                {analyses.messageContext.contexts.map((c) => (
                  <div key={c.contextName} className="space-y-1.5">
                    <div className="text-[13px] font-semibold">
                      {c.contextName} <span className="font-normal text-[#737373]">({c.count}건 · {c.focusLabel})</span>
                    </div>
                    <EvidenceQuoteRow q={c.quote} onOpenDocument={onOpenDocument} />
                  </div>
                ))}
                {analyses.messageContext.caveat && <p className="text-[12px] text-[#8A8A8A]">{analyses.messageContext.caveat}</p>}
              </div>
            )}
          </div>
        )}

        {/* 04 언급 빈도 변화 */}
        {s04.visible && (
          <div className="py-6 space-y-2 lee-fade-in">
            <div className="text-[12px] font-medium text-[#737373]">언급 빈도 변화</div>
            <p className="text-xs text-[#626262]">{analyses.fadeOut.periodNote}</p>
            <h3 className="text-[19px] sm:text-[21px] font-bold tracking-tight leading-snug">
              {s04.shownHeadline}
              {s04.cursorOnHead && <Cursor />}
            </h3>
            {s04.shownSummary && (
              <p className="text-[14.5px] leading-[1.7] text-[#333333]">
                {s04.shownSummary}
                {s04.cursorOnSummary && <Cursor />}
              </p>
            )}
            {s04.doneAxis && (
              <div>
                <button
                  type="button"
                  onClick={() => toggleAxis('04')}
                  className="inline-flex items-center gap-1 text-[12.5px] text-[#737373] hover:text-[#171717] mt-1"
                >
                  {openAxes['04'] ? '근거 접기' : '근거 보기'}
                  {openAxes['04'] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
            {openAxes['04'] && (
              <div className="pt-3 space-y-3">
                {analyses.fadeOut.detailAnalysis && (
                  <p className="text-[13.5px] leading-[1.7] text-[#333333]">{analyses.fadeOut.detailAnalysis}</p>
                )}
                {analyses.fadeOut.items.length > 0 && (
                  <table className="w-full text-[13px] border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E5E5] text-left text-[#737373]">
                        <th className="py-1.5 pr-3 font-medium">세부 의제</th>
                        <th className="py-1.5 pr-3 font-medium text-right">이전(30일당)</th>
                        <th className="py-1.5 pr-3 font-medium text-right">최근(30일당)</th>
                        <th className="py-1.5 font-medium text-right">마지막 발언</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F0F0]">
                      {analyses.fadeOut.items.map((it) => (
                        <tr key={it.subtopic}>
                          <td className="py-1.5 pr-3">{it.subtopic}</td>
                          <td className="py-1.5 pr-3 text-right font-mono">{it.earlyPer30d}건</td>
                          <td className="py-1.5 pr-3 text-right font-mono font-medium">{it.recentPer30d}건</td>
                          <td className="py-1.5 text-right font-mono text-[#737373]">{it.lastDate.replace(/-/g, '.')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {analyses.fadeOut.items.map((it) =>
                  it.sampleQuote ? <EvidenceQuoteRow key={it.subtopic} q={it.sampleQuote} onOpenDocument={onOpenDocument} /> : null
                )}
                <p className="text-[12px] text-[#8A8A8A]">{analyses.fadeOut.caveat}</p>
              </div>
            )}
          </div>
        )}

        {/* 05 말과 행동 */}
        {s05.visible && (
          <div className="py-6 space-y-2 lee-fade-in">
            <div className="text-[12px] font-medium text-[#737373]">정책 진행 기록</div>
            <h3 className="text-[19px] sm:text-[21px] font-bold tracking-tight leading-snug">
              {s05.shownHeadline}
              {s05.cursorOnHead && <Cursor />}
            </h3>
            {s05.shownSummary && (
              <p className="text-[14.5px] leading-[1.7] text-[#333333]">
                {s05.shownSummary}
                {s05.cursorOnSummary && <Cursor />}
              </p>
            )}
            {s05.doneAxis && (
              <div>
                <button
                  type="button"
                  onClick={() => toggleAxis('05')}
                  className="inline-flex items-center gap-1 text-[12.5px] text-[#737373] hover:text-[#171717] mt-1"
                >
                  {openAxes['05'] ? '근거 접기' : '근거 보기'}
                  {openAxes['05'] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
            {openAxes['05'] && (
              <div className="pt-3 space-y-4">
                {analyses.wordsAndActions.detailAnalysis && (
                  <p className="text-[13.5px] leading-[1.7] text-[#333333]">{analyses.wordsAndActions.detailAnalysis}</p>
                )}
                {analyses.wordsAndActions.items.map((item) => (
                  <div key={item.policyId || item.title} className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span className="font-semibold">
                        {item.title} <span className="font-normal text-[#737373]">({item.statusStage})</span>
                      </span>
                      {item.policyId && (
                        <button
                          type="button"
                          onClick={() => onNavigate('TRACKER', item.policyId)}
                          className="text-[12px] underline underline-offset-2 text-[#525252] hover:text-[#171717]"
                        >
                          정책 추적 보기 →
                        </button>
                      )}
                    </div>
                    <div className="space-y-1 text-[13px] text-[#404040]">
                      {item.steps.map((st, idx) => (
                        <div key={`${st.stage}-${idx}`} className="flex gap-2">
                          <span className="font-mono text-[#737373] shrink-0">{st.date ? st.date.replace(/-/g, '.') : '—'}</span>
                          <span className="font-medium shrink-0">{st.stage}</span>
                          <span className="text-[#525252]">{st.detail}</span>
                        </div>
                      ))}
                    </div>
                    {item.sourceQuote && <EvidenceQuoteRow q={item.sourceQuote} onOpenDocument={onOpenDocument} />}
                    <p className="text-[12px] text-[#737373]">{item.unverifiedNote}</p>
                  </div>
                ))}
                {analyses.wordsAndActions.caveat && <p className="text-[12px] text-[#8A8A8A]">{analyses.wordsAndActions.caveat}</p>}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 6. 추가 질문 검색창 (기본 검색 vs AI 심층 분석 선택) */}
      <section id="topic-followup-section" className="pt-7 border-t border-[#E5E5E5] space-y-4">
        {turns.length > 0 && (
          <div className="space-y-6 pb-2">
            {turns.map((t, i) => (
              <AnswerTurn
                key={t.id}
                turn={t}
                isLast={i === turns.length - 1}
                engineReady={engineReady}
                onStatus={onStatus}
                registerControls={registerControls}
                onFollowUp={(q) => onAskInTopic(q)}
                onRetry={onRetry}
                onOpenDocument={onOpenDocument}
                onNavigate={onNavigate}
                onProgress={onProgress}
                aiMode={aiMode}
              />
            ))}
          </div>
        )}

        <PromptComposer
          value={topicInput}
          onChange={setTopicInput}
          onSubmit={(q) => {
            finishStream();
            setTopicInput('');
            onAskInTopic(q, activeAxisContext || undefined);
          }}
          onStop={pageStreaming ? finishStream : onStop}
          busy={busy || pageStreaming}
          placeholder="이 주제에 대해 더 깊이 질문해 보세요."
          searchMode={aiMode ? 'ai' : 'basic'}
          searchModeLoading={aiChecking}
          onChangeSearchMode={onChangeSearchMode}
        />

        <div className="flex flex-wrap gap-1.5">
          {report.suggestedFollowUps.slice(0, 3).map((q) => (
            <button
              key={q}
              type="button"
              disabled={busy}
              onClick={() => {
                finishStream();
                setActiveAxisContext('');
                onAskInTopic(q);
              }}
              className="px-3 py-1 rounded-full bg-[#F4F4F4] text-[12.5px] text-[#525252] hover:text-[#171717] hover:bg-[#EAEAEA] disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      </section>
    </article>
  );
};
