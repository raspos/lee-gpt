import React, { useState } from 'react';
import {
  RECOMMENDED_QUESTIONS,
} from '../searchEngine';
import {
  DataTransparencyDataset,
  OfficialStatIndicator,
  SignalDataset,
  StructuredAnswer,
  TrackerDataset,
} from '../types';

interface AskViewProps {
  query: string;
  onQueryChange: (q: string) => void;
  onExecuteQuery: (q: string, categoryFilter?: string) => void;
  answer: StructuredAnswer | null;
  signalData: SignalDataset | null;
  trackerData: TrackerDataset | null;
  transparencyData: DataTransparencyDataset | null;
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
  onNavigateTab: (tab: 'ASK' | 'SIGNAL' | 'TIMELINE' | 'TRACKER' | 'ARCHIVE' | 'DATA', param?: string) => void;
}

const TOPIC_CHIPS = [
  { label: '부동산', defaultQ: '부동산 공급 확대에 대해 어떤 발언을 했나요?' },
  { label: '금융', defaultQ: '금융권의 이자 장사에 대해 어떤 문제의식을 제기했나요?' },
  { label: '자본시장', defaultQ: '자본시장 활성화를 위해 어떤 정책을 추진하고 있나요?' },
  { label: 'AI', defaultQ: 'AI 산업 육성을 위해 어떤 지시를 했나요?' },
  { label: '재정', defaultQ: '재정 확대와 국가채무에 대해 어떤 발언을 했나요?' },
  { label: '복지', defaultQ: '기본사회와 관련한 주요 발언은 무엇인가요?' },
];

