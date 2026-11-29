import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronDown, ChevronUp, ExternalLink, FileText } from 'lucide-react';
import { RECOMMENDED_QUESTIONS } from '../searchEngine';
import { StructuredAnswer } from '../types';

export interface ConversationTurn {
  id: string;
  query: string;
  answer: StructuredAnswer;
  createdAt: string;
}

interface AskViewProps {
  query: string;
  onQueryChange: (q: string) => void;
  onExecuteQuery: (q: string) => void;
  conversation: ConversationTurn[];
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
  onNavigateView: (
    view: 'ASK' | 'SIGNAL' | 'TIMELINE' | 'TRACKER' | 'ARCHIVE' | 'DATA',
    param?: string
  ) => void;
}

export const AskView: React.FC<AskViewProps> = ({
  query,
  onQueryChange,
  onExecuteQuery,
  conversation,
  onOpenDocument,
  onNavigateView,
}) => {
  const [rollingIndex, setRollingIndex] = useState<number>(0);
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [openSourcesMap, setOpenSourcesMap] = useState<Record<string, boolean>>({});
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const bottomEndRef = useRef<HTMLDivElement | null>(null);

  // Detect mobile viewport for concise placeholder selection
  useEffect(() => {
    const checkViewport = () => {
      setIsMobile(window.innerWidth < 640);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

  // Rolling placeholder every 3.5 seconds; pauses immediately when input is focused or has text
  useEffect(() => {
    if (isFocused || query.length > 0 || conversation.length > 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setRollingIndex((prev) => (prev + 1) % RECOMMENDED_QUESTIONS.length);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [isFocused, query, conversation.length]);

  // Auto-scroll to latest turn when a new question is appended
  useEffect(() => {
    if (conversation.length > 0) {
      bottomEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [conversation.length]);

  const currentRollingItem = RECOMMENDED_QUESTIONS[rollingIndex] || RECOMMENDED_QUESTIONS[0];
  const currentPlaceholder = isMobile
    ? currentRollingItem.shortQuestion
    : currentRollingItem.question;

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const targetQuery = query.trim() || (!isFocused ? currentRollingItem.question : '');
    if (!targetQuery) return;
    onExecuteQuery(targetQuery);
    onQueryChange('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (query.trim()) {
        handleSubmit();
      } else if (!query && conversation.length === 0) {
        onExecuteQuery(currentRollingItem.question);
      }
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onQueryChange(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
  };

  const toggleSources = (turnId: string) => {
    setOpenSourcesMap((prev) => ({ ...prev, [turnId]: !prev[turnId] }));
  };

  // ============================================================================
  // 1. INITIAL EMPTY STATE: Minimalist ChatGPT-style screen (Zero stats/cards/charts)
  // ============================================================================
  if (conversation.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center px-4 pb-16 min-h-[calc(100vh-3.5rem)] bg-[#FFFFFF]">
        <div className="w-full max-w-[760px] mx-auto flex flex-col items-center">
          <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-tight text-[#171717] mb-7 text-center">
            무엇이 궁금하신가요?
          </h1>

          <form onSubmit={handleSubmit} className="w-full">
            <div className="relative w-full rounded-[26px] bg-[#F4F4F4] border border-[#E5E5E5] focus-within:border-[#737373] focus-within:bg-[#FFFFFF] transition-colors px-5 pt-4 pb-14">
              <textarea
                ref={textareaRef}
                rows={1}
                value={query}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                onChange={handleTextareaChange}
                onKeyDown={handleKeyDown}
                placeholder="대통령의 발언과 정책에 대해 질문해 보세요"
                aria-label="대통령 발언 및 정책 질문 입력"
                className="w-full resize-none bg-transparent text-[16px] leading-relaxed text-[#171717] placeholder:text-[#737373] focus:outline-none max-h-40 overflow-y-auto"
              />

              <button
                type="submit"
                aria-label="질문 전송"
                onClick={(e) => {
                  e.preventDefault();
                  if (query.trim()) {
                    handleSubmit();
                  } else {
                    onExecuteQuery(currentRollingItem.question);
                  }
                }}
                className={`absolute right-3.5 bottom-3 w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                  query.trim()
                    ? 'bg-[#171717] text-[#FFFFFF] hover:bg-neutral-800'
                    : 'bg-[#171717] text-[#FFFFFF] opacity-85 hover:opacity-100'
                }`}
              >
                <ArrowUp className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
          </form>

          {/* Single-line Rolling Suggested Question Below Search Box */}
          <div className="mt-4 w-full flex items-center justify-center">
            <button
              type="button"
              onClick={() => onExecuteQuery(currentRollingItem.question)}
              className="group inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-sm text-[#737373] hover:text-[#171717] hover:bg-[#F4F4F4] transition-colors max-w-full"
            >
              <span className="text-xs font-medium text-[#737373] group-hover:text-[#171717] shrink-0">
                예상 질문
              </span>
              <span className="text-[#E5E5E5]">|</span>
              <span className="truncate text-[#171717] font-medium">
                {currentPlaceholder}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 2. CONVERSATIONAL SEARCH RESULT VIEW: Stream of turns + fixed bottom input
  // ============================================================================
  return (
    <div className="flex-1 flex flex-col min-h-[calc(100vh-3.5rem)] bg-[#FFFFFF]">
      {/* Scrollable Conversation Area */}
      <div className="flex-1 w-full max-w-[760px] mx-auto px-4 pt-6 pb-36 space-y-12">
        {conversation.map((turn, turnIdx) => {
          const { answer } = turn;
          const isSourcesOpen = !!openSourcesMap[turn.id];
          const hasRelatedExploration =
            answer.followupPolicies.length > 0 ||
            answer.temporalEvolution.length > 1 ||
            answer.linkedStats.length > 0;

          return (
            <div
              key={turn.id}
              className={`space-y-7 ${
                turnIdx > 0 ? 'pt-10 border-t border-[#E5E5E5]' : ''
              }`}
            >
              {turnIdx > 0 && (
                <div className="text-xs text-[#737373]">
                  독립 검색 결과 #{turnIdx + 1} (각 질문은 취임 이후 공개 발언 원문에서 독립적으로 검색됩니다)
                </div>
              )}

              {/* ① 사용자의 질문 — 우측 정렬된 옅은 회색 말풍선 (#F4F4F4) */}
              <div className="flex justify-end">
                <div className="max-w-[85%] sm:max-w-[78%] rounded-2xl bg-[#F4F4F4] px-4 py-3 text-[15px] sm:text-[16px] text-[#171717] leading-relaxed break-words">
                  {turn.query}
                </div>
              </div>

              {/* 데이터저널리즘 답변 본문 */}
              <div className="space-y-8 text-[#171717]">
                {/* ② 핵심 답변 — 확인된 정책 메시지를 가독성 높은 문단으로 표시 */}
                <section className="space-y-3">
                  <div className="text-xs font-medium text-[#737373]">
                    확인된 정책 메시지 · {answer.matchedCategories.join(' · ')}
                  </div>
                  {answer.isLowConfidence && (
                    <p className="text-sm text-[#737373] bg-[#F9F9F9] p-3.5 rounded-xl border border-[#E5E5E5]">
                      입력하신 질문과 직접 일치하는 대통령 공개 발언이 충분하지 않습니다. 원문에 없는 내용을 추정하여 생성하지 않으며, 가장 가까운 관련 발언을 아래에 표시합니다.
                    </p>
                  )}
                  <div className="space-y-3 text-[15px] sm:text-[16px] leading-[1.75] text-[#171717]">
                    {answer.confirmedMessages.map((msg, idx) => (
                      <p key={msg.citationId} className="leading-[1.75]">
                        {msg.summary}{' '}
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDocument(msg.docId, answer.expandedTerms[0])
                          }
                          className="inline-flex items-center gap-1 text-xs text-[#737373] hover:text-[#171717] underline underline-offset-2 ml-1"
                        >
                          [{idx + 1} {msg.date}]
                        </button>
                      </p>
                    ))}
                  </div>
                </section>

                {/* ③ 주요 발언 — 실제 발언 원문, 발언 날짜, 발언 장소, 전문 확인 연결 */}
                {answer.coreQuotes.length > 0 && (
                  <section className="space-y-3.5">
                    <h3 className="text-sm font-semibold text-[#171717]">
                      주요 발언 원문
                    </h3>
                    <div className="space-y-3">
                      {answer.coreQuotes
                        .slice(0, 4)
                        .sort((a, b) => b.date.localeCompare(a.date))
                        .map((q) => (
                        <article
                          key={q.paragraphId}
                          className="pl-4 border-l-2 border-[#171717] py-1 space-y-1.5"
                        >
                          <p className="text-[15px] leading-relaxed text-[#171717]">
                            “{q.quote}”
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#737373]">
                            <span className="font-medium text-[#171717]">
                              {q.date}
                            </span>
                            <span>·</span>
                            <span>{q.event}</span>
                            <span>·</span>
                            <span>{q.location}</span>
                            <span>·</span>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenDocument(q.docId, answer.expandedTerms[0])
                              }
                              className="text-[#171717] underline underline-offset-2 hover:opacity-75 font-medium"
                            >
                              전문 보기
                            </button>
                            <a
                              href={q.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 hover:text-[#171717] underline underline-offset-2"
                            >
                              <span>출처({q.sourceOrg.split(' ')[0]})</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                )}

                {/* ④ 관련 정책 탐색 — 연관된 정책 이행 현황, 발언 변화, 관련 통계가 있을 때만 표시 */}
                {hasRelatedExploration && (
                  <section className="space-y-4 pt-2 border-t border-[#E5E5E5]">
                    <h3 className="text-sm font-semibold text-[#171717]">
                      관련 정책 탐색
                    </h3>

                    {/* 4-A. 정책 이행 현황 (TRACKER 연동) */}
                    {answer.followupPolicies.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs text-[#737373]">정책 이행 현황</div>
                        <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5]">
                          {answer.followupPolicies.slice(0, 2).map((tp) => (
                            <div
                              key={tp.policy_id}
                              className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                            >
                              <div className="space-y-0.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onNavigateView('TRACKER', tp.policy_id)
                                  }
                                  className="font-medium text-[#171717] hover:underline text-left"
                                >
                                  {tp.title}
                                </button>
                                <div className="text-xs text-[#737373]">
                                  소관: {tp.ministries.join(', ')} · 최초 지시{' '}
                                  {tp.first_directive_date}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigateView('TRACKER', tp.policy_id)
                                }
                                className="self-start sm:self-center shrink-0 px-2.5 py-1 rounded-full bg-[#F4F4F4] text-xs font-medium text-[#171717] hover:bg-[#E5E5E5]"
                              >
                                {tp.current_stage} →
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 4-B. 발언의 시간순 변화 (TIMELINE 연동) */}
                    {answer.temporalEvolution.length > 1 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs text-[#737373]">
                          <span>시기별 발언 흐름</span>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigateView(
                                'TIMELINE',
                                answer.matchedCategories[0]
                              )
                            }
                            className="underline hover:text-[#171717]"
                          >
                            발언 타임라인 전체 보기 →
                          </button>
                        </div>
                        <div className="space-y-2 pl-3 border-l border-[#E5E5E5]">
                          {answer.temporalEvolution.slice(0, 3).map((ev) => (
                            <div
                              key={`${ev.docId}-${ev.date}`}
                              className="text-xs sm:text-sm"
                            >
                              <span className="font-medium text-[#171717] mr-2">
                                {ev.date}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenDocument(
                                    ev.docId,
                                    answer.expandedTerms[0]
                                  )
                                }
                                className="text-[#737373] hover:text-[#171717] hover:underline text-left"
                              >
                                {ev.excerpt}
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 4-C. 공식 통계 참고 (한국은행 ECOS / 통계청 KOSIS) */}
                    {answer.linkedStats.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs text-[#737373]">관련 공식 통계</div>
                        {answer.linkedStats.slice(0, 2).map((st) => {
                          const latest =
                            st.official_series[st.official_series.length - 1];
                          return (
                            <div
                              key={st.stat_id}
                              className="text-xs text-[#737373] flex flex-wrap items-center justify-between gap-2 py-1"
                            >
                              <span>
                                <strong className="text-[#171717]">
                                  {st.indicator_name}
                                </strong>
                                {latest
                                  ? ` — ${latest.period} 기준 ${latest.value} (${
                                      latest.unit || st.unit
                                    })`
                                  : ''}
                              </span>
                              <a
                                href={st.source_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline hover:text-[#171717]"
                              >
                                {st.source_org.split(' ')[0]} ↗
                              </a>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                {/* 접이식 전체 근거 자료 (Section 5: 답변 하단 접이식 출처 목록) */}
                <section className="pt-1">
                  <button
                    type="button"
                    onClick={() => toggleSources(turn.id)}
                    className="inline-flex items-center gap-1.5 text-xs text-[#737373] hover:text-[#171717] py-1"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>검색 근거 원문 {answer.allSources.length}건 확인</span>
                    {isSourcesOpen ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {isSourcesOpen && (
                    <div className="mt-2 p-3.5 rounded-xl bg-[#F9F9F9] border border-[#E5E5E5] divide-y divide-[#E5E5E5] text-xs">
                      {[...answer.allSources]
                        .sort((a, b) => b.date.localeCompare(a.date))
                        .map((src, idx) => (
                        <div
                          key={src.docId}
                          className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onOpenDocument(src.docId, answer.expandedTerms[0])
                            }
                            className="text-left text-[#171717] hover:underline truncate"
                          >
                            [{idx + 1}] {src.date} · {src.title}
                          </button>
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#737373] hover:text-[#171717] shrink-0 underline"
                          >
                            원문 ↗
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* ⑤ 후속 질문 — 검색 결과와 관련된 후속 질문 2~3개 간결하게 제안 */}
                {answer.relatedQuestions.length > 0 && (
                  <section className="space-y-2 pt-1">
                    <div className="text-xs text-[#737373]">이어서 질문하기</div>
                    <div className="flex flex-col items-start gap-1.5">
                      {answer.relatedQuestions.slice(0, 3).map((rq) => (
                        <button
                          key={rq}
                          type="button"
                          onClick={() => onExecuteQuery(rq)}
                          className="text-left text-sm text-[#171717] hover:bg-[#F4F4F4] px-3.5 py-2 rounded-xl border border-[#E5E5E5] transition-colors"
                        >
                          {rq}
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </div>
          );
        })}
        <div ref={bottomEndRef} />
      </div>

      {/* Fixed Bottom Prompt Input Bar (Section 4 & Section 6) */}
      <div className="sticky bottom-0 z-20 bg-[#FFFFFF]/95 backdrop-blur border-t border-[#E5E5E5] px-4 py-3">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-[760px] mx-auto"
        >
          <div className="relative flex items-end rounded-[24px] bg-[#F4F4F4] border border-[#E5E5E5] focus-within:border-[#737373] focus-within:bg-[#FFFFFF] transition-colors pl-4 pr-12 py-2.5">
            <textarea
              rows={1}
              value={query}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              onChange={handleTextareaChange}
              onKeyDown={handleKeyDown}
              placeholder="추가 질문을 입력하세요..."
              aria-label="추가 질문 입력"
              className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-[#171717] placeholder:text-[#737373] focus:outline-none max-h-32 overflow-y-auto"
            />
            <button
              type="submit"
              disabled={!query.trim()}
              aria-label="질문 전송"
              className="absolute right-2.5 bottom-2 w-8 h-8 rounded-full bg-[#171717] text-[#FFFFFF] flex items-center justify-center disabled:opacity-30 hover:bg-neutral-800 transition-opacity"
            >
              <ArrowUp className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
