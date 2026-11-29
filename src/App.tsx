import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, PanelLeft, SquarePen } from 'lucide-react';
import { ArchiveView } from './components/ArchiveView';
import { DataTransparencyView } from './components/DataTransparencyView';
import { SignalView } from './components/SignalView';
import { SpeechDetailModal } from './components/SpeechDetailModal';
import { TimelineView } from './components/TimelineView';
import { TrackerView } from './components/TrackerView';
import { ChatSidebar, ViewId } from './components/chat/ChatSidebar';
import { PromptComposer } from './components/chat/PromptComposer';
import { RollingSuggestion } from './components/chat/RollingPlaceholder';
import { QuestionHelper } from './components/chat/QuestionHelper';
import { AnswerTurn, Turn } from './components/chat/AnswerTurn';
import type { ViewTarget } from './components/chat/AnswerRenderer';
import { useAutoScroll } from './hooks/useAutoScroll';
import { useConversationHistory, ThreadRecord } from './hooks/useConversationHistory';
import type { StreamStatus } from './hooks/useStreamingResponse';
import type { ComposedAnswer, ConversationContextState } from './engine/types';
import { answerCountryQuery, wantsCountryQuery, type CountryDataset } from './engine/countryQuery';
import { aiAvailable, rewriteQuestion, addAiExplanation, aiSubtopics } from './aiClient';
import { isBreakdown, policyRankingOf } from './engine/policyBreakdown';
import { isInterpretationFollowup, isMetricFollowup, isDirectFrequency } from './engine/metricFollowup';
import { isPeriodComparison, comparisonRefinement } from './engine/comparisonContext';
import type { TaxonomyConfig } from './searchEngine';
import {
  DataTransparencyDataset,
  DocumentMeta,
  SignalDataset,
  StatsVerificationDataset,
  TimelinesDataset,
  TrackerDataset,
} from './types';

const DATA_VERSION = '20261130_v15';
const ANSWER_TIMEOUT_MS = 10000;
type AnswerReply = { answer?: ComposedAnswer; error?: string };
type AnswerCache = { answers: Record<string, ComposedAnswer> };
const cacheKey = (q: string) => q.trim().replace(/\s+/g, ' ').replace(/[?？]+$/, '').trim();

function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function setHashSilently(hash: string) {
  const url = `${window.location.pathname}${window.location.search}${hash ? `#${hash}` : ''}`;
  window.history.replaceState(null, '', url);
}