export const AskView: React.FC<AskViewProps> = ({
  query,
  onQueryChange,
  onExecuteQuery,
  answer,
  signalData,
  trackerData,
  transparencyData,
  onOpenDocument,
  onNavigateTab,
}) => {
  const [selectedChip, setSelectedChip] = useState<string>('');
  const [mobileSourcesOpen, setMobileSourcesOpen] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string>('');

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      onExecuteQuery(query.trim());
    }
  };

  const handleCopyQuote = (text: string, id: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 2000);
  };

  const handleShareUrl = (q: string) => {
    const url = `${window.location.origin}${window.location.pathname}#ask?q=${encodeURIComponent(q)}`;
    navigator.clipboard?.writeText(url);
    setCopiedId('share-url');
    setTimeout(() => setCopiedId(''), 2000);
  };

  const period30d = signalData?.periods['30d'];
  const topDeltaCategories = period30d
    ? [...period30d.categories]
        .filter((c) => c.count > 0)
        .sort((a, b) => Math.abs(b.delta_share_pct) - Math.abs(a.delta_share_pct))
        .slice(0, 5)
    : [];

  return (
    <div className="w-full">
      {/* HERO SEARCH AREA (Section 13-2) */}
      <section className="max-w-4xl mx-auto pt-10 pb-10 px-4 sm:px-6 border-b border-neutral-200">
        <div className="text-center mb-8">
          <div className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-2.5 py-1 border border-neutral-300 text-[11px] sm:text-xs font-mono uppercase tracking-wider text-neutral-600 mb-4">
            <span className="whitespace-nowrap">DATABREW DATA JOURNALISM</span>
            <span>·</span>
            <span className="whitespace-nowrap">NO GENERATIVE AI</span>
          </div>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-neutral-950 mb-1">
            이재명GPT
          </h1>
          <p className="text-sm font-mono tracking-widest text-neutral-500 uppercase mb-3">
            LEE GPT
          </p>
          <p className="text-lg sm:text-xl text-neutral-700 font-medium">
            대통령의 말에서 국정의 방향을 읽다.
          </p>
        </div>

        {/* Large Natural Language Search Box */}
        <form onSubmit={handleFormSubmit} className="relative max-w-3xl mx-auto mb-5">
          <div className="flex items-center border-2 border-neutral-950 bg-white focus-within:ring-2 focus-within:ring-neutral-900/20">
            <input
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="정책 입장과 지시 사항을 자연어로 질문하세요 (예: 부동산 공급 확대에 대해 어떤 발언을 했나요?)"
              aria-label="자연어 정책 질문 입력창"
              className="w-full min-w-0 py-3.5 sm:py-4 pl-3.5 sm:pl-4 pr-2 text-sm sm:text-lg text-neutral-950 placeholder:text-neutral-400 focus:outline-none bg-transparent"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  onQueryChange('');
                  onExecuteQuery('');
                }}
                aria-label="검색어 지우기"
                className="px-2.5 py-1 text-xs font-mono text-neutral-500 hover:text-neutral-900 shrink-0 whitespace-nowrap min-h-[44px]"
              >
                초기화
              </button>
            )}
            <button
              type="submit"
              className="bg-neutral-950 text-white px-4 sm:px-6 py-3.5 sm:py-4 text-sm sm:text-base font-semibold hover:bg-neutral-800 transition-colors shrink-0 whitespace-nowrap min-h-[48px]"
            >
              질문하기
            </button>
          </div>
        </form>

        {/* Recommended Topic Chips: 부동산 / 금융 / 자본시장 / AI / 재정 / 복지 */}
        <div className="flex flex-wrap items-center justify-center gap-2 mb-4">
          <span className="text-xs font-mono text-neutral-500 mr-1">분야별 추천 질문:</span>
          {TOPIC_CHIPS.map((chip) => {
            const isSelected = selectedChip === chip.label;
            return (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  const next = isSelected ? '' : chip.label;
                  setSelectedChip(next);
                  onQueryChange(chip.defaultQ);
                  onExecuteQuery(chip.defaultQ);
                }}
                className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium border transition-colors min-h-[36px] ${
                  isSelected
                    ? 'bg-neutral-950 text-white border-neutral-950'
                    : 'bg-white text-neutral-800 border-neutral-300 hover:border-neutral-950'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* All 12 Recommended Questions Pill List */}
        <div className="max-w-3xl mx-auto mt-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-left">
            {RECOMMENDED_QUESTIONS.filter(
              (rq) => !selectedChip || rq.category === selectedChip
            )
              .slice(0, 6)
              .map((rq) => (
                <button
                  key={rq.question}
                  type="button"
                  onClick={() => {
                    onQueryChange(rq.question);
                    onExecuteQuery(rq.question);
                  }}
                  className="text-left px-3 py-2 text-xs sm:text-sm text-neutral-700 hover:text-neutral-950 hover:bg-neutral-100 border border-neutral-200 transition-colors flex items-center justify-between gap-2 min-h-[40px]"
                >
                  <span className="truncate">{rq.question}</span>
                  <span className="text-[11px] font-mono text-neutral-400 shrink-0">
                    [{rq.category}]
                  </span>
                </button>
              ))}
          </div>
        </div>

        {/* Analysis Period & Latest Update Metadata under Search Bar */}
        <div className="mt-5 text-center text-xs font-mono text-neutral-500 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <span>
            분석 대상 기간: 2025.06.04(제21대 대통령 취임) ~{' '}
            {transparencyData?.collection_period.end_date.replace(/-/g, '.') || '2026.11.25'}
          </span>
          <span>|</span>
          <span>
            확보 원문: {transparencyData?.counts.total_documents.toLocaleString() || '1,939'}건 (직접 발언{' '}
            {transparencyData?.counts.total_presidential_paragraphs.toLocaleString() || '6,480'}문단)
          </span>
          <span>|</span>
          <span>
            최신 업데이트:{' '}
            {transparencyData?.updated_at.slice(0, 10).replace(/-/g, '.') || '2026.11.25'}
          </span>
        </div>
      </section>

      {/* IF USER SUBMITTED A QUESTION -> RESEARCH REPORT INTERFACE (Section 5-2 & 13-3) */}
      {answer && answer.query ? (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          {/* Question Header Bar */}
          <div className="border-b-2 border-neutral-950 pb-4 mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="px-2 py-0.5 bg-neutral-950 text-white text-xs font-mono">
                  {answer.intentLabel}
                </span>
                {answer.matchedCategories.map((cat) => (
                  <span
                    key={cat}
                    className="px-2 py-0.5 border border-neutral-400 text-xs font-medium text-neutral-800"
                  >
                    분야: {cat}
                  </span>
                ))}
                <span className="text-xs font-mono text-neutral-500">
                  확장 검색어: {answer.expandedTerms.slice(0, 8).join(', ')}
                </span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-neutral-950">
                Q. {answer.query}
              </h2>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleShareUrl(answer.query)}
                className="px-3 py-1.5 border border-neutral-300 text-xs font-mono hover:border-neutral-950 min-h-[36px]"
              >
                {copiedId === 'share-url' ? '공유 URL 복사됨' : '분석 결과 URL 공유'}
              </button>
              <button
                type="button"
                onClick={() => onExecuteQuery('')}
                className="px-3 py-1.5 bg-neutral-100 text-xs font-medium hover:bg-neutral-200 min-h-[36px]"
              >
                메인 요약으로
              </button>
            </div>
          </div>

          {answer.isLowConfidence && (
            <div className="mb-8 p-4 border border-neutral-400 bg-neutral-50 text-sm text-neutral-800">
              <strong>[확인 자료 제한 안내]</strong> 입력하신 질문과 직접 일치하는 대통령 공개 발언이
              충분하지 않습니다. 원문에 없는 정책 의도를 추정하여 답변을 생성하지 않으며, 아래에는 가장
              가까운 키워드를 포함한 실제 공개 발언 자료를 제공합니다.
            </div>
          )}

          {/* Two-Column Research Layout: Main Findings (Left 8 cols) + Source Sidebar (Right 4 cols on PC, Collapsible on Mobile) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-8 space-y-10">
              {/* ① 확인된 정책 메시지 */}
              <div>
                <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-4">
                  <h3 className="text-lg font-bold tracking-tight text-neutral-950">
                    ① 확인된 정책 메시지
                  </h3>
                  <span className="text-xs font-mono text-neutral-500">
                    원문 근거 기반 팩트 요약 (추정 배제)
                  </span>
                </div>
                {answer.confirmedMessages.length > 0 ? (
                  <ul className="space-y-3">
                    {answer.confirmedMessages.map((msg, idx) => (
                      <li
                        key={msg.citationId}
                        className="pl-4 border-l-2 border-neutral-900 py-1 text-sm sm:text-base leading-relaxed text-neutral-900"
                      >
                        <p className="mb-1.5">{msg.summary}</p>
                        <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-neutral-500">
                          <span>근거 [{idx + 1}]</span>
                          <span>{msg.date}</span>
                          <button
                            type="button"
                            onClick={() => onOpenDocument(msg.docId, answer.expandedTerms[0])}
                            className="underline text-neutral-800 hover:text-black font-sans font-medium"
                          >
                            {msg.title} (전문 보기)
                          </button>
                          <a
                            href={msg.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline hover:text-neutral-900"
                          >
                            공식 원문 ↗
                          </a>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-neutral-500">
                    해당 조건에 부합하는 확인된 발언 문단이 없습니다.
                  </p>
                )}
              </div>

              {/* ② 핵심 발언 직접 인용 */}
              <div>
                <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-4">
                  <h3 className="text-lg font-bold tracking-tight text-neutral-950">
                    ② 핵심 발언 (직접 인용 및 근거 문단)
                  </h3>
                  <span className="text-xs font-mono text-neutral-500">
                    상위 관련 발언 {answer.coreQuotes.length}건
                  </span>
                </div>
                <div className="divide-y divide-neutral-200 border-t border-b border-neutral-200">
                  {answer.coreQuotes.map((q) => (
                    <article key={q.paragraphId} className="py-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                          <span className="font-semibold text-neutral-950">{q.date}</span>
                          <span className="px-1.5 py-0.5 bg-neutral-100 text-neutral-800 font-sans">
                            {q.speechType}
                          </span>
                          <span className="text-neutral-500">{q.sourceOrg}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyQuote(
                                `“${q.quote}” — 이재명 대통령 (${q.date}, ${q.title}, ${q.url})`,
                                q.paragraphId
                              )
                            }
                            className="text-xs font-mono px-2 py-1 border border-neutral-300 hover:border-neutral-950"
                          >
                            {copiedId === q.paragraphId ? '복사 완료' : '인용문 복사'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenDocument(q.docId, answer.expandedTerms[0])}
                            className="text-xs font-mono px-2 py-1 bg-neutral-950 text-white hover:bg-neutral-800"
                          >
                            문단·전문 확인
                          </button>
                        </div>
                      </div>
                      <h4 className="text-sm font-semibold text-neutral-800 mb-2">
                        {q.title}
                      </h4>
                      <blockquote className="font-serif text-base sm:text-lg leading-relaxed text-neutral-950 bg-neutral-50 p-4 border-l-4 border-neutral-950 mb-3">
                        “{q.quote}”
                      </blockquote>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {q.categories.map((c) => (
                            <span
                              key={c}
                              className="px-2 py-0.5 bg-neutral-100 text-neutral-800 font-medium"
                            >
                              #{c}
                            </span>
                          ))}
                          {q.orgs.map((o) => (
                            <span
                              key={o}
                              className="px-2 py-0.5 border border-neutral-300 text-neutral-700"
                            >
                              기관: {o}
                            </span>
                          ))}
                          {q.numbers.slice(0, 3).map((n) => (
                            <span
                              key={n}
                              className="px-2 py-0.5 border border-neutral-300 font-mono text-neutral-700"
                            >
                              수치: {n}
                            </span>
                          ))}
                          {q.deadlines.map((d) => (
                            <span
                              key={d}
                              className="px-2 py-0.5 bg-neutral-900 text-white font-mono"
                            >
                              기한: {d}
                            </span>
                          ))}
                        </div>
                        <a
                          href={q.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono underline text-neutral-700 hover:text-neutral-950"
                        >
                          공식 출처 원문 ↗
                        </a>
                      </div>
                    </article>
                  ))}
                </div>
              </div>

              {/* ③ 발언의 시간순 변화 (Temporal Evolution) */}
              {answer.temporalEvolution.length > 0 && (
                <div>
                  <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-4">
                    <h3 className="text-lg font-bold tracking-tight text-neutral-950">
                      ③ 발언의 시간순 흐름과 표현 변화
                    </h3>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('TIMELINE', answer.matchedCategories[0])}
                      className="text-xs font-mono underline text-neutral-700 hover:text-neutral-950"
                    >
                      TIMELINE 전용 화면에서 전체 흐름 보기 →
                    </button>
                  </div>
                  <div className="relative pl-5 border-l-2 border-neutral-300 space-y-5">
                    {answer.temporalEvolution.map((ev) => (
                      <div key={`${ev.docId}-${ev.date}`} className="relative">
                        <span className="absolute -left-[25px] top-1.5 w-2.5 h-2.5 bg-neutral-950 rounded-full" />
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-neutral-500 mb-1">
                          <span className="font-bold text-neutral-900">{ev.date}</span>
                          <span>·</span>
                          <span>{ev.periodLabel}</span>
                          {ev.newKeywords.map((kw) => (
                            <span
                              key={kw}
                              className="px-1.5 py-0.2 bg-neutral-100 text-neutral-700 font-sans"
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenDocument(ev.docId, answer.expandedTerms[0])}
                          className="text-sm font-semibold text-neutral-900 hover:underline text-left block mb-1"
                        >
                          {ev.title}
                        </button>
                        <p className="text-sm text-neutral-700 leading-relaxed">{ev.excerpt}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ④ 관련 정책 지시 (Confirmed Policy Directives) */}
              {answer.directives.length > 0 && (
                <div>
                  <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-4">
                    <h3 className="text-lg font-bold tracking-tight text-neutral-950">
                      ④ 확인된 구체적 정책 지시 사항
                    </h3>
                    <span className="text-xs font-mono text-neutral-500">
                      지시 유형·담당 부처·기한 추출
                    </span>
                  </div>
                  <div className="divide-y divide-neutral-200 border-t border-b border-neutral-200">
                    {answer.directives.map((d) => (
                      <div key={d.paragraphId} className="py-3.5">
                        <div className="flex flex-wrap items-center gap-2 mb-1.5 text-xs font-mono">
                          <span className="font-bold text-neutral-950">{d.date}</span>
                          {d.directiveTypes.map((dt) => (
                            <span
                              key={dt}
                              className="px-2 py-0.5 bg-neutral-900 text-white font-sans"
                            >
                              지시: {dt}
                            </span>
                          ))}
                          {d.orgs.map((o) => (
                            <span
                              key={o}
                              className="px-2 py-0.5 border border-neutral-400 text-neutral-800 font-sans"
                            >
                              소관: {o}
                            </span>
                          ))}
                          {d.deadlines.map((dl) => (
                            <span
                              key={dl}
                              className="px-2 py-0.5 bg-neutral-200 text-neutral-900 font-sans"
                            >
                              기한: {dl}
                            </span>
                          ))}
                        </div>
                        <p className="text-sm text-neutral-900 leading-relaxed mb-1">
                          {d.sentence}
                        </p>
                        <div className="flex items-center gap-3 text-xs font-mono text-neutral-500">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(d.docId)}
                            className="underline hover:text-neutral-950 font-sans"
                          >
                            {d.title}
                          </button>
                          <a
                            href={d.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline hover:text-neutral-950"
                          >
                            원문 ↗
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ⑤ 후속 정책 (Linked TRACKER Policies & Official Statistics) */}
              <div>
                <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-4">
                  <h3 className="text-lg font-bold tracking-tight text-neutral-950">
                    ⑤ 후속 정책 이행 현황 (TRACKER 연동)
                  </h3>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('TRACKER')}
                    className="text-xs font-mono underline text-neutral-700 hover:text-neutral-950"
                  >
                    전체 정책 이행 TRACKER 보기 →
                  </button>
                </div>
                {answer.followupPolicies.length > 0 ? (
                  <div className="divide-y divide-neutral-200 border-t border-b border-neutral-200">
                    {answer.followupPolicies.map((tp) => (
                      <div key={tp.policy_id} className="py-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-mono text-neutral-500">
                              {tp.policy_id}
                            </span>
                            <span className="px-2 py-0.5 bg-neutral-950 text-white text-xs font-medium">
                              단계: {tp.current_stage}
                            </span>
                          </div>
                          <span className="text-xs font-mono text-neutral-500">
                            최초 지시: {tp.first_directive_date} (경과{' '}
                            {tp.elapsed_days_since_first_directive}일)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onNavigateTab('TRACKER', tp.policy_id)}
                          className="text-base font-bold text-neutral-950 hover:underline text-left block mb-1"
                        >
                          {tp.title}
                        </button>
                        <p className="text-xs text-neutral-600 mb-2">
                          소관 부처: {tp.ministries.join(', ')} | 법령·예산: {tp.legislation_bill}
                        </p>
                        <p className="text-xs text-neutral-700 bg-neutral-50 p-2.5 border-l-2 border-neutral-500">
                          검증 근거: {tp.verification_reason}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-neutral-600">
                    해당 질문과 직접 연결된 후속 정책 이행 추적 과제는 TRACKER 전체 목록에서 확인하실 수
                    있습니다.
                  </p>
                )}

                {/* Linked Official Statistics Benchmark */}
                {answer.linkedStats.length > 0 && (
                  <div className="mt-6 pt-4 border-t border-neutral-200">
                    <h4 className="text-sm font-bold text-neutral-900 mb-3">
                      [공식 통계 대조 참고 — 한국은행 ECOS / 통계청 KOSIS]
                    </h4>
                    <div className="space-y-3">
                      {answer.linkedStats.map((st: OfficialStatIndicator) => {
                        const latestPoint =
                          st.official_series[st.official_series.length - 1];
                        return (
                          <div
                            key={st.stat_id}
                            className="p-3 border border-neutral-300 bg-neutral-50 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                              <strong className="text-neutral-950">
                                [{st.category}] {st.indicator_name}
                              </strong>
                              <a
                                href={st.source_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono underline text-neutral-700"
                              >
                                {st.source_org} ↗
                              </a>
                            </div>
                            {latestPoint && (
                              <p className="font-mono text-neutral-900 mb-1">
                                최신 공식 통계 관측치 ({latestPoint.period}):{' '}
                                <strong>
                                  {latestPoint.value} {latestPoint.unit || st.unit}
                                </strong>{' '}
                                | 계절조정: {st.seasonal_adjustment}
                              </p>
                            )}
                            <p className="text-neutral-600">{st.comparison_caution}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* ⑥ 관련 후속 질문 제안 */}
              <div>
                <h3 className="text-sm font-mono uppercase tracking-wider text-neutral-500 mb-3">
                  ⑥ 관련 후속 질문 탐색
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {answer.relatedQuestions.map((rq) => (
                    <button
                      key={rq}
                      type="button"
                      onClick={() => {
                        onQueryChange(rq);
                        onExecuteQuery(rq);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="text-left p-3 border border-neutral-300 hover:border-neutral-950 text-sm font-medium text-neutral-900 transition-colors flex items-center justify-between"
                    >
                      <span>{rq}</span>
                      <span className="font-mono text-neutral-400 ml-2">→</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* ⑦ 전체 근거 자료 (Right Column on Desktop, Collapsible on Mobile) */}
            <aside className="lg:col-span-4">
              <div className="sticky top-20 border border-neutral-300 p-4 bg-white">
                <div className="flex items-center justify-between pb-3 border-b border-neutral-900 mb-3">
                  <h3 className="text-sm font-bold text-neutral-950">
                    ⑦ 전체 근거 자료 ({answer.allSources.length}건)
                  </h3>
                  <button
                    type="button"
                    onClick={() => setMobileSourcesOpen(!mobileSourcesOpen)}
                    className="lg:hidden text-xs font-mono underline text-neutral-700"
                  >
                    {mobileSourcesOpen ? '접기 ▲' : '펼치기 ▼'}
                  </button>
                </div>
                <p className="text-xs text-neutral-500 mb-3">
                  답변 구성에 활용된 대통령 취임(2025.06.04) 이후 공식 원문 목록입니다.
                </p>
                <div
                  className={`${
                    mobileSourcesOpen ? 'block' : 'hidden lg:block'
                  } divide-y divide-neutral-200 max-h-[640px] overflow-y-auto pr-1`}
                >
                  {answer.allSources.map((src, idx) => (
                    <div key={src.docId} className="py-2.5 text-xs">
                      <div className="flex items-center justify-between font-mono text-neutral-500 mb-0.5">
                        <span>
                          [{idx + 1}] {src.date}
                        </span>
                        <span>{src.speechType}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenDocument(src.docId, answer.expandedTerms[0])}
                        className="text-left font-medium text-neutral-900 hover:underline block mb-1"
                      >
                        {src.title}
                      </button>
                      <div className="flex items-center justify-between text-[11px] text-neutral-500">
                        <span>{src.sourceOrg}</span>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono underline hover:text-neutral-950"
                        >
                          원문 URL ↗
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </aside>
          </div>
        </section>
      ) : (
        /* MAIN HOME THREE EDITORIAL CONTENT SECTIONS WHEN NO QUERY IS ACTIVE (Section 13-2) */
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-16">
          {/* 영역 1: 지금의 정책 신호 (최근 30일간 발언 비중 변화, 주요 정책 키워드, 반복 강조 메시지) */}
          <div>
            <div className="flex flex-col sm:flex-row sm:items-end justify-between border-b-2 border-neutral-950 pb-3 mb-6 gap-2">
              <div>
                <span className="text-xs font-mono uppercase tracking-widest text-neutral-500">
                  SECTION 01 · POLICY SIGNAL
                </span>
                <h2 className="text-2xl font-bold text-neutral-950">지금의 정책 신호</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('SIGNAL')}
                className="text-xs sm:text-sm font-mono underline text-neutral-800 hover:text-black self-start sm:self-end"
              >
                SIGNAL 전체 지표 및 인포그래픽 탐색 →
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              {/* Left: Top shifting categories in last 30 days */}
              <div className="lg:col-span-7">
                <h3 className="text-sm font-bold text-neutral-900 mb-3 flex items-center justify-between">
                  <span>최근 30일간 발언 비중 및 직전 30일 대비 변화</span>
                  <span className="text-xs font-mono font-normal text-neutral-500">
                    {period30d?.start_date} ~ {period30d?.end_date} ({period30d?.total_documents}건)
                  </span>
                </h3>
                <div className="divide-y divide-neutral-200 border-t border-b border-neutral-200">
                  {topDeltaCategories.map((cat) => (
                    <div key={cat.category} className="py-3">
                      <div className="flex items-center justify-between text-sm mb-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onQueryChange(`${cat.category} 관련 대통령의 주요 발언과 지시는 무엇인가요?`);
                            onExecuteQuery(`${cat.category} 관련 대통령의 주요 발언과 지시는 무엇인가요?`);
                          }}
                          className="font-bold text-neutral-950 hover:underline"
                        >
                          {cat.category}
                        </button>
                        <div className="flex items-center gap-3 font-mono text-xs">
                          <span className="text-neutral-600">{cat.count}건</span>
                          <span className="font-semibold text-neutral-950">
                            비중 {cat.share_pct}%
                          </span>
                          <span
                            className={`px-1.5 py-0.5 ${
                              cat.delta_share_pct > 0
                                ? 'bg-neutral-900 text-white'
                                : 'bg-neutral-200 text-neutral-800'
                            }`}
                          >
                            {cat.delta_share_pct > 0 ? `+${cat.delta_share_pct}%p` : `${cat.delta_share_pct}%p`}
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-2 bg-neutral-100 overflow-hidden">
                        <div
                          className="h-full bg-neutral-900"
                          style={{ width: `${Math.min(cat.share_pct * 2, 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right: Top Policy Keywords & Repeated Messages */}
              <div className="lg:col-span-5 flex flex-col justify-between space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 mb-3">
                    최근 30일 주요 정책 키워드
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {period30d?.top_keywords.slice(0, 14).map((kw) => (
                      <button
                        key={kw.keyword}
                        type="button"
                        onClick={() => {
                          onQueryChange(`${kw.keyword}에 대한 대통령의 발언과 정책 지시는 무엇인가요?`);
                          onExecuteQuery(`${kw.keyword}에 대한 대통령의 발언과 정책 지시는 무엇인가요?`);
                        }}
                        className="px-2.5 py-1 border border-neutral-300 hover:border-neutral-950 text-xs font-medium text-neutral-900"
                      >
                        {kw.keyword}{' '}
                        <span className="font-mono text-neutral-500">({kw.count})</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-neutral-200 pt-4">
                  <h3 className="text-sm font-bold text-neutral-900 mb-2.5">
                    반복적으로 등장한 핵심 정책 메시지
                  </h3>
                  <ul className="space-y-2.5 text-xs sm:text-sm text-neutral-800">
                    {signalData?.repeated_directives.slice(0, 3).map((rd) => (
                      <li
                        key={rd.topic}
                        className="pl-3 border-l-2 border-neutral-900 flex flex-col gap-0.5"
                      >
                        <div className="flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(rd.sample_doc_id)}
                            className="font-bold text-neutral-950 hover:underline text-left"
                          >
                            [{rd.category}] {rd.topic}
                          </button>
                          <span className="text-xs font-mono text-neutral-500 shrink-0">
                            언급 {rd.mention_count}회 · 지시 {rd.directive_count}회
                          </span>
                        </div>
                        <p className="text-xs text-neutral-600">{rd.key_message}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>

          {/* 영역 2: 최근 주요 정책 지시 (최근 공개 발언, 관련 정책 분야, 후속 정책 확인 여부) */}
          <div>
            <div className="flex flex-col sm:flex-row sm:items-end justify-between border-b-2 border-neutral-950 pb-3 mb-6 gap-2">
              <div>
                <span className="text-xs font-mono uppercase tracking-widest text-neutral-500">
                  SECTION 02 · RECENT PRESIDENTIAL DIRECTIVES
                </span>
                <h2 className="text-2xl font-bold text-neutral-950">최근 주요 정책 지시</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('ARCHIVE', 'directives')}
                className="text-xs sm:text-sm font-mono underline text-neutral-800 hover:text-black self-start sm:self-end"
              >
                ARCHIVE에서 지시성 발언 전체 검색 →
              </button>
            </div>

            <div className="divide-y divide-neutral-200 border-t border-b border-neutral-200">
              {signalData?.cabinet_meetings.slice(0, 5).map((cm) => {
                const matchedTracker = trackerData?.policies.find((tp) =>
                  cm.categories.includes(tp.policy_major)
                );
                return (
                  <div
                    key={cm.doc_id}
                    className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="font-bold text-neutral-950">{cm.date}</span>
                        <span className="px-1.5 py-0.5 bg-neutral-100 text-neutral-800 font-sans">
                          {cm.speech_type}
                        </span>
                        {cm.categories.map((cat) => (
                          <span
                            key={cat}
                            className="px-1.5 py-0.5 border border-neutral-300 text-neutral-800 font-sans"
                          >
                            {cat}
                          </span>
                        ))}
                        {cm.mentioned_orgs.slice(0, 3).map((org) => (
                          <span key={org} className="text-neutral-500 font-sans">
                            · {org}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenDocument(cm.doc_id)}
                        className="text-base font-bold text-neutral-950 hover:underline text-left block"
                      >
                        {cm.title}
                      </button>
                      {cm.quote && (
                        <p className="text-xs sm:text-sm text-neutral-600 line-clamp-2">
                          “{cm.quote}”
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {matchedTracker && (
                        <button
                          type="button"
                          onClick={() => onNavigateTab('TRACKER', matchedTracker.policy_id)}
                          className="px-3 py-1.5 border border-neutral-900 text-xs font-mono hover:bg-neutral-950 hover:text-white transition-colors"
                        >
                          후속 정책: {matchedTracker.current_stage} →
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenDocument(cm.doc_id)}
                        className="px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 text-xs font-medium text-neutral-900"
                      >
                        원문 보기
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 영역 3: 발언에서 정책으로 (TRACKER 주요 정책, 정책 이행 타임라인, 새롭게 확인된 후속 조치) */}
          <div>
            <div className="flex flex-col sm:flex-row sm:items-end justify-between border-b-2 border-neutral-950 pb-3 mb-6 gap-2">
              <div>
                <span className="text-xs font-mono uppercase tracking-widest text-neutral-500">
                  SECTION 03 · FROM SPEECH TO POLICY (TRACKER)
                </span>
                <h2 className="text-2xl font-bold text-neutral-950">발언에서 정책으로</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('TRACKER')}
                className="text-xs sm:text-sm font-mono underline text-neutral-800 hover:text-black self-start sm:self-end"
              >
                TRACKER 20대 핵심 정책 이행 과정 전체 보기 →
              </button>
            </div>

            <div className="divide-y divide-neutral-200 border-t border-b border-neutral-200">
              {trackerData?.policies.slice(0, 5).map((tp) => (
                <div key={tp.policy_id} className="py-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono text-neutral-500">{tp.policy_id}</span>
                      <span className="px-2 py-0.5 border border-neutral-400 text-xs font-medium">
                        {tp.policy_major}
                      </span>
                      <span className="px-2 py-0.5 bg-neutral-950 text-white text-xs font-semibold">
                        ■ {tp.current_stage}
                      </span>
                      <span className="text-xs text-neutral-600">
                        소관: {tp.ministries.join(' · ')}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-neutral-500">
                      최초 지시 {tp.first_directive_date} → 최신 검증 {tp.last_verified_date}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigateTab('TRACKER', tp.policy_id)}
                    className="text-lg font-bold text-neutral-950 hover:underline text-left block mb-3"
                  >
                    {tp.title}
                  </button>

                  {/* Visual Stage Stepper (Shape + Text, not color-only per Section 13-6) */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mb-3">
                    {tp.stages.map((st, sIdx) => {
                      const symbol =
                        st.status === 'completed'
                          ? '●'
                          : st.status === 'in_progress'
                          ? '◐'
                          : '○';
                      return (
                        <div
                          key={`${tp.policy_id}-st-${sIdx}`}
                          className={`p-2 border text-xs ${
                            st.status === 'completed'
                              ? 'border-neutral-900 bg-neutral-50 text-neutral-950'
                              : 'border-neutral-300 border-dashed text-neutral-600'
                          }`}
                        >
                          <div className="font-mono font-bold flex items-center justify-between mb-0.5">
                            <span>
                              {symbol} {st.stage}
                            </span>
                          </div>
                          <div className="font-mono text-[11px] text-neutral-500 mb-1">
                            {st.date}
                          </div>
                          <p className="text-[11px] leading-snug line-clamp-2">{st.detail}</p>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
                    <span>최신 확인 근거: {tp.verification_reason}</span>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('TRACKER', tp.policy_id)}
                      className="font-mono underline text-neutral-900 hover:text-black shrink-0"
                    >
                      상세 타임라인 및 공식 문서 근거 확인 →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
