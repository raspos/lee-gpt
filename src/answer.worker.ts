/**
 * 답변 엔진 웹 워커: 대용량 검색 코퍼스를 메인 화면과 분리해 불러오고 질문을 처리한다.
 */
import { createEngine, Engine, type EngineData } from './engine';
import type { ConversationContextState } from './engine/types';

let engine: Engine | null = null;
let officialEngine: Engine | undefined;
let data: EngineData;
const searchEngine = (officialOnly = false) => officialOnly
  ? (officialEngine ??= createEngine({ ...data, officialOnly: true }))
  : engine!;
let initError = '';
const execQueue: (() => void)[] = [];
const queue: { id: string; query: string; prev: ConversationContextState | null; analysisQuestion?:string; officialOnly?: boolean }[] = [];

function answer(id: string, query: string, prev: ConversationContextState | null, analysisQuestion?:string, officialOnly?: boolean) {
  if (!engine) return;
  self.postMessage({ type: 'ANSWER_STARTED', id });
  try {
    const index = searchEngine(officialOnly);
    const result = analysisQuestion===undefined?index.answer(query,prev):index.analyze(analysisQuestion,query,prev);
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
        const r = await fetch(`${base}data/${file}?v=${version}`, { cache: 'no-cache' });
        if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
        return r.json();
      };
      const [corpus, tracker, stats] = await Promise.all([
        get('search_corpus.json'),
        get('tracker_lookup.json'),
        get('stats_verification.json'),
      ]);
      data = { paragraphs: corpus.paragraphs || [], trackers: tracker.policies || [], stats: stats.indicators || [] };
      engine = createEngine(data);
      self.postMessage({ type: 'READY', minDate: engine.index.minDate, maxDate: engine.index.maxDate, evidence: engine.index.evidence.length });
      while (queue.length) {
        const q = queue.shift()!;
        answer(q.id,q.query,q.prev,q.analysisQuestion,q.officialOnly);
      }
      while (execQueue.length) execQueue.shift()!();
    } catch (err) {
      initError = String(err);
      self.postMessage({ type: 'INIT_ERROR', message: initError });
      while (queue.length) {
        const q = queue.shift()!;
        self.postMessage({ type: 'ERROR', id: q.id, message: initError });
      }
    }
  } else if (type === 'EXEC') {
    const { id, question, plan, prev } = e.data;
    const run = () => {
      try {
        self.postMessage({ type: 'ANSWER', id, result: searchEngine(e.data.officialOnly).execute(question, plan, prev || null) });
      } catch (err) {
        self.postMessage({ type: 'ERROR', id, message: String(err) });
      }
    };
    if (engine) run();
    else if (initError) self.postMessage({ type: 'ERROR', id, message: initError });
    else execQueue.push(run);
  } else if (type === 'TOPIC') {
    const { id, slugOrQuery } = e.data;
    const run = () => {
      try {
        self.postMessage({ type: 'TOPIC_REPORT', id, result: engine!.topicReport(slugOrQuery) });
      } catch (err) {
        self.postMessage({ type: 'ERROR', id, message: String(err) });
      }
    };
    if (engine) run();
    else if (initError) self.postMessage({ type: 'ERROR', id, message: initError });
    else execQueue.push(run);
  } else if (type === 'ASK') {
    const { id, query, prev, analysisQuestion, officialOnly } = e.data;
    if (engine) answer(id,query,prev||null,analysisQuestion,officialOnly);
    else if (initError) self.postMessage({ type: 'ERROR', id, message: initError });
    else queue.push({id,query,prev:prev||null,analysisQuestion,officialOnly});
  }
};
