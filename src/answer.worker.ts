/**
 * 답변 엔진 웹 워커: 대용량 검색 코퍼스를 메인 화면과 분리해 불러오고 질문을 처리한다.
 */
import { createEngine, Engine } from './engine';
import type { ConversationContextState } from './engine/types';

let engine: Engine | null = null;
let initError = '';
const queue: { id: string; query: string; prev: ConversationContextState | null }[] = [];

function answer(id: string, query: string, prev: ConversationContextState | null) {
  if (!engine) return;
  try {
    const result = engine.answer(query, prev);
    self.postMessage({ type: 'ANSWER', id, result });
  } catch (e) {
    self.postMessage({ type: 'ERROR', id, message: String(e) });
  }
}

self.onmessage = async (e: MessageEvent) => {
  const { type } = e.data;
  if (type === 'INIT') {
    const { base, version } = e.data as { base: string; version: string };
    try {
      const [corpus, tracker, stats] = await Promise.all([
        fetch(`${base}data/search_corpus.json?v=${version}`).then((r) => r.json()),
        fetch(`${base}data/tracker.json?v=${version}`).then((r) => r.json()),
        fetch(`${base}data/stats_verification.json?v=${version}`).then((r) => r.json()),
      ]);
      engine = createEngine({ paragraphs: corpus.paragraphs || [], trackers: tracker.policies || [], stats: stats.indicators || [] });
      self.postMessage({ type: 'READY', maxDate: engine.index.maxDate, evidence: engine.index.evidence.length });
      while (queue.length) {
        const q = queue.shift()!;
        answer(q.id, q.query, q.prev);
      }
    } catch (err) {
      initError = String(err);
      self.postMessage({ type: 'INIT_ERROR', message: initError });
      while (queue.length) {
        const q = queue.shift()!;
        self.postMessage({ type: 'ERROR', id: q.id, message: initError });
      }
    }
  } else if (type === 'ASK') {
    const { id, query, prev } = e.data;
    if (engine) answer(id, query, prev || null);
    else if (initError) self.postMessage({ type: 'ERROR', id, message: initError });
    else queue.push({ id, query, prev: prev || null });
  }
};
