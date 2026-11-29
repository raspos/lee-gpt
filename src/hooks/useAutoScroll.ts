/**
 * 출력 중 최신 문단을 따라 스크롤. 사용자가 위로 올리면 따라가기를 멈추고 '아래로' 버튼을 보인다.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export function useAutoScroll(dep: unknown) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [follow, setFollow] = useState(true);
  const [atBottom, setAtBottom] = useState(true);
  const programmatic = useRef(false);

  const onScroll = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const bottom = dist < 48;
    setAtBottom(bottom);
    if (programmatic.current) return;
    setFollow(bottom);
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = ref.current;
    if (!el) return;
    programmatic.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    window.setTimeout(() => (programmatic.current = false), smooth ? 400 : 50);
    setFollow(true);
  }, []);

  useEffect(() => {
    if (follow) {
      const el = ref.current;
      if (!el) return;
      programmatic.current = true;
      el.scrollTop = el.scrollHeight;
      const t = window.setTimeout(() => (programmatic.current = false), 60);
      return () => window.clearTimeout(t);
    }
  }, [dep, follow]);

  return { ref, onScroll, atBottom, follow, setFollow, scrollToBottom };
}
