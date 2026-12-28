import React, { useEffect, useState } from 'react';
import { ROLLING_TOPICS } from '../../engine/topicCatalog';
import { prefersReducedMotion } from '../../hooks/useStreamingResponse';
import { PromptComposer } from '../chat/PromptComposer';

interface TopicHomeProps {
  referenceDate?: string;
  input: string;
  onChangeInput: (v: string) => void;
  onSubmitInput: (raw: string) => void;
  onOpenTopic: (slug: string) => void;
  onNavigateData: () => void;
  officialOnly?: boolean;
}

export const TopicHome: React.FC<TopicHomeProps> = ({
  referenceDate,
  input,
  onChangeInput,
  onSubmitInput,
  onOpenTopic,
  onNavigateData,
  officialOnly,
}) => {
  const GROUP_SIZE = 3;
  const groupCount = Math.max(1, Math.ceil(ROLLING_TOPICS.length / GROUP_SIZE));

  const [focused, setFocused] = useState(false);
  const [rollIdx, setRollIdx] = useState(0);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const [hoverRoll, setHoverRoll] = useState(false);

  const paused = focused || input.length > 0 || hoverRoll;

  useEffect(() => {
    if (paused || groupCount <= 1) return;
    const reduced = prefersReducedMotion();
    let swapTimer: number | undefined;
    const timer = window.setInterval(() => {
      if (reduced) {
        setRollIdx((i) => (i + 1) % groupCount);
        return;
      }
      setPhase('out');
      swapTimer = window.setTimeout(() => {
        setRollIdx((i) => (i + 1) % groupCount);
        setPhase('in');
      }, 200);
    }, 3000);
    return () => {
      window.clearInterval(timer);
      if (swapTimer) window.clearTimeout(swapTimer);
      setPhase('in');
    };
  }, [paused, groupCount]);

  const activeGroup = rollIdx % groupCount;
  const visibleTopics = ROLLING_TOPICS.slice(activeGroup * GROUP_SIZE, activeGroup * GROUP_SIZE + GROUP_SIZE);

  return (
    <main className="flex-1 overflow-y-auto flex flex-col bg-white text-[#171717]">
      <div className="flex-1 flex flex-col items-center justify-center px-4 pb-[10vh]">
        <div className="w-full max-w-[720px] flex flex-col items-center">
          <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-tight text-center leading-[1.3] mb-3">
            대통령의 말, 일관성을 추적합니다.
          </h1>
          <p className="text-center text-[13px] leading-6 text-[#626262] mb-6 text-balance">
            {referenceDate ? '2025.06.04 ~ ' + referenceDate.replace(/-/g, '.') : '2025년 6월 4일 취임 이후'} · 공식 발언록, 브리핑, SNS와 뉴스
            <br />
            <a className="underline underline-offset-2" href={officialOnly ? '#words?source=official' : '#words'}>단어 빈도와 맥락</a>
            {' · '}<a className="underline underline-offset-2" href="#tracker">정책 이행 과정</a>
          </p>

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

          <div
            className="mt-4 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1.5 w-full max-w-full"
            role="group"
            aria-label="추천 주제"
            onMouseEnter={() => setHoverRoll(true)}
            onMouseLeave={() => setHoverRoll(false)}
            onFocus={() => setHoverRoll(true)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setHoverRoll(false);
              }
            }}
          >
            <span className="shrink-0 text-[12px] text-[#9A9A9A] px-1">추천 주제</span>
            <div
              className={`flex flex-wrap items-center justify-center gap-1.5 transition-all duration-200 ${
                phase === 'in' ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'
              }`}
            >
              {visibleTopics.map((topic) => (
                <button
                  key={topic.slug}
                  type="button"
                  data-rolling-topic={topic.slug}
                  onClick={() => onOpenTopic(topic.slug)}
                  className="px-3 py-1 rounded-full text-[13px] text-[#6B6B6B] bg-[#F7F7F7] hover:bg-[#ECECEC] hover:text-[#171717] transition-colors whitespace-nowrap"
                >
                  {topic.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <footer
        className="px-4 pb-4 text-center text-[12px] text-[#8A8A8A]"
        style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}
      >
        <a
          href="https://databrew.co.kr/"
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-[#171717]"
        >
          DataBrew
        </a>
        의 독립 데이터저널리즘 프로젝트 · 대통령실 공식 서비스가 아닙니다 ·{' '}
        <button type="button" onClick={onNavigateData} className="underline underline-offset-2 hover:text-[#171717]">
          데이터 및 방법론
        </button>
      </footer>
    </main>
  );
};
