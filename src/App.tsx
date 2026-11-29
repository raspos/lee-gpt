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
import { AnswerTurn, Turn } from './components/chat/AnswerTurn';
import type { ViewTarget } from './components/chat/AnswerRenderer';
import { useAutoScroll } from './hooks/useAutoScroll';
import { useConversationHistory, ThreadRecord } from './hooks/useConversationHistory';
import type { StreamStatus } from './hooks/useStreamingResponse';
import type { ComposedAnswer, ConversationContextState } from './engine/types';
import type { TaxonomyConfig } from './searchEngine';
import {
  DataTransparencyDataset,
  DocumentMeta,
  SignalDataset,
  StatsVerificationDataset,
  TimelinesDataset,
  TrackerDataset,
} from './types';

const DATA_VERSION_FALLBACK = '20261130_v6';
let DATA_VERSION = DATA_VERSION_FALLBACK;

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
  const [dataUntil, setDataUntil] = useState('');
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

  // ── 답변 엔진 워커 (대용량 코퍼스는 첫 화면과 분리해 불러온다)
  useEffect(() => {
    const w = new Worker(new URL('./answer.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    w.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'READY') {
        setEngineReady(true);
        if (m.maxDate) setDataUntil(m.maxDate);
      }
      else if (m.type === 'ANSWER' || m.type === 'ERROR') {
        const cb = pending.current.get(m.id);
        if (cb) {
          pending.current.delete(m.id);
          cb(m.type === 'ANSWER' ? { answer: m.result } : { error: m.message });
        }
      }
    };
    // 최신 데이터 버전을 캐시 없이 확인한 뒤 그 버전으로 코퍼스를 불러온다 (배포 후 옛 자료가 남지 않게)
    fetch(`./data/version.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((v) => {
        if (v?.corpus_hash) DATA_VERSION = v.corpus_hash;
        if (v?.data_until) setDataUntil(v.data_until);
        w.postMessage({ type: 'INIT', base: new URL('./', window.location.href).href, version: DATA_VERSION });
      });
    return () => w.terminate();
  }, []);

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

  const askWorker = useCallback((query: string, prev: ConversationContextState | null) => {
    return new Promise<{ answer?: ComposedAnswer; error?: string }>((resolve) => {
      const id = newId('q');
      pending.current.set(id, resolve);
      workerRef.current?.postMessage({ type: 'ASK', id, query, prev });
    });
  }, []);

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
          {(!empty || view !== 'ASK') && (
            <button type="button" onClick={startNew} aria-label="새 질문" className="p-2 rounded-lg text-[#737373] hover:bg-[#F4F4F4] hover:text-[#171717]">
              <SquarePen className="w-5 h-5" />
            </button>
          )}
        </header>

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
                </div>
              </div>
              <footer className="px-4 pb-4 text-center text-[12px] text-[#8A8A8A]" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
                <a href="https://raspos.github.io/databrew/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#171717]">
                  databrew
                </a>
                의 독립 데이터저널리즘 서비스이며 대통령실 공식 서비스가 아닙니다{dataUntil ? ` · 자료 ${dataUntil.replace(/-/g, '.')}까지` : ''} ·{' '}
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
                  <PromptComposer value={input} onChange={setInput} onSubmit={(q) => ask(q)} onStop={stop} busy={busy} placeholder="이어서 질문하기" />
                  <p className="mt-1.5 text-center text-[11.5px] text-[#9A9A9A]">
                    공개 발언 원문을 검색해 정리한 답변입니다{dataUntil ? ` · 검색 가능한 자료 ${dataUntil.replace(/-/g, '.')}까지` : ''}. 대통령실 공식 서비스가 아닙니다.
                  </p>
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
