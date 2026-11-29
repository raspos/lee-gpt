/**
 * 스트리밍 진행 관리: 타이머 하나로 단위를 하나씩 드러낸다.
 * 정지·전체 보기·언마운트·답변 교체 시 타이머를 정리한다. 모션 감소 설정이면 즉시 전체 표시.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StreamUnit } from '../engine/streamPlan';

export type StreamStatus = 'idle' | 'streaming' | 'done' | 'stopped';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useStreamingResponse(units: StreamUnit[] | null, key: string, instant: boolean) {
  const [shown, setShown] = useState(0);
  const [status, setStatus] = useState<StreamStatus>('idle');
  const timer = useRef<number | null>(null);
  const shownRef = useRef(0);

  const clear = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => {
    clear();
    if (!units) {
      setShown(0);
      shownRef.current = 0;
      setStatus('idle');
      return;
    }
    if (instant || prefersReducedMotion() || units.length === 0) {
      setShown(units.length);
      shownRef.current = units.length;
      setStatus('done');
      return;
    }
    shownRef.current = 0;
    setShown(0);
    setStatus('streaming');
    const step = () => {
      const next = shownRef.current + 1;
      shownRef.current = next;
      setShown(next);
      if (next >= units.length) {
        timer.current = null;
        setStatus('done');
        return;
      }
      timer.current = window.setTimeout(step, units[next].delay);
    };
    timer.current = window.setTimeout(step, units[0].delay);
    return clear;
    // key가 바뀌면(다시 검색) 처음부터 다시 출력
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, key, instant]);

  const stop = useCallback(() => {
    clear();
    setStatus((s) => (s === 'streaming' ? 'stopped' : s));
  }, []);

  const finish = useCallback(() => {
    clear();
    if (units) {
      shownRef.current = units.length;
      setShown(units.length);
    }
    setStatus('done');
  }, [units]);

  return { shown, status, stop, finish };
}
