import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronUp, ExternalLink, Share2 } from 'lucide-react';
import type { TopicAnalysisReport, TopicEvidenceQuote, TopicTimelineItem } from '../../engine/topicAnalysis';
import type { StreamStatus } from '../../hooks/useStreamingResponse';
import { AnswerTurn, type Turn } from '../chat/AnswerTurn';
import type { ViewTarget } from '../chat/AnswerRenderer';
import { PromptComposer } from '../chat/PromptComposer';

interface TopicAnalysisPageProps {
  report: TopicAnalysisReport | null;
  loading: boolean;
  error?: string;
  aiMode: boolean;
  aiChecking: boolean;
  onToggleAi: () => void;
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
  onSwitchTopic: (slugOrQuery: string) => void;
}

const CHANGE_BADGE_STYLE: Record<string, string> = {
  '입장 전환': 'bg-[#171717] text-white',
  '환경 변화 대응': 'bg-[#262626] text-white',
  '강조점 이동': 'bg-[#404040] text-white',
  '정책 보완': 'bg-[#525252] text-white',
  '변화 미확인': 'bg-[#F4F4F4] text-[#525252]',
  '자료 부족': 'bg-[#F4F4F4] text-[#737373]',
};

const STAGE_BADGE_STYLE: Record<string, string> = {
  '시행 확인': 'bg-[#171717] text-white',
  '제도화': 'bg-[#262626] text-white',
  '정책 발표': 'bg-[#404040] text-white',
  '검토 지시': 'bg-[#F4F4F4] text-[#171717]',
  '방향 제시': 'bg-[#F4F4F4] text-[#525252]',
  '후속 자료 미확인': 'bg-[#FAFAFA] text-[#737373] border border-[#E5E5E5]',
};

