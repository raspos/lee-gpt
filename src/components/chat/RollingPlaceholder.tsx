import React, { useEffect, useMemo, useState } from 'react';
import { SUGGESTED_QUESTIONS, shortSuggestions } from '../../engine/suggestedQuestions';
import { prefersReducedMotion } from '../../hooks/useStreamingResponse';

interface Props {
  active: boolean;
  focused: boolean;
  staticText: string;
  onCurrent: (q: string) => void;
}

/** 입력창 안에서 예상 질문을 하나씩 바꿔 보여준다. 포커스·입력 중에는 멈춘다. */
export const RollingPlaceholder: React.FC<Props> = ({ active, focused, staticText, onCurrent }) => {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  const list = useMemo(() => {
    const base = narrow ? shortSuggestions() : SUGGESTED_QUESTIONS;
    // 분야가 고르게 섞이도록 시작점을 날짜로 바꾼다
    const offset = new Date().getDate() % base.length;
    return [...base.slice(offset), ...base.slice(0, offset)].map((s) => s.q);
  }, [narrow]);
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<'in' | 'out'>('in');

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    onCurrent(list[idx % list.length]);
  }, [idx, list, onCurrent]);

  useEffect(() => {
    if (!active) return;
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
      }, 260);
    }, 3600);
    return () => {
      window.clearInterval(t);
      if (t2) window.clearTimeout(t2);
      setPhase('in');
    };
  }, [active, list.length]);

  return (
    <div className="pointer-events-none absolute left-5 right-14 top-3.5 text-[16px] leading-[1.6] text-[#9A9A9A] truncate" aria-hidden="true">
      <span className={`inline-block transition-all duration-300 ${phase === 'in' ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'}`}>
        {focused ? staticText : list[idx % list.length]}
      </span>
    </div>
  );
};
