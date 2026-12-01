import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { CORE_TOPICS, ROLLING_TOPICS } from '../../engine/topicCatalog';
import type { TopicReportIndex } from '../../engine/topicAnalysis';
import { prefersReducedMotion } from '../../hooks/useStreamingResponse';
import { PromptComposer } from '../chat/PromptComposer';
import { QuestionHelper } from '../chat/QuestionHelper';

interface TopicHomeProps {
  input: string;
  onChangeInput: (v: string) => void;
  onSubmitInput: (raw: string) => void;
  onOpenTopic: (slug: string) => void;
  onNavigateData: () => void;
  topicIndex: TopicReportIndex | null;
  aiMode: boolean;
  aiChecking: boolean;
  onToggleAi: () => void;
}

export const TopicHome: React.FC<TopicHomeProps> = ({
  input,
  onChangeInput,
  onSubmitInput,
  onOpenTopic,
  onNavigateData,
  topicIndex,
  aiMode,
  aiChecking,
  onToggleAi,
}) => {
  const [focused, setFocused] = useState(false);
  const [rollIdx, setRollIdx] = useState(0);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const [hoverRoll, setHoverRoll] = useState(false);

  const paused = focused || input.length > 0 || hoverRoll;

  useEffect(() => {
    if (paused) return;
    const reduced = prefersReducedMotion();
    let swapTimer: number | undefined;
    const timer = window.setInterval(() => {
      if (reduced) {
        setRollIdx((i) => (i + 1) % ROLLING_TOPICS.length);
        return;
      }
      setPhase('out');
      swapTimer = window.setTimeout(() => {
        setRollIdx((i) => (i + 1) % ROLLING_TOPICS.length);
        setPhase('in');
      }, 200);
    }, 3000);
    return () => {
      window.clearInterval(timer);
      if (swapTimer) window.clearTimeout(swapTimer);
      setPhase('in');
    };
  }, [paused]);

  const currentRoll = ROLLING_TOPICS[rollIdx % ROLLING_TOPICS.length];

  return (
    <main className="flex-1 overflow-y-auto flex flex-col bg-white text-[#171717]">
      {/* 상단 검색 히어로 (ChatGPT 미니멀 검색 + 저널리즘 아이덴티티) */}
      <section className="px-4 sm:px-6 pt-12 sm:pt-20 pb-12 sm:pb-16 flex flex-col items-center">
        <div className="w-full max-w-[760px] flex flex-col items-center">
          <div className="text-[12px] font-medium tracking-wide text-[#737373] mb-3">
            판단보다 기록, 주장보다 근거
          </div>
          <h1 className="text-[28px] sm:text-[38px] font-bold tracking-tight text-center leading-[1.24] mb-7">
            대통령의 말, 일관성을 추적합니다.
          </h1>

          <div className="w-full">
            <PromptComposer
              value={input}
              onChange={onChangeInput}
              onSubmit={onSubmitInput}
              onStop={() => {}}
              busy={false}
              placeholder="궁금한 주제를 입력하세요."
              onFocusChange={setFocused}
            />
          </div>

          {/* 추천 주제 롤링 (1줄) */}
          <div className="mt-4 flex justify-center w-full">
            <button
              type="button"
              onClick={() => onOpenTopic(currentRoll.slug)}
              onMouseEnter={() => setHoverRoll(true)}
              onMouseLeave={() => setHoverRoll(false)}
              onFocus={() => setHoverRoll(true)}
              onBlur={() => setHoverRoll(false)}
              aria-label={`추천 주제: ${currentRoll.prompt}`}
              className="inline-flex items-center gap-2 max-w-full px-3.5 py-1.5 rounded-full text-[13.5px] text-[#737373] hover:bg-[#F4F4F4] hover:text-[#171717] transition-colors"
            >
              <span className="shrink-0 text-[12px] text-[#9A9A9A]">추천 주제</span>
              <span className="text-[#D4D4D4]">|</span>
              <span
                className={`truncate transition-all duration-300 ${
                  phase === 'in' ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'
                }`}
              >
                {currentRoll.prompt}
              </span>
            </button>
          </div>

          {/* 추천 주제 12개 빠른 선택 */}
          <div className="mt-5 flex flex-wrap justify-center gap-1.5 sm:gap-2">
            {CORE_TOPICS.map((t) => (
              <button
                key={t.slug}
                type="button"
                onClick={() => onOpenTopic(t.slug)}
                className="px-3.5 py-1.5 rounded-full bg-[#F5F5F5] text-[13px] font-medium text-[#262626] hover:bg-[#171717] hover:text-white transition-colors"
              >
                {t.shortLabel}
              </button>
            ))}
          </div>

          {/* 주제 탐색 도우미 & AI ON/OFF */}
          <div className="mt-4 flex justify-center items-center gap-2">
            <QuestionHelper onPick={onChangeInput} />
            <button
              type="button"
              onClick={onToggleAi}
              disabled={aiChecking}
              aria-pressed={aiMode}
              className={`rounded-full border px-3 py-1.5 text-xs disabled:opacity-50 ${
                aiMode
                  ? 'bg-[#171717] text-white border-[#171717]'
                  : 'text-[#525252] border-[#E5E5E5] hover:bg-[#F4F4F4]'
              }`}
              title="AI ON: 추가 질문과 새 주제 심층 분석에 OpenAI API를 연결합니다. 사전 생성된 주요 주제는 AI OFF에서도 볼 수 있습니다."
            >
              {aiChecking ? 'AI 서버 연결 중…' : aiMode ? 'AI ON' : 'AI OFF'}
            </button>
          </div>
        </div>
      </section>

      {/* 주요 주제별 분석 인덱스 (FT/Reuters 스타일 에디토리얼 그리드) */}
      <section className="w-full max-w-[1040px] mx-auto px-4 sm:px-6 pb-16">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#171717] mb-6">
          <h2 className="text-[16px] font-bold tracking-tight">주요 주제별 5대 분석</h2>
          <span className="text-[12px] text-[#737373]">
            취임 이후 공개 발언 원문 기반{topicIndex?.updatedAt ? ` · ${topicIndex.updatedAt.replace(/-/g, '.')} 기준` : ''}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-7">
          {CORE_TOPICS.map((def) => {
            const pre = topicIndex?.topics?.[def.slug];
            return (
              <button
                key={def.slug}
                type="button"
                onClick={() => onOpenTopic(def.slug)}
                className="group text-left pt-4 border-t border-[#E5E5E5] hover:border-[#171717] transition-colors flex flex-col justify-between space-y-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11.5px] text-[#737373]">
                    <span>{def.category}</span>
                    {pre && (
                      <span className="font-mono text-[#525252]">
                        발언 {pre.stats.remarkCount}건
                      </span>
                    )}
                  </div>
                  <div className="text-[19px] font-bold tracking-tight text-[#171717] group-hover:underline underline-offset-4">
                    {def.title}
                  </div>
                  <p className="text-[13.5px] text-[#404040] leading-[1.6] line-clamp-2">
                    {pre ? pre.cardHeadline : def.description}
                  </p>
                </div>
                <div className="flex items-center justify-between text-[12px] text-[#737373] pt-1">
                  <span className="font-mono">
                    {pre && pre.stats.firstDate
                      ? `${pre.stats.firstDate.slice(0, 7).replace('-', '.')}~${pre.stats.latestDate.slice(0, 7).replace('-', '.')}`
                      : '원문 검증 분석'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#171717] font-medium opacity-70 group-hover:opacity-100">
                    분석 보기 <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 독립 데이터저널리즘 푸터 */}
      <footer
        className="mt-auto px-4 pb-6 pt-4 border-t border-[#F0F0F0] text-center text-[12px] text-[#8A8A8A]"
        style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}
      >
        <a
          href="https://raspos.github.io/databrew/"
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-[#171717]"
        >
          DataBrew
        </a>
        의 독립 데이터저널리즘 프로젝트이며 이재명 대통령 또는 대통령실 공식 서비스가 아닙니다 ·{' '}
        <button type="button" onClick={onNavigateData} className="underline underline-offset-2 hover:text-[#171717]">
          데이터 및 방법론
        </button>
      </footer>
    </main>
  );
};
