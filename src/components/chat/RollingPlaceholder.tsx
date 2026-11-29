import React, { useEffect, useMemo, useState } from 'react';
import { SUGGESTED_QUESTIONS, shortSuggestions } from '../../engine/suggestedQuestions';
import { prefersReducedMotion } from '../../hooks/useStreamingResponse';

interface Props {
  /** 입력창에 포커스가 있거나 글자가 있으면 멈춘다 */
  paused: boolean;
  onPick: (q: string) => void;
}

/** 입력창 아래에서 예상 질문을 한 줄씩 바꿔 보여준다. 누르면 바로 질문한다. */
export const RollingSuggestion: React.FC<Props> = ({ paused, onPick }) => {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  const list = useMemo(() => {
    const base = narrow ? shortSuggestions() : SUGGESTED_QUESTIONS;
    const feature = base.filter(s => ['데이터 분석','요약·변환','브리핑','관계 분석'].includes(s.category));
    const ordinary = base.filter(s => !feature.includes(s));
    const offset = new Date().getDate() % Math.max(1, ordinary.length);
    const rotated = [...ordinary.slice(offset), ...ordinary.slice(0, offset)];
    return [...feature.flatMap((s,i) => [s, ...rotated.slice(i*2,i*2+2)]), ...rotated.slice(feature.length*2)].map(s => s.q);
  }, [narrow]);
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const [hover, setHover] = useState(false);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (paused || hover) return;
    const reduced = prefersReducedMotion();
    let t2: number | undefined;
    const t = window.setInterval(() => {
      if (reduced) {
        setIdx((i) => (i + 1) % list.length);
        return;
      }
      setPhase('out');
      t2 = window.setTimeout(() => {
        setIdx((i) => (i + 1) % list.length);
        setPhase('in');
      }, 220);
    }, 2500);
    return () => {
      window.clearInterval(t);
      if (t2) window.clearTimeout(t2);
      setPhase('in');
    };
  }, [paused, hover, list.length]);

  const current = list[idx % list.length];
  return (
    <div className="mt-4 flex justify-center">
      <button
        type="button"
        onClick={() => onPick(current)}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        aria-label={`예상 질문: ${current}`}
        className="group inline-flex items-center gap-2 max-w-full px-3.5 py-1.5 rounded-full text-[14px] text-[#737373] hover:bg-[#F4F4F4] hover:text-[#171717] transition-colors"
      >
        <span className="shrink-0 text-[12.5px] text-[#9A9A9A]">예상 질문</span>
        <span className="text-[#D4D4D4]">|</span>
        <span className={`truncate transition-all duration-300 ${phase === 'in' ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'}`}>{current}</span>
      </button>
    </div>
  );
};
