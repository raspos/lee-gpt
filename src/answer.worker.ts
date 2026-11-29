/**
 * 답변 엔진 웹 워커: 대용량 검색 코퍼스를 메인 화면과 분리해 불러오고 질문을 처리한다.
 */
import { createEngine, Engine } from './engine';
import type { ConversationContextState } from './engine/types';

let engine: Engine | null = null;
let initError = '';
const queue: { id: string; query: string; prev: ConversationContextState | null; analysisQuestion?:string }[] = [];

function answer(id: string, query: string, prev: ConversationContextState | null, analysisQuestion?:string) {
  if (!engine) return;
  try {
    const result = analysisQuestion===undefined?engine.answer(query,prev):engine.analyze(analysisQuestion,query,prev);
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
      const get = async (file: string) => {
        const r = await fetch(`${base}data/${file}?v=${version}`);
        if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
        return r.json();
      };
      const [corpus, tracker, stats] = await Promise.all([
        get('search_corpus.json'),
        get('tracker.json'),
        get('stats_verification.json'),
      ]);
      engine = createEngine({ paragraphs: corpus.paragraphs || [], trackers: tracker.policies || [], stats: stats.indicators || [] });
      self.postMessage({ type: 'READY', maxDate: engine.index.maxDate, evidence: engine.index.evidence.length });
      while (queue.length) {
        const q = queue.shift()!;
        answer(q.id,q.query,q.prev,q.analysisQuestion);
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
    const { id, query, prev, analysisQuestion } = e.data;
    if (engine) answer(id,query,prev||null,analysisQuestion);
    else if (initError) self.postMessage({ type: 'ERROR', id, message: initError });
    else queue.push({id,query,prev:prev||null,analysisQuestion});
  }
};
