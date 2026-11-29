/**
 * 최근 질문 기록 (localStorage). 대화 하나 = 질문 목록. 클릭하면 같은 질문을 같은 순서로 다시 실행해 복원한다.
 */
import { useCallback, useEffect, useState } from 'react';

export interface ThreadRecord {
  id: string;
  title: string;
  queries: string[];
  updatedAt: string;
}

const KEY = 'lee_gpt_threads_v2';
const LEGACY_KEY = 'lee_gpt_recent_questions_v1';

function load(): ThreadRecord[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((t) => t && Array.isArray(t.queries));
    }
    const legacy = window.localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const items = JSON.parse(legacy);
      if (Array.isArray(items)) {
        return items.slice(0, 30).map((it: { id: string; query: string; timestamp: string }) => ({
          id: it.id,
          title: it.query,
          queries: [it.query],
          updatedAt: it.timestamp,
        }));
      }
    }
  } catch {
    // 저장소 접근 불가 시 기록 없이 동작
  }
  return [];
}

function save(list: ThreadRecord[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, 40)));
  } catch {
    // ignore
  }
}

export function useConversationHistory() {
  const [threads, setThreads] = useState<ThreadRecord[]>([]);
  useEffect(() => setThreads(load()), []);

  const upsert = useCallback((threadId: string, queries: string[]) => {
    if (queries.length === 0) return;
    setThreads((prev) => {
      const rest = prev.filter((t) => t.id !== threadId);
      const next = [{ id: threadId, title: queries[0], queries, updatedAt: new Date().toISOString() }, ...rest];
      save(next);
      return next;
    });
  }, []);

  const remove = useCallback((id: string) => {
    setThreads((prev) => {
      const next = prev.filter((t) => t.id !== id);
      save(next);
      return next;
    });
  }, []);

  const clearAll = useCallback(() => {
    setThreads([]);
    try {
      window.localStorage.removeItem(KEY);
      window.localStorage.removeItem(LEGACY_KEY);
    } catch {
      // ignore
    }
  }, []);

  return { threads, upsert, remove, clearAll };
}