function EvidenceQuoteItem({
  q,
  onOpenDocument,
}: {
  q: TopicEvidenceQuote;
  onOpenDocument: (docId: string) => void;
}) {
  return (
    <div className="border-l-2 border-[#171717] pl-4 py-1 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#737373]">
        {q.label && <span className="font-semibold text-[#171717]">{q.label}</span>}
        <span className="font-mono">{q.date.replace(/-/g, '.')}</span>
        <span>·</span>
        <span>{q.venue || q.sourceOrg}</span>
        <span>·</span>
        <span className={q.quotable ? 'text-[#171717]' : 'text-[#737373]'}>
          {q.quotable ? '직접 인용' : '간접 인용'}
        </span>
      </div>
      <p className={`text-[14.5px] leading-[1.7] ${q.quotable ? 'text-[#171717]' : 'text-[#404040]'}`}>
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
          원문 출처 ({q.sourceOrg.split(' ')[0]}) <ExternalLink className="w-3 h-3" />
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
  aiChecking,
  onToggleAi,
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
  const [selectedMonth, setSelectedMonth] = useState('');
  const [showAllTimeline, setShowAllTimeline] = useState(false);
  const [directivesOnly, setDirectivesOnly] = useState(false);
  const [directOnly, setDirectOnly] = useState(false);
  const [chronoOrder, setChronoOrder] = useState<'asc' | 'desc'>('asc');
  const [topicInput, setTopicInput] = useState('');
  const [activeAxisContext, setActiveAxisContext] = useState<string>('');

  const shareUrl = () => {
    const url = window.location.href;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const monthlySum = useMemo(
    () => (report ? report.monthly.reduce((acc, m) => acc + m.count, 0) : 0),
    [report]
  );

  const visibleTimeline = useMemo<TopicTimelineItem[]>(() => {
    if (!report) return [];
    let list = report.timeline.filter((item) => {
      if (selectedMonth && !item.date.startsWith(selectedMonth)) return false;
      if (directivesOnly && !item.isDirective) return false;
      if (directOnly && !item.quotable) return false;
      return true;
    });
    if (!showAllTimeline && !selectedMonth && !directivesOnly && !directOnly) {
      const featured = list.filter((item) => item.isFeatured);
      if (featured.length > 0) list = featured;
    }
    const sorted = [...list].sort((a, b) =>
      chronoOrder === 'asc' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)
    );
    return sorted;
  }, [report, selectedMonth, directivesOnly, directOnly, showAllTimeline, chronoOrder]);

  const askWithSection = (sectionLabel: string, prompt: string) => {
    setActiveAxisContext(sectionLabel);
    onAskInTopic(prompt, sectionLabel);
    document.getElementById('topic-followup-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (loading && !report) {
    return (
      <div className="max-w-[900px] mx-auto px-4 sm:px-6 py-16 space-y-4">
        <div className="h-4 w-32 bg-[#F4F4F4] rounded animate-pulse" />
        <div className="h-10 w-64 bg-[#F4F4F4] rounded animate-pulse" />
        <div className="h-24 w-full bg-[#FAFAFA] rounded-xl animate-pulse" />
        <p className="text-[13px] text-[#737373]">발언 원문을 검증하고 5대 일관성 분석을 구성하고 있습니다…</p>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="max-w-[900px] mx-auto px-4 sm:px-6 py-16 space-y-4">
        <button type="button" onClick={onBackHome} className="inline-flex items-center gap-1.5 text-sm text-[#737373] hover:text-[#171717]">
          <ArrowLeft className="w-4 h-4" /> 메인으로 돌아가기
        </button>
        <p className="text-[15px] text-[#171717]">{error || '주제 분석 데이터를 불러오지 못했습니다.'}</p>
      </div>
    );
  }

  const { stats, analyses } = report;
  const maxMonthCount = Math.max(...report.monthly.map((m) => m.count), 1);

  return (
    <article className="max-w-[900px] mx-auto px-4 sm:px-6 pt-6 pb-20 text-[#171717]">
      {/* 상단 내비게이션 & 공유 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-5 border-b border-[#E5E5E5]">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 text-[13px] text-[#737373] hover:text-[#171717]"
        >
          <ArrowLeft className="w-4 h-4" />
          다른 주제 탐색
        </button>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-[#8A8A8A]">판단보다 기록, 주장보다 근거</span>
          <button
            type="button"
            onClick={shareUrl}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#E5E5E5] text-[12px] text-[#525252] hover:bg-[#F4F4F4] hover:text-[#171717]"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
            {copied ? '링크 복사됨' : '분석 페이지 공유'}
          </button>
        </div>
      </div>

      {/* 1. 주제 제목 및 데이터 요약 */}
      <header className="pt-8 pb-8 border-b border-[#171717] space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium tracking-wide text-[#737373]">
            <span>{report.category}</span>
            <span>·</span>
            <span>주제별 일관성 분석</span>
            {report.isCustom && (
              <>
                <span>·</span>
                <span>사용자 입력 주제</span>
              </>
            )}
          </div>
          <h1 className="text-[32px] sm:text-[40px] font-bold tracking-tight leading-[1.18]">
            {report.title}
          </h1>
          <p className="text-[15px] text-[#525252] leading-relaxed max-w-[680px]">
            {report.scopeNote}
          </p>
        </div>

        {/* 핵심 통계 요약 (FT/Bloomberg 스타일 선명한 숫자 그리드) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5 pt-4 border-t border-[#E5E5E5]">
          <div>
            <div className="text-[11.5px] text-[#737373]">관련 발언 수 (중복 제거)</div>
            <div className="mt-1 text-[28px] font-bold font-mono tracking-tight leading-none">
              {stats.remarkCount.toLocaleString()}
              <span className="text-[14px] font-sans font-normal text-[#737373] ml-1">건</span>
            </div>
            <div className="mt-1 text-[11.5px] text-[#8A8A8A]">
              직접 {stats.directCount} · 간접 {stats.indirectCount}
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#737373]">확인된 정책 지시</div>
            <div className="mt-1 text-[28px] font-bold font-mono tracking-tight leading-none">
              {stats.directiveCount.toLocaleString()}
              <span className="text-[14px] font-sans font-normal text-[#737373] ml-1">건</span>
            </div>
            <div className="mt-1 text-[11.5px] text-[#8A8A8A]">
              지시·당부·점검 표현 기준
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#737373]">자료 수 · 출처 수</div>
            <div className="mt-1 text-[28px] font-bold font-mono tracking-tight leading-none">
              {stats.documentCount.toLocaleString()}
              <span className="text-[14px] font-sans font-normal text-[#737373] ml-1">
                / {stats.sourceCount.toLocaleString()}
              </span>
            </div>
            <div className="mt-1 text-[11.5px] text-[#8A8A8A]">고유 문서 / 교차 출처 포함</div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#737373]">최초 ~ 최근 확인 발언</div>
            <div className="mt-1 text-[15px] font-semibold font-mono leading-snug">
              {stats.firstDate ? stats.firstDate.replace(/-/g, '.') : '—'}
              <br />~ {stats.latestDate ? stats.latestDate.replace(/-/g, '.') : '—'}
            </div>
            <div className="mt-1 text-[11.5px] text-[#8A8A8A]">
              갱신 {stats.updatedAt.replace(/-/g, '.')}
            </div>
          </div>
        </div>

        {/* 섹션 빠른 이동 */}
        <nav aria-label="분석 목차" className="flex flex-wrap gap-1.5 pt-2">
          {[
            ['#topic-timeline', '발언 타임라인'],
            ['#axis-01', '01 말의 변화'],
            ['#axis-02', '02 말의 일관성'],
            ['#axis-03', '03 말의 온도차'],
            ['#axis-04', '04 사라진 말'],
            ['#axis-05', '05 말과 행동'],
            ['#topic-followup-section', '추가 질문'],
          ].map(([href, label]) => (
            <button
              key={href}
              type="button"
              onClick={() => document.querySelector(href)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="px-3 py-1 rounded-full bg-[#F4F4F4] text-[12px] text-[#525252] hover:bg-[#171717] hover:text-white transition-colors"
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      {/* 2. 발언 빈도 그래프 & TIMELINE — 대통령의 말 */}
      <section id="topic-timeline" className="py-10 border-b border-[#E5E5E5] space-y-8">
        <div className="space-y-1">
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#737373]">
            TIMELINE — 대통령의 말
          </div>
          <h2 className="text-[22px] sm:text-[26px] font-bold tracking-tight">
            시간순 발언 빈도와 실제 기록
          </h2>
          <p className="text-[13.5px] text-[#737373]">
            해석보다 실제 발언 기록을 먼저 제시합니다. 막대를 누르면 해당 월의 발언만 모아볼 수 있습니다.
          </p>
        </div>

        {/* 월별 발언 빈도 그래프 */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#737373]">
            <span>
              월별 발언 빈도 (합계 <strong className="text-[#171717] font-mono">{monthlySum}건</strong> · 집계 기간 {stats.periodLabel})
            </span>
            {selectedMonth && (
              <button
                type="button"
                onClick={() => setSelectedMonth('')}
                className="text-[#171717] underline underline-offset-2 font-medium"
              >
                {selectedMonth} 필터 해제
              </button>
            )}
          </div>
          <div className="border-t border-b border-[#E5E5E5] py-4 px-1 overflow-x-auto">
            <div
              className="grid items-end gap-1.5 h-32 min-w-[420px]"
              style={{ gridTemplateColumns: `repeat(${Math.max(report.monthly.length, 1)}, minmax(0, 1fr))` }}
            >
              {report.monthly.map((m) => {
                const pct = m.count === 0 ? 0 : Math.max(10, Math.round((m.count / maxMonthCount) * 100));
                const active = selectedMonth === m.month;
                return (
                  <button
                    key={m.month}
                    type="button"
                    onClick={() => setSelectedMonth(active ? '' : m.month)}
                    title={`${m.month}: ${m.count}건 (전체 발언 대비 ${m.sharePct}%)`}
                    className="flex flex-col items-center justify-end h-full group focus:outline-none"
                  >
                    <span className="text-[10px] font-mono text-[#737373] mb-1 h-3.5">
                      {m.count > 0 ? m.count : ''}
                    </span>
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-[2px] transition-colors ${
                          active ? 'bg-[#171717]' : m.count > 0 ? 'bg-[#B5B5B5] group-hover:bg-[#171717]' : 'bg-[#F0F0F0]'
                        }`}
                        style={{ height: `${m.count > 0 ? pct : 3}%` }}
                      />
                    </div>
                    <span className={`text-[10px] font-mono mt-1.5 ${active ? 'text-[#171717] font-semibold' : 'text-[#8A8A8A]'}`}>
                      {m.month.slice(2).replace('-', '.')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 타임라인 필터 & 정렬 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <button
              type="button"
              onClick={() => setShowAllTimeline(false)}
              className={`px-3 py-1 rounded-full ${!showAllTimeline ? 'bg-[#171717] text-white' : 'bg-[#F4F4F4] text-[#525252]'}`}
            >
              대표 발언 ({report.timeline.filter((t) => t.isFeatured).length}건)
            </button>
            <button
              type="button"
              onClick={() => setShowAllTimeline(true)}
              className={`px-3 py-1 rounded-full ${showAllTimeline ? 'bg-[#171717] text-white' : 'bg-[#F4F4F4] text-[#525252]'}`}
            >
              전체 발언 ({report.timeline.length}건)
            </button>
            <label className="inline-flex items-center gap-1.5 text-[#525252] ml-1 cursor-pointer">
              <input
                type="checkbox"
                checked={directivesOnly}
                onChange={(e) => setDirectivesOnly(e.target.checked)}
                className="accent-[#171717]"
              />
              지시 포함만
            </label>
            <label className="inline-flex items-center gap-1.5 text-[#525252] cursor-pointer">
              <input
                type="checkbox"
                checked={directOnly}
                onChange={(e) => setDirectOnly(e.target.checked)}
                className="accent-[#171717]"
              />
              직접 인용만
            </label>
          </div>
          <div className="flex items-center gap-1.5 text-[12px]">
            <button
              type="button"
              onClick={() => setChronoOrder('asc')}
              className={`px-2.5 py-1 rounded-md ${chronoOrder === 'asc' ? 'bg-[#F4F4F4] font-semibold text-[#171717]' : 'text-[#737373]'}`}
            >
              시간순 (초기→최근)
            </button>
            <button
              type="button"
              onClick={() => setChronoOrder('desc')}
              className={`px-2.5 py-1 rounded-md ${chronoOrder === 'desc' ? 'bg-[#F4F4F4] font-semibold text-[#171717]' : 'text-[#737373]'}`}
            >
              최신순
            </button>
          </div>
        </div>

        {/* 타임라인 목록 */}
        {visibleTimeline.length === 0 ? (
          <div className="py-10 text-center text-[14px] text-[#737373] border border-[#E5E5E5] rounded-xl">
            {stats.remarkCount === 0
              ? `‘${report.title}’ 관련으로 검증된 대통령 공개 발언이 아직 확인되지 않습니다.`
              : '선택한 필터 조건에 해당하는 발언이 없습니다.'}
          </div>
        ) : (
          <div className="relative pl-5 sm:pl-6 border-l border-[#D4D4D4] space-y-7">
            {visibleTimeline.map((item) => (
              <div key={item.id} className="relative space-y-2">
                <span
                  className={`absolute -left-[25px] sm:-left-[29px] top-1.5 w-2.5 h-2.5 rounded-full border border-[#171717] ${
                    item.isDirective ? 'bg-[#171717]' : 'bg-white'
                  }`}
                />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#737373]">
                  <span className="font-mono font-semibold text-[#171717]">{item.date.replace(/-/g, '.')}</span>
                  <span className="px-2 py-0.5 rounded bg-[#F4F4F4] text-[#171717] font-medium">{item.subtopic}</span>
                  <span>{item.contextCategory}</span>
                  <span>·</span>
                  <span>{item.quotable ? '직접 인용' : '간접 인용'}</span>
                  {item.isDirective && (
                    <span className="px-1.5 py-0.5 rounded bg-[#171717] text-white text-[11px]">정책 지시</span>
                  )}
                </div>
                <p className={`text-[15.5px] leading-[1.75] ${item.quotable ? 'text-[#171717]' : 'text-[#404040]'}`}>
                  {item.quotable ? `“${item.text}”` : item.text}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#737373]">
                  <span className="truncate max-w-[360px]">{item.title}</span>
                  <button
                    type="button"
                    onClick={() => onOpenDocument(item.docId)}
                    className="text-[#171717] underline underline-offset-2 hover:opacity-70 shrink-0"
                  >
                    전문 보기
                  </button>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-[#171717] shrink-0"
                  >
                    원문 ({item.sourceOrg.split(' ')[0]}) <ExternalLink className="w-3 h-3" />
                  </a>
                  {item.alsoInCount > 0 && <span>교차 보도 +{item.alsoInCount}건</span>}
                </div>
              </div>
            ))}
          </div>
        )}

        {report.timeline.length > visibleTimeline.length && !selectedMonth && !directivesOnly && !directOnly && (
          <button
            type="button"
            onClick={() => setShowAllTimeline(true)}
            className="w-full py-3 rounded-xl border border-[#E5E5E5] text-[13.5px] font-medium text-[#171717] hover:bg-[#FAFAFA] inline-flex items-center justify-center gap-1.5"
          >
            전체 발언 펼쳐보기 ({report.timeline.length}건) <ChevronDown className="w-4 h-4" />
          </button>
        )}
        {showAllTimeline && report.timeline.length > 12 && (
          <button
            type="button"
            onClick={() => setShowAllTimeline(false)}
            className="w-full py-2.5 rounded-xl border border-[#E5E5E5] text-[13px] text-[#737373] hover:bg-[#FAFAFA] inline-flex items-center justify-center gap-1.5"
          >
            대표 발언만 보기 <ChevronUp className="w-4 h-4" />
          </button>
        )}
      </section>

      {/* 3. 다섯 가지 핵심 분석 (01~05) */}
      <div className="divide-y divide-[#E5E5E5]">
        {/* 01. 말의 변화 — POLICY SHIFT */}
        <section id="axis-01" className="py-11 space-y-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-[13px] font-bold text-[#171717]">01</span>
              <span className="text-[12px] font-semibold text-[#171717]">{analyses.policyShift.title}</span>
              <span className="text-[11px] font-mono tracking-[0.12em] text-[#8A8A8A]">
                {analyses.policyShift.subtitle}
              </span>
              <span className={`px-2.5 py-0.5 rounded-full text-[11.5px] font-medium ${CHANGE_BADGE_STYLE[analyses.policyShift.changeType] || 'bg-[#F4F4F4] text-[#525252]'}`}>
                {analyses.policyShift.changeType}
              </span>
            </div>
            <h3 className="text-[24px] sm:text-[28px] font-bold tracking-tight leading-[1.3]">
              {analyses.policyShift.headline}
            </h3>
            <p className="text-[15.5px] leading-[1.8] text-[#262626]">{analyses.policyShift.summary}</p>
          </div>

          {analyses.policyShift.dimensions.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-[13.5px] border-collapse">
                <thead>
                  <tr className="border-t border-b border-[#171717] text-left">
                    <th className="py-2.5 pr-4 font-semibold w-1/4">비교 항목</th>
                    <th className="py-2.5 pr-4 font-semibold text-[#525252]">이전 발언</th>
                    <th className="py-2.5 font-semibold text-[#171717]">최근 발언</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECECEC]">
                  {analyses.policyShift.dimensions.map((d) => (
                    <tr key={d.label}>
                      <td className="py-2.5 pr-4 font-medium text-[#525252]">{d.label}</td>
                      <td className="py-2.5 pr-4 text-[#404040]">{d.before}</td>
                      <td className="py-2.5 text-[#171717] font-medium">{d.after}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(analyses.policyShift.earlyQuotes.length > 0 || analyses.policyShift.recentQuotes.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
              <div className="space-y-4">
                <div className="text-[12px] font-semibold text-[#737373] border-b border-[#E5E5E5] pb-1.5">
                  이전 시기 발언
                </div>
                {analyses.policyShift.earlyQuotes.map((q) => (
                  <EvidenceQuoteItem key={q.id} q={q} onOpenDocument={onOpenDocument} />
                ))}
              </div>
              <div className="space-y-4">
                <div className="text-[12px] font-semibold text-[#171717] border-b border-[#171717] pb-1.5">
                  최근 시기 발언
                </div>
                {analyses.policyShift.recentQuotes.length > 0 ? (
                  analyses.policyShift.recentQuotes.map((q) => (
                    <EvidenceQuoteItem key={q.id} q={q} onOpenDocument={onOpenDocument} />
                  ))
                ) : (
                  <p className="text-[13.5px] text-[#737373]">비교할 최근 시기 발언이 확인되지 않습니다.</p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {analyses.policyShift.caveat && (
              <p className="text-[12.5px] text-[#737373] max-w-[640px]">{analyses.policyShift.caveat}</p>
            )}
            <button
              type="button"
              onClick={() => askWithSection('01 말의 변화', '이전 발언과 최근 발언이 정확히 어떻게 달라졌나요?')}
              className="text-[12.5px] font-medium text-[#171717] underline underline-offset-2 hover:opacity-70 shrink-0"
            >
              변화 근거 더 질문하기 →
            </button>
          </div>
        </section>

        {/* 02. 말의 일관성 — CONSISTENCY */}
        <section id="axis-02" className="py-11 space-y-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-[13px] font-bold text-[#171717]">02</span>
              <span className="text-[12px] font-semibold text-[#171717]">{analyses.consistency.title}</span>
              <span className="text-[11px] font-mono tracking-[0.12em] text-[#8A8A8A]">
                {analyses.consistency.subtitle}
              </span>
            </div>
            <h3 className="text-[24px] sm:text-[28px] font-bold tracking-tight leading-[1.3]">
              {analyses.consistency.headline}
            </h3>
            <p className="text-[15.5px] leading-[1.8] text-[#262626]">{analyses.consistency.summary}</p>
          </div>

          {analyses.consistency.principles.length > 0 && (
            <div className="space-y-7">
              {analyses.consistency.principles.map((p) => (
                <div key={p.principle} className="space-y-3 pt-4 border-t border-[#ECECEC] first:border-t-0 first:pt-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h4 className="text-[16px] font-bold text-[#171717]">{p.principle}</h4>
                    <span className="text-[12px] font-mono text-[#737373]">{p.spanLabel}</span>
                  </div>
                  <p className="text-[14px] text-[#525252] leading-relaxed">{p.description}</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1">
                    {p.quotes.map((q) => (
                      <EvidenceQuoteItem key={q.id} q={q} onOpenDocument={onOpenDocument} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {analyses.consistency.caveat && (
              <p className="text-[12.5px] text-[#737373] max-w-[640px]">{analyses.consistency.caveat}</p>
            )}
            <button
              type="button"
              onClick={() => askWithSection('02 말의 일관성', '반대되는 발언이나 예외적인 입장도 있었나요?')}
              className="text-[12.5px] font-medium text-[#171717] underline underline-offset-2 hover:opacity-70 shrink-0"
            >
              반대 근거 확인하기 →
            </button>
          </div>
        </section>

        {/* 03. 말의 온도차 — MESSAGE CONTEXT */}
        <section id="axis-03" className="py-11 space-y-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-[13px] font-bold text-[#171717]">03</span>
              <span className="text-[12px] font-semibold text-[#171717]">{analyses.messageContext.title}</span>
              <span className="text-[11px] font-mono tracking-[0.12em] text-[#8A8A8A]">
                {analyses.messageContext.subtitle}
              </span>
            </div>
            <h3 className="text-[24px] sm:text-[28px] font-bold tracking-tight leading-[1.3]">
              {analyses.messageContext.headline}
            </h3>
            <p className="text-[15.5px] leading-[1.8] text-[#262626]">{analyses.messageContext.summary}</p>
          </div>

          {analyses.messageContext.contexts.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {analyses.messageContext.contexts.map((ctx) => (
                <div key={ctx.contextName} className="pt-4 border-t border-[#171717] space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[15px] font-bold">{ctx.contextName}</span>
                    <span className="text-[12px] font-mono text-[#737373]">
                      {ctx.count}건 · {ctx.focusLabel}
                    </span>
                  </div>
                  <p className="text-[13.5px] text-[#525252] leading-relaxed">{ctx.description}</p>
                  <EvidenceQuoteItem q={ctx.quote} onOpenDocument={onOpenDocument} />
                </div>
              ))}
            </div>
          )}

          {analyses.messageContext.caveat && (
            <p className="text-[12.5px] text-[#737373]">{analyses.messageContext.caveat}</p>
          )}
        </section>

        {/* 04. 사라진 말 — FADE OUT */}
        <section id="axis-04" className="py-11 space-y-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-[13px] font-bold text-[#171717]">04</span>
              <span className="text-[12px] font-semibold text-[#171717]">{analyses.fadeOut.title}</span>
              <span className="text-[11px] font-mono tracking-[0.12em] text-[#8A8A8A]">
                {analyses.fadeOut.subtitle}
              </span>
            </div>
            <h3 className="text-[24px] sm:text-[28px] font-bold tracking-tight leading-[1.3]">
              {analyses.fadeOut.headline}
            </h3>
            <p className="text-[15.5px] leading-[1.8] text-[#262626]">{analyses.fadeOut.summary}</p>
          </div>

          {analyses.fadeOut.items.length > 0 && (
            <div className="space-y-6">
              <div className="overflow-x-auto">
                <table className="w-full text-[13.5px] border-collapse min-w-[520px]">
                  <thead>
                    <tr className="border-t border-b border-[#171717] text-left">
                      <th className="py-2.5 pr-3 font-semibold">세부 의제</th>
                      <th className="py-2.5 pr-3 font-semibold text-right">이전 밀도 (30일당)</th>
                      <th className="py-2.5 pr-3 font-semibold text-right">최근 90일 (30일당)</th>
                      <th className="py-2.5 pr-3 font-semibold text-right">전체 발언 비중</th>
                      <th className="py-2.5 font-semibold text-right">마지막 발언일</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECECEC]">
                    {analyses.fadeOut.items.map((it) => (
                      <tr key={it.subtopic}>
                        <td className="py-2.5 pr-3 font-medium text-[#171717]">{it.subtopic}</td>
                        <td className="py-2.5 pr-3 text-right font-mono text-[#525252]">
                          {it.earlyPer30d}건 <span className="text-[11px] text-[#8A8A8A]">({it.earlyCount}건)</span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-semibold text-[#171717]">
                          {it.recentPer30d}건 <span className="text-[11px] font-normal text-[#8A8A8A]">({it.recentCount}건)</span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-[#525252]">
                          {it.earlySharePct}% → {it.recentSharePct}%
                        </td>
                        <td className="py-2.5 text-right font-mono text-[#737373]">
                          {it.lastDate.replace(/-/g, '.')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-4">
                {analyses.fadeOut.items.map((it) => (
                  <div key={it.subtopic} className="space-y-2">
                    {it.implementationNote && (
                      <p className="text-[13px] text-[#525252]">
                        <strong className="text-[#171717]">{it.subtopic} 이행 구분:</strong> {it.implementationNote}
                      </p>
                    )}
                    {it.sampleQuote && <EvidenceQuoteItem q={it.sampleQuote} onOpenDocument={onOpenDocument} />}
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[12.5px] text-[#737373] leading-relaxed">{analyses.fadeOut.caveat}</p>
        </section>

        {/* 05. 말과 행동 — WORDS & ACTIONS */}
        <section id="axis-05" className="py-11 space-y-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-[13px] font-bold text-[#171717]">05</span>
              <span className="text-[12px] font-semibold text-[#171717]">{analyses.wordsAndActions.title}</span>
              <span className="text-[11px] font-mono tracking-[0.12em] text-[#8A8A8A]">
                {analyses.wordsAndActions.subtitle}
              </span>
            </div>
            <h3 className="text-[24px] sm:text-[28px] font-bold tracking-tight leading-[1.3]">
              {analyses.wordsAndActions.headline}
            </h3>
            <p className="text-[15.5px] leading-[1.8] text-[#262626]">{analyses.wordsAndActions.summary}</p>
          </div>

          {analyses.wordsAndActions.items.length > 0 && (
            <div className="space-y-8">
              {analyses.wordsAndActions.items.map((item) => (
                <div key={item.policyId || item.title} className="pt-4 border-t border-[#171717] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11.5px] font-medium ${STAGE_BADGE_STYLE[item.statusStage] || 'bg-[#F4F4F4]'}`}>
                          {item.statusStage}
                        </span>
                        {item.ministries.length > 0 && (
                          <span className="text-[12px] text-[#737373]">{item.ministries.join(' · ')}</span>
                        )}
                      </div>
                      <h4 className="text-[17px] font-bold text-[#171717]">{item.title}</h4>
                    </div>
                    {item.policyId && (
                      <button
                        type="button"
                        onClick={() => onNavigate('TRACKER', item.policyId)}
                        className="text-[12.5px] font-medium text-[#171717] underline underline-offset-2 hover:opacity-70"
                      >
                        정책 이행 추적 상세 보기 →
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-[13.5px] border-collapse min-w-[460px]">
                      <thead>
                        <tr className="border-b border-[#E5E5E5] text-left text-[#737373]">
                          <th className="py-2 pr-3 font-medium">단계</th>
                          <th className="py-2 pr-3 font-medium">날짜</th>
                          <th className="py-2 pr-3 font-medium">상태</th>
                          <th className="py-2 font-medium">확인 내용</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0F0F0]">
                        {item.steps.map((st, idx) => (
                          <tr key={`${st.stage}-${idx}`} className="align-top">
                            <td className="py-2.5 pr-3 font-medium whitespace-nowrap">{st.stage}</td>
                            <td className="py-2.5 pr-3 font-mono text-[#737373] whitespace-nowrap">
                              {st.date ? st.date.replace(/-/g, '.') : '—'}
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap text-[12px]">
                              {st.status === 'completed' ? '확인' : st.status === 'in_progress' ? '진행 중' : '미확인'}
                            </td>
                            <td className="py-2.5 text-[#404040]">{st.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {item.sourceQuote && <EvidenceQuoteItem q={item.sourceQuote} onOpenDocument={onOpenDocument} />}

                  <p className="text-[12.5px] text-[#737373]">
                    <strong className="text-[#525252]">확인되지 않은 사항:</strong> {item.unverifiedNote}
                  </p>
                </div>
              ))}
            </div>
          )}

          {analyses.wordsAndActions.caveat && (
            <p className="text-[12.5px] text-[#737373]">{analyses.wordsAndActions.caveat}</p>
          )}
        </section>
      </div>

      {/* 4. 추가 질문 검색창 (주제 맥락 자동 연계) */}
      <section id="topic-followup-section" className="pt-10 border-t-2 border-[#171717] space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#737373]">
              DEEP DIVE — 추가 질문
            </div>
            <h2 className="text-[22px] font-bold tracking-tight mt-0.5">
              ‘{report.title}’에 대해 더 깊이 묻기
            </h2>
          </div>
          <button
            type="button"
            onClick={onToggleAi}
            disabled={aiChecking || busy}
            aria-pressed={aiMode}
            className={`rounded-full border px-3 py-1.5 text-xs disabled:opacity-50 ${
              aiMode ? 'bg-[#171717] text-white border-[#171717]' : 'text-[#525252] border-[#E5E5E5] hover:bg-[#F4F4F4]'
            }`}
            title="AI ON: 현재 주제 맥락과 검증된 발언을 바탕으로 OpenAI 심층 분석을 실행합니다."
          >
            {aiChecking ? 'AI 서버 연결 중…' : aiMode ? 'AI ON' : 'AI OFF'}
          </button>
        </div>

        {/* 추천 후속 질문 칩 */}
        <div className="flex flex-wrap gap-2">
          {report.suggestedFollowUps.map((q) => (
            <button
              key={q}
              type="button"
              disabled={busy}
              onClick={() => onAskInTopic(q, activeAxisContext || undefined)}
              className="px-3.5 py-1.5 rounded-full bg-[#F4F4F4] text-[13px] text-[#171717] hover:bg-[#E5E5E5] disabled:opacity-50 transition-colors"
            >
              {q}
            </button>
          ))}
        </div>

        {/* 이 주제 페이지 내 대화 스레드 */}
        {turns.length > 0 && (
          <div className="space-y-8 pt-2">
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

        {/* 주제 연계 프롬프트 입력창 */}
        <div className="pt-2">
          <PromptComposer
            value={topicInput}
            onChange={setTopicInput}
            onSubmit={(q) => {
              setTopicInput('');
              onAskInTopic(q, activeAxisContext || undefined);
            }}
            onStop={onStop}
            busy={busy}
            placeholder="이 주제에 대해 더 깊이 질문해 보세요."
          />
          <p className="mt-2 text-[12px] text-[#8A8A8A]">
            현재 주제({report.title} · {stats.periodLabel}) 맥락이 자동 유지됩니다. 새 주제어를 입력하면 해당 주제 분석 페이지로 이동할 수 있습니다.
          </p>
        </div>
      </section>
    </article>
  );
};