export const App: React.FC = () => {
  const [view, setView] = useState<ViewId>('ASK');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [input, setInput] = useState('');
  const [composerFocused, setComposerFocused] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [threadId, setThreadId] = useState(() => newId('t'));
  const [engineReady, setEngineReady] = useState(false);
  const [aiMode, setAiMode] = useState(false);
  const [aiChecking, setAiChecking] = useState(false);
  const [aiNotice, setAiNotice] = useState('');
  const aiModeRef = useRef(false);
  const toggleAi = async () => {
    if (aiModeRef.current) { aiModeRef.current=false; setAiMode(false); setAiNotice(''); return; }
    setAiChecking(true); setAiNotice('');
    const enabled=await aiAvailable();
    aiModeRef.current=enabled; setAiMode(enabled); setAiChecking(false);
    if (!enabled) setAiNotice('AI 분석을 현재 사용할 수 없어 무료 검색을 유지합니다.');
  };
  const [streamStatus, setStreamStatus] = useState<Record<string, StreamStatus>>({});
  const [progressTick, setProgressTick] = useState(0);
  const { threads, upsert, remove, clearAll } = useConversationHistory();

  const [timelineSlug, setTimelineSlug] = useState('real-estate');
  const [trackerId, setTrackerId] = useState('TRK-2025-001');
  const [archiveFilter, setArchiveFilter] = useState('');
  const [modalDocId, setModalDocId] = useState('');

  const [taxonomy, setTaxonomy] = useState<TaxonomyConfig | null>(null);
  const [documents, setDocuments] = useState<DocumentMeta[]>([]);
  const [signalData, setSignalData] = useState<SignalDataset | null>(null);
  const [timelinesData, setTimelinesData] = useState<TimelinesDataset | null>(null);
  const [trackerData, setTrackerData] = useState<TrackerDataset | null>(null);
  const [statsData, setStatsData] = useState<StatsVerificationDataset | null>(null);
  const [transparencyData, setTransparencyData] = useState<DataTransparencyDataset | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const pending = useRef(new Map<string, (r: { answer?: ComposedAnswer; error?: string }) => void>());
  const controls = useRef(new Map<string, { stop: () => void; finish: () => void }>());
  const turnsRef = useRef<Turn[]>([]);
  turnsRef.current = turns;

  // Static answers load independently of the large search corpus.
  const cacheRef = useRef<Promise<AnswerCache | null> | null>(null);
  const loadAnswerCache = useCallback(() => {
    if (!cacheRef.current) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3000);
      cacheRef.current = fetch(`./data/answer_cache.json?v=${DATA_VERSION}`, { signal: controller.signal, cache: 'no-cache' })
        .then(r => { if (!r.ok) throw new Error('answer cache unavailable'); return r.json() as Promise<AnswerCache>; })
        .then(data => data && typeof data.answers === 'object' && data.answers !== null ? data : null)
        .catch(() => null)
        .finally(() => window.clearTimeout(timer));
    }
    return cacheRef.current;
  }, []);

  const countryRef = useRef<Promise<CountryDataset | null> | null>(null);
  const loadCountryData = useCallback(() => {
    if (!countryRef.current) {
      const c = new AbortController();
      const timer = window.setTimeout(() => c.abort(), 3000);
      countryRef.current = fetch(`./data/country_mentions.json?v=${DATA_VERSION}`, { signal: c.signal, cache: 'no-cache' })
        .then(r => { if (!r.ok) throw new Error('country data unavailable'); return r.json() as Promise<CountryDataset>; })
        .then(d => d?.schema === 1 && d.matches ? d : null).catch(() => null).finally(() => window.clearTimeout(timer));
    }
    return countryRef.current;
  }, []);

  const resetWorker = useCallback((message: string) => {
    const w = workerRef.current;
    workerRef.current = null;
    if (w) w.terminate();
    setEngineReady(false);
    const callbacks = [...pending.current.values()];
    pending.current.clear();
    callbacks.forEach(cb => cb({ error: message }));
  }, []);

  const startWorker = useCallback((): Worker => {
    if (workerRef.current) return workerRef.current;
    const w = new Worker(new URL('./answer.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    w.onmessage = (e: MessageEvent) => {
      if (workerRef.current !== w) return;
      const m = e.data;
      if (m.type === 'READY') setEngineReady(true);
      else if (m.type === 'INIT_ERROR') resetWorker('발언 자료 초기화에 실패했습니다. 다시 시도해 주세요.');
      else if (m.type === 'ANSWER' || m.type === 'ERROR') {
        const cb = pending.current.get(m.id);
        if (cb) {
          pending.current.delete(m.id);
          cb(m.type === 'ANSWER' ? { answer: m.result } : { error: m.message });
        }
      }
    };
    w.onerror = (e) => {
      e.preventDefault();
      if (workerRef.current === w) resetWorker('검색 엔진 실행 오류가 발생했습니다. 다시 시도해 주세요.');
    };
    w.onmessageerror = () => {
      if (workerRef.current === w) resetWorker('검색 결과를 읽지 못했습니다. 다시 시도해 주세요.');
    };
    try {
      w.postMessage({ type: 'INIT', base: new URL('./', window.location.href).href, version: DATA_VERSION });
    } catch (err) {
      resetWorker('검색 엔진을 시작하지 못했습니다.');
      throw err;
    }
    return w;
  }, [resetWorker]);

  useEffect(() => {
    void loadAnswerCache();
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      const callbacks = [...pending.current.values()];
      pending.current.clear();
      callbacks.forEach(cb => cb({ error: '검색이 중단되었습니다.' }));
    };
  }, [loadAnswerCache]);

  // ── 탐색 화면용 자료 (첫 화면에는 필요 없으므로 뒤에서 불러온다)
  useEffect(() => {
    const get = (f: string) => fetch(`./data/${f}?v=${DATA_VERSION}`).then((r) => r.json());
    Promise.all([get('taxonomy.json'), get('docs_meta.json'), get('signal.json'), get('timelines.json'), get('tracker.json'), get('stats_verification.json'), get('data_transparency.json')])
      .then(([tax, docs, sig, tl, trk, st, dt]) => {
        setTaxonomy(tax);
        setDocuments(docs.documents || []);
        setSignalData(sig);
        setTimelinesData(tl);
        setTrackerData(trk);
        setStatsData(st);
        setTransparencyData(dt);
      })
      .catch((err) => console.error('자료를 불러오지 못했습니다', err));
  }, []);

  const askLocal = useCallback(async (query: string, prev: ConversationContextState | null, analysisQuestion?:string): Promise<AnswerReply> => {
    // Structured comparisons are computed from compact prevalidated data, even for follow-ups.
    if (wantsCountryQuery(query, prev)) {
      const data = await loadCountryData();
      if (data) { const answer = answerCountryQuery(query, prev, data); if (answer) return { answer }; }
    }
    if (!prev && analysisQuestion===undefined) {
      const cache = await loadAnswerCache();
      const key = cacheKey(query);
      const hit = cache && Object.prototype.hasOwnProperty.call(cache.answers, key) ? cache.answers[key] : undefined;
      if (hit) return { answer: { ...hit, query } };
    }
    return new Promise<AnswerReply>((resolve) => {
      const id = newId('q');
      const timer = window.setTimeout(() => {
        resetWorker('검색 시간이 10초를 초과했습니다. 다시 시도해 주세요.');
      }, analysisQuestion===undefined?ANSWER_TIMEOUT_MS:25000);
      pending.current.set(id, (reply) => {
        window.clearTimeout(timer);
        resolve(reply);
      });
      try {
        startWorker().postMessage({ type: 'ASK', id, query, prev, analysisQuestion });
      } catch {
        resetWorker('검색 엔진을 시작하지 못했습니다. 다시 시도해 주세요.');
      }
    });
  }, [loadAnswerCache, loadCountryData, resetWorker, startWorker]);

  const askWorker = useCallback(async (query: string, prev: ConversationContextState | null): Promise<AnswerReply> => {
    if(isPeriodComparison(query)||comparisonRefinement(query,prev)){
      const r=await askLocal(query,prev,query);
      return aiModeRef.current&&r.answer?{answer:await addAiExplanation(query,r.answer,prev)}:r;
    }
    if(isMetricFollowup(query,prev)){
      const r=await askLocal(query,prev,query);
      return aiModeRef.current&&r.answer?{answer:await addAiExplanation(query,r.answer,prev)}:r;
    }
    const ranking=isBreakdown(query)?policyRankingOf(prev):undefined;
    if(ranking&&prev){
      const policySubtopics=aiModeRef.current?await aiSubtopics(query,ranking):undefined;
      const r=await askLocal(query,{...prev,policyRanking:ranking,policySubtopics});
      return aiModeRef.current&&r.answer?{answer:await addAiExplanation(query,r.answer,prev)}:r;
    }
    if (!aiModeRef.current) return askLocal(query,prev);
    if(isDirectFrequency(query)){const r=await askLocal(query,prev);if(r.answer?.blocks.some(b=>b.type==='chart'||b.type==='table'))return r;}
    if (wantsCountryQuery(query,prev)) {const r=await askLocal(query,prev);return r.answer?{answer:await addAiExplanation(query,r.answer,prev)}:r;}
    const rewritten=isInterpretationFollowup(query)?null:await rewriteQuestion(query,prev);
    let reply=await askLocal(rewritten||query,prev,query);
    if(rewritten&&rewritten!==query&&(!reply.answer||(reply.answer.noEvidence&&!reply.answer.analysisEvidence?.length)))reply=await askLocal(query,prev,query);
    if(reply.answer)return {answer:await addAiExplanation(query,{...reply.answer,query},prev)};
    const fallback=await askLocal(query,prev);
    if(fallback.answer){const a=fallback.answer;const blocks=[{type:'uncertainty_notice' as const,text:'AI 분석을 완료하지 못해 기존 검색 결과를 표시합니다.'},...a.blocks];return {answer:{...a,blocks,context:{...a.context,lastAnswer:{blocks,citations:a.citations}}}};}
    return fallback;
  }, [askLocal]);

  const lastContext = (): ConversationContextState | null => {
    const answered = [...turnsRef.current].reverse().find((t) => t.answer);
    return answered?.answer?.context || null;
  };

  const ask = useCallback(
    (q: string, opts?: { fresh?: boolean }) => {
      const query = q.trim();
      if (!query) return;
      // 이전 답변이 출력 중이면 즉시 마무리해 충돌을 막는다
      controls.current.forEach((c) => c.finish());
      const fresh = !!opts?.fresh;
      const prev = fresh ? null : lastContext();
      const turn: Turn = { id: newId('turn'), query, prev, status: 'pending', instant: false, runKey: 0 };
      const tid = fresh ? newId('t') : threadId;
      if (fresh) setThreadId(tid);
      setTurns((ts) => (fresh ? [turn] : [...ts, turn]));
      setView('ASK');
      setInput('');
      document.title = `${query} — 이재명GPT`;
      askWorker(query, prev).then(({ answer, error }) => {
        setTurns((ts) =>
          ts.map((t) => {
            if (t.id !== turn.id || t.status === 'cancelled') return t;
            return answer ? { ...t, status: 'answered', answer } : { ...t, status: 'error', error };
          })
        );
        if (answer) {
          setHashSilently(`ask?q=${encodeURIComponent(answer.resolvedQuery)}`);
          const queries = [...(fresh ? [] : turnsRef.current.filter((t) => t.id !== turn.id && t.status === 'answered').map((t) => t.query)), query];
          upsert(tid, queries);
        }
      });
    },
    [askWorker, threadId, upsert]
  );

  const retry = useCallback(
    (turnId: string) => {
      const t = turnsRef.current.find((x) => x.id === turnId);
      if (!t) return;
      setTurns((ts) => ts.map((x) => (x.id === turnId ? { ...x, status: 'pending', answer: undefined } : x)));
      askWorker(t.query, t.prev).then(({ answer, error }) => {
        setTurns((ts) =>
          ts.map((x) => (x.id === turnId ? (answer ? { ...x, status: 'answered', answer, instant: false, runKey: x.runKey + 1 } : { ...x, status: 'error', error }) : x))
        );
      });
    },
    [askWorker]
  );

  const restoreThread = useCallback(
    async (t: ThreadRecord) => {
      controls.current.forEach((c) => c.finish());
      setSidebarOpen(window.innerWidth >= 1024 ? sidebarOpen : false);
      setView('ASK');
      setThreadId(t.id);
      const restored: Turn[] = t.queries.map((q) => ({ id: newId('turn'), query: q, prev: null, status: 'pending', instant: true, runKey: 0 }));
      setTurns(restored);
      let prev: ConversationContextState | null = null;
      for (const r of restored) {
        const { answer, error } = await askWorker(r.query, prev);
        prev = answer?.context || prev;
        setTurns((ts) => ts.map((x) => (x.id === r.id ? (answer ? { ...x, prev, status: 'answered', answer } : { ...x, status: 'error', error }) : x)));
        if (answer) setHashSilently(`ask?q=${encodeURIComponent(answer.resolvedQuery)}`);
      }
    },
    [askWorker, sidebarOpen]
  );

  const startNew = () => {
    controls.current.forEach((c) => c.finish());
    setTurns([]);
    setInput('');
    setThreadId(newId('t'));
    setView('ASK');
    if (window.innerWidth < 1024) setSidebarOpen(false);
    setHashSilently('');
    document.title = '이재명GPT';
  };

  // ── 주소(#) 기반 이동과 공유 링크
  const routeFromHash = useCallback(() => {
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    if (raw.startsWith('ask')) {
      const i = raw.indexOf('?q=');
      if (i >= 0) {
        const q = decodeURIComponent(raw.slice(i + 3));
        const last = turnsRef.current[turnsRef.current.length - 1];
        if (q && (!last || (last.query !== q && last.answer?.resolvedQuery !== q))) ask(q, { fresh: true });
      }
      setView('ASK');
      return;
    }
    const [head, param] = raw.split('/');
    const p = param ? decodeURIComponent(param) : '';
    if (head === 'signal') setView('SIGNAL');
    else if (head === 'timeline') {
      setView('TIMELINE');
      if (p) setTimelineSlug(p);
    } else if (head === 'tracker') {
      setView('TRACKER');
      if (p) setTrackerId(p);
    } else if (head === 'archive') {
      setView('ARCHIVE');
      if (p) setModalDocId(p);
    } else if (head === 'data') setView('DATA');
  }, [ask]);

  useEffect(() => {
    routeFromHash();
    window.addEventListener('hashchange', routeFromHash);
    return () => window.removeEventListener('hashchange', routeFromHash);
    // 처음 한 번 + 사용자가 주소를 바꿀 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const navigate = (v: ViewId | ViewTarget, param?: string) => {
    controls.current.forEach((c) => c.finish());
    if (window.innerWidth < 1024) setSidebarOpen(false);
    if (v === 'TIMELINE') {
      const dom = timelinesData?.domains.find((d) => d.slug === param || d.name === param || (param ? d.majors.includes(param) : false));
      const slug = dom ? dom.slug : param || timelineSlug;
      setTimelineSlug(slug);
      setHashSilently(`timeline/${slug}`);
    } else if (v === 'TRACKER') {
      if (param) setTrackerId(param);
      setHashSilently(param ? `tracker/${param}` : 'tracker');
    } else if (v === 'ARCHIVE') {
      if (param) setArchiveFilter(param);
      setHashSilently('archive');
    } else if (v === 'ASK') {
      const last = turnsRef.current[turnsRef.current.length - 1];
      setHashSilently(last?.answer ? `ask?q=${encodeURIComponent(last.answer.resolvedQuery)}` : '');
    } else setHashSilently(v.toLowerCase());
    setView(v);
    const titles: Record<string, string> = { SIGNAL: '정책 신호', TIMELINE: '발언 타임라인', TRACKER: '정책 이행 추적', ARCHIVE: '발언 아카이브', DATA: '데이터 및 방법론' };
    document.title = titles[v] ? `${titles[v]} — 이재명GPT` : '이재명GPT';
  };

  const onStatus = useCallback((id: string, s: StreamStatus) => setStreamStatus((m) => (m[id] === s ? m : { ...m, [id]: s })), []);
  const registerControls = useCallback((id: string, c: { stop: () => void; finish: () => void } | null) => {
    if (c) controls.current.set(id, c);
    else controls.current.delete(id);
  }, []);
  const onProgress = useCallback(() => setProgressTick((n) => n + 1), []);

  const lastTurn = turns[turns.length - 1];
  const busy = !!lastTurn && (lastTurn.status === 'pending' || streamStatus[lastTurn.id] === 'streaming');
  const stop = () => {
    if (!lastTurn) return;
    if (lastTurn.status === 'pending') setTurns((ts) => ts.map((t) => (t.id === lastTurn.id ? { ...t, status: 'cancelled' } : t)));
    else controls.current.get(lastTurn.id)?.stop();
  };

  const scroll = useAutoScroll(`${turns.length}-${progressTick}`);
  useEffect(() => {
    // 새 질문을 보내면 다시 따라가기
    scroll.setFollow(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns.length]);

  const openDoc = (docId: string) => setModalDocId(docId);
  const modalDocMeta = documents.find((d) => d.doc_id === modalDocId) || null;
  const empty = turns.length === 0;

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-white text-[#171717]">
      <ChatSidebar
        open={sidebarOpen}
        activeView={view}
        threads={threads}
        activeThreadId={threadId}
        onClose={() => setSidebarOpen(false)}
        onNew={startNew}
        onNavigate={(v) => navigate(v)}
        onOpenThread={restoreThread}
        onDeleteThread={remove}
        onClearThreads={clearAll}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 shrink-0 px-2 sm:px-3 flex items-center justify-between bg-white" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          <div className="flex items-center gap-1">
            {!sidebarOpen && (
              <button type="button" onClick={() => setSidebarOpen(true)} aria-label="사이드바 열기" className="p-2 rounded-lg text-[#737373] hover:bg-[#F4F4F4] hover:text-[#171717]">
                <PanelLeft className="w-5 h-5" />
              </button>
            )}
            <button type="button" onClick={startNew} className="px-2 py-1 rounded-lg text-[21px] sm:text-[23px] font-bold tracking-tight hover:bg-[#F4F4F4]">
              이재명GPT
            </button>
          </div>
          <div className="flex items-center gap-2">
          {(!empty || view !== 'ASK') && (
            <button type="button" onClick={startNew} aria-label="새 질문" className="p-2 rounded-lg text-[#737373] hover:bg-[#F4F4F4] hover:text-[#171717]">
              <SquarePen className="w-5 h-5" />
            </button>
          )}
          </div>
        </header>
        {aiNotice && <div role="status" className="text-center text-xs text-[#737373] px-3 py-1">{aiNotice} <button className="underline" onClick={()=>setAiNotice('')}>닫기</button></div>}

        {view === 'ASK' ? (
          empty ? (
            <main className="flex-1 overflow-y-auto flex flex-col">
              <div className="flex-1 flex flex-col items-center justify-center px-4 pb-[12vh]">
                <h1 className="text-[26px] sm:text-[30px] font-semibold tracking-tight text-center mb-7">무엇이 궁금하신가요?</h1>
                <div className="w-full max-w-[760px]">
                  <PromptComposer
                    value={input}
                    onChange={setInput}
                    onSubmit={(q) => ask(q)}
                    onStop={stop}
                    busy={false}
                    placeholder="대통령의 공개 발언에 대해 질문해 보세요"
                    onFocusChange={setComposerFocused}
                  />
                  <RollingSuggestion paused={composerFocused || input.length > 0} onPick={(q) => ask(q)} />
                  <div className="mt-2 flex justify-center items-center gap-2"><QuestionHelper onPick={setInput} /><button type="button" onClick={() => void toggleAi()} disabled={aiChecking || busy} aria-pressed={aiMode} className={'rounded-full border px-3 py-1.5 text-xs disabled:opacity-50 '+(aiMode?'bg-[#171717] text-white border-[#171717]':'text-[#525252] border-[#E5E5E5]')} title="AI ON: 질문과 관련 공개 발언을 OpenAI API로 분석합니다.">{aiChecking?'연결 확인 중':aiMode?'AI ON':'AI OFF'}</button></div>
                </div>
              </div>
              <footer className="px-4 pb-4 text-center text-[12px] text-[#8A8A8A]" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
                <a href="https://raspos.github.io/databrew/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#171717]">
                  databrew
                </a>
                의 독립 데이터저널리즘 서비스이며 대통령실 공식 서비스가 아닙니다 ·{' '}
                <button type="button" onClick={() => navigate('DATA')} className="underline underline-offset-2 hover:text-[#171717]">
                  데이터 및 방법론
                </button>
              </footer>
            </main>
          ) : (
            <main className="flex-1 min-h-0 flex flex-col relative">
              <div ref={scroll.ref} onScroll={scroll.onScroll} className="flex-1 overflow-y-auto overscroll-contain" style={{ overflowAnchor: 'none' }}>
                <div className="max-w-[800px] mx-auto px-4 sm:px-6 pt-4 pb-10 space-y-10">
                  {turns.map((t, i) => (
                    <AnswerTurn
                      key={t.id}
                      turn={t}
                      isLast={i === turns.length - 1}
                      engineReady={engineReady}
                      onStatus={onStatus}
                      registerControls={registerControls}
                      onFollowUp={(q) => ask(q)}
                      onRetry={retry}
                      onOpenDocument={openDoc}
                      onNavigate={(v, p) => navigate(v, p)}
                      onProgress={onProgress}
                      aiMode={aiMode}
                    />
                  ))}
                </div>
              </div>
              {!scroll.atBottom && (
                <button
                  type="button"
                  onClick={() => scroll.scrollToBottom()}
                  aria-label="최신 답변으로 이동"
                  className="absolute left-1/2 -translate-x-1/2 bottom-[104px] w-9 h-9 rounded-full bg-white border border-[#E5E5E5] shadow-sm flex items-center justify-center text-[#525252] hover:text-[#171717]"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
              )}
              <div className="shrink-0 bg-white px-3 sm:px-4 pt-1" style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}>
                <div className="max-w-[800px] mx-auto">
                  <div className="mb-2 flex justify-center items-center gap-2"><QuestionHelper onPick={setInput} hasConversation disabled={busy} /><button type="button" onClick={() => void toggleAi()} disabled={aiChecking || busy} aria-pressed={aiMode} className={'rounded-full border px-3 py-1.5 text-xs disabled:opacity-50 '+(aiMode?'bg-[#171717] text-white border-[#171717]':'text-[#525252] border-[#E5E5E5]')} title="AI ON: 질문과 관련 공개 발언을 OpenAI API로 분석합니다.">{aiChecking?'연결 확인 중':aiMode?'AI ON':'AI OFF'}</button></div>
                  <PromptComposer value={input} onChange={setInput} onSubmit={(q) => ask(q)} onStop={stop} busy={busy} placeholder="이어서 질문하기" />
                  <p className="mt-1.5 text-center text-[11.5px] text-[#9A9A9A]">공개 발언 원문을 검색해 정리한 답변입니다. 대통령실 공식 서비스가 아닙니다.</p>
                </div>
              </div>
            </main>
          )
        ) : (
          <main className="flex-1 overflow-y-auto">
            {view === 'SIGNAL' && (
              <SignalView signalData={signalData} documents={documents} onOpenDocument={openDoc} onAskCategoryQuestion={(k) => ask(`${k}에 대해 어떤 발언을 했나요?`, { fresh: true })} />
            )}
            {view === 'TIMELINE' && (
              <TimelineView
                timelinesData={timelinesData}
                documents={documents}
                activeSlug={timelineSlug}
                onSelectSlug={(s) => {
                  setTimelineSlug(s);
                  setHashSilently(`timeline/${s}`);
                }}
                onOpenDocument={openDoc}
                onNavigateTracker={(id) => navigate('TRACKER', id)}
              />
            )}
            {view === 'TRACKER' && (
              <TrackerView
                trackerData={trackerData}
                selectedPolicyId={trackerId}
                onSelectPolicyId={(id) => {
                  setTrackerId(id);
                  setHashSilently(`tracker/${id}`);
                }}
                onOpenDocument={openDoc}
              />
            )}
            {view === 'ARCHIVE' && <ArchiveView documents={documents} taxonomy={taxonomy} statsData={statsData} initialFilterMode={archiveFilter} onOpenDocument={openDoc} />}
            {view === 'DATA' && <DataTransparencyView data={transparencyData} />}
          </main>
        )}
      </div>

      <SpeechDetailModal
        docMeta={modalDocMeta}
        highlightKeyword=""
        allDocuments={documents}
        trackerPolicies={trackerData?.policies || []}
        onClose={() => setModalDocId('')}
        onSelectDocument={(id) => setModalDocId(id)}
        onNavigateTracker={(id) => {
          setModalDocId('');
          navigate('TRACKER', id);
        }}
      />
    </div>
  );
};

export default App;
