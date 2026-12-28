import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, PanelLeft, SquarePen } from 'lucide-react';
import { ArchiveView } from './components/ArchiveView';
import { WordView } from './components/WordView';
import { wordHash } from './engine/wordUsage';
import { parseWordQuestion } from './engine/wordQuestion';
import { DataTransparencyView } from './components/DataTransparencyView';
import { SignalView } from './components/SignalView';
import { SpeechDetailModal } from './components/SpeechDetailModal';
import { TimelineView } from './components/TimelineView';
import { TrackerView } from './components/TrackerView';
import { ChatSidebar, ViewId } from './components/chat/ChatSidebar';
import { PromptComposer, SearchScopeContext } from './components/chat/PromptComposer';
import { queryHash, readSnapshot, type AnswerSnapshot } from './engine/shareAnswer';
import { SharedAnswer } from './components/chat/SharedAnswer';
import { QuestionHelper } from './components/chat/QuestionHelper';
import { AnswerTurn, Turn } from './components/chat/AnswerTurn';
import type { ViewTarget } from './components/chat/AnswerRenderer';
import { TopicHome } from './components/topic/TopicHome';
import { TopicAnalysisPage } from './components/topic/TopicAnalysisPage';
import { useAutoScroll } from './hooks/useAutoScroll';
import { useConversationHistory, ThreadRecord } from './hooks/useConversationHistory';
import type { StreamStatus } from './hooks/useStreamingResponse';
import type { ComposedAnswer, ConversationContextState } from './engine/types';
import { answerCountryQuery, wantsCountryQuery, type CountryDataset } from './engine/countryQuery';
import { aiAvailable, aiToolAnswer } from './aiClient';
import { isBreakdown, policyRankingOf } from './engine/policyBreakdown';
import { isMetricFollowup } from './engine/metricFollowup';
import { isPeriodComparison, comparisonRefinement } from './engine/comparisonContext';
import { classifyMainInput, isShortKeyword, requestedTopic, resolveTopicDefinition, topicQuestion } from './engine/topicCatalog';
import type { TopicAnalysisReport, TopicReportIndex } from './engine/topicAnalysis';
import type { TaxonomyConfig } from './searchEngine';
import {
  DataTransparencyDataset,
  DocumentMeta,
  SignalDataset,
  StatsVerificationDataset,
  TimelinesDataset,
  TrackerDataset,
} from './types';

const DATA_VERSION = 'evidence-v4';
const SEARCH_PREPARE_TIMEOUT_MS = 60000;
const ANSWER_TIMEOUT_MS = 10000;
const HOME_TITLE = '이재명GPT — 대통령의 말, 일관성을 추적합니다';
type AnswerReply = { answer?: ComposedAnswer; error?: string };
type TopicReply = { report?: TopicAnalysisReport; error?: string };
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
  const [turns, setTurns] = useState<Turn[]>([]);
  const [threadId, setThreadId] = useState(() => newId('t'));
  const [engineReady, setEngineReady] = useState(false);
  const [aiMode, setAiMode] = useState(false);
  const [aiChecking, setAiChecking] = useState(false);
  const [aiNotice, setAiNotice] = useState('');
  const [officialOnly, setOfficialOnly] = useState(false);
  const [snapshot, setSnapshot] = useState<AnswerSnapshot | 'loading' | 'invalid' | null>(null);
  const aiModeRef = useRef(false);
  const rangeRef = useRef<{ min: string; max: string }>({ min: '2025-06-04', max: new Date().toISOString().slice(0, 10) });

  // 3.0 주제별 분석 페이지 상태
  const [activeTopicSlug, setActiveTopicSlug] = useState('');
  const [topicReport, setTopicReport] = useState<TopicAnalysisReport | null>(null);
  const [topicLoading, setTopicLoading] = useState(false);
  const [topicError, setTopicError] = useState('');
  const [topicTurns, setTopicTurns] = useState<Turn[]>([]);
  const topicTurnsRef = useRef<Turn[]>([]);
  topicTurnsRef.current = topicTurns;
  const topicReportRef = useRef<TopicAnalysisReport | null>(null);
  const topicRequest = useRef(0);
  topicReportRef.current = topicReport;

  const changeSearchMode = async (mode: 'basic' | 'ai') => {
    if (mode === 'basic') {
      aiModeRef.current = false;
      setAiMode(false);
      setAiNotice('');
      return;
    }
    if (aiModeRef.current) return;
    setAiChecking(true);
    setAiNotice('');
    const enabled = await aiAvailable();
    aiModeRef.current = enabled;
    setAiMode(enabled);
    setAiChecking(false);
    if (!enabled) setAiNotice('AI 서버 연결에 실패해 기본 검색 모드로 동작합니다.');
  };

  const [streamStatus, setStreamStatus] = useState<Record<string, StreamStatus>>({});
  const [progressTick, setProgressTick] = useState(0);
  const { threads, upsert, remove, clearAll } = useConversationHistory();

  const [timelineSlug, setTimelineSlug] = useState('real-estate');
  const [trackerId, setTrackerId] = useState('');
  const [archiveFilter, setArchiveFilter] = useState('');
  const [wordsRoute, setWordsRoute] = useState('#words');
  const [modalDocId, setModalDocId] = useState('');

  const [taxonomy, setTaxonomy] = useState<TaxonomyConfig | null>(null);
  const [documents, setDocuments] = useState<DocumentMeta[]>([]);
  const [docError, setDocError] = useState(false);
  const [signalData, setSignalData] = useState<SignalDataset | null>(null);
  const [timelinesData, setTimelinesData] = useState<TimelinesDataset | null>(null);
  const [trackerData, setTrackerData] = useState<TrackerDataset | null>(null);
  const [statsData, setStatsData] = useState<StatsVerificationDataset | null>(null);
  const [transparencyData, setTransparencyData] = useState<DataTransparencyDataset | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const pending = useRef(new Map<string, (r: AnswerReply) => void>());
  const awaitingSearch = useRef(new Map<string, () => void>());
  const pendingTopic = useRef(new Map<string, (r: TopicReply) => void>());
  const controls = useRef(new Map<string, { stop: () => void; finish: () => void }>());
  const turnsRef = useRef<Turn[]>([]);
  turnsRef.current = turns;

  // 사전 생성된 12대 핵심 주제 분석 JSON (AI OFF에서도 즉시 열람)
  const topicIndexRef = useRef<Promise<TopicReportIndex | null> | null>(null);
  const loadTopicIndex = useCallback(() => {
    if (!topicIndexRef.current) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5000);
      topicIndexRef.current = fetch(`./data/topic_analyses.json?v=${DATA_VERSION}`, {
        signal: controller.signal,
        cache: 'no-cache',
      })
        .then((r) => {
          if (!r.ok) throw new Error('topic analyses unavailable');
          return r.json() as Promise<TopicReportIndex>;
        })
        .then((data) => {
          if (data && data.topics && typeof data.topics === 'object') {
            return data;
          }
          return null;
        })
        .catch(() => null)
        .finally(() => window.clearTimeout(timer));
    }
    return topicIndexRef.current;
  }, []);

  // Static answers load independently of the large search corpus.
  const cacheRef = useRef<Promise<AnswerCache | null> | null>(null);
  const loadAnswerCache = useCallback(() => {
    if (!cacheRef.current) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3000);
      cacheRef.current = fetch(`./data/answer_cache.json?v=${DATA_VERSION}`, { signal: controller.signal, cache: 'no-cache' })
        .then((r) => {
          if (!r.ok) throw new Error('answer cache unavailable');
          return r.json() as Promise<AnswerCache>;
        })
        .then((data) => (data && typeof data.answers === 'object' && data.answers !== null ? data : null))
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
        .then((r) => {
          if (!r.ok) throw new Error('country data unavailable');
          return r.json() as Promise<CountryDataset>;
        })
        .then((d) => (d?.schema === 1 && d.matches ? d : null))
        .catch(() => null)
        .finally(() => window.clearTimeout(timer));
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
    callbacks.forEach((cb) => cb({ error: message }));
    const topicCallbacks = [...pendingTopic.current.values()];
    pendingTopic.current.clear();
    topicCallbacks.forEach((cb) => cb({ error: message }));
  }, []);

  const startWorker = useCallback((): Worker => {
    if (workerRef.current) return workerRef.current;
    const w = new Worker(new URL('./answer.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    w.onmessage = (e: MessageEvent) => {
      if (workerRef.current !== w) return;
      const m = e.data;
      if (m.type === 'READY') {
        setEngineReady(true);
        if (m.minDate && m.maxDate) rangeRef.current = { min: m.minDate, max: m.maxDate };
      } else if (m.type === 'ANSWER_STARTED') {
        awaitingSearch.current.get(m.id)?.();
      } else if (m.type === 'INIT_ERROR') {
        resetWorker('발언 자료 초기화에 실패했습니다. 다시 시도해 주세요.');
      } else if (m.type === 'TOPIC_REPORT') {
        const cb = pendingTopic.current.get(m.id);
        if (cb) {
          pendingTopic.current.delete(m.id);
          cb({ report: m.result });
        }
      } else if (m.type === 'ANSWER' || m.type === 'ERROR') {
        const cb = pending.current.get(m.id);
        if (cb) {
          pending.current.delete(m.id);
          cb(m.type === 'ANSWER' ? { answer: m.result } : { error: m.message });
        }
        const tcb = pendingTopic.current.get(m.id);
        if (tcb && m.type === 'ERROR') {
          pendingTopic.current.delete(m.id);
          tcb({ error: m.message });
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
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      const callbacks = [...pending.current.values()];
      pending.current.clear();
      callbacks.forEach((cb) => cb({ error: '검색이 중단되었습니다.' }));
      const topicCallbacks = [...pendingTopic.current.values()];
      pendingTopic.current.clear();
      topicCallbacks.forEach((cb) => cb({ error: '분석이 중단되었습니다.' }));
    };
  }, []);

  // Keep the home page and saved answers independent of multi-MB view datasets.
  const requests = useRef(new Set<string>());
  useEffect(() => {
    const load = <T,>(file: string, receive: (value: T) => void) => {
      if (requests.current.has(file)) return;
      requests.current.add(file);
      fetch(`./data/${file}.json?v=${DATA_VERSION}`, { cache: 'no-cache' })
        .then(r => {
          if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
          return r.json() as Promise<T>;
        })
        .then(receive)
        .catch(err => {
          requests.current.delete(file);
          if (file === 'docs_meta') setDocError(true);
          console.error('자료를 불러오지 못했습니다', err);
        });
    };
    if (modalDocId || ['ARCHIVE', 'SIGNAL', 'TIMELINE', 'WORDS'].includes(view)) {
      load<{documents: DocumentMeta[]}>('docs_meta', docs => {
        setDocError(!docs.documents?.length);
        setDocuments(docs.documents || []);
      });
    }
    if (view === 'ARCHIVE') {
      load<TaxonomyConfig>('taxonomy', setTaxonomy);
      load<StatsVerificationDataset>('stats_verification', setStatsData);
    }
    if (view === 'DATA' || view === 'ASK') load<DataTransparencyDataset>('data_transparency', setTransparencyData);
    if (view === 'SIGNAL') load<SignalDataset>('signal', setSignalData);
    if (view === 'TIMELINE') load<TimelinesDataset>('timelines', setTimelinesData);
    if (modalDocId || view === 'TRACKER') load<TrackerDataset>('tracker', setTrackerData);
  }, [view, modalDocId]);

  const buildTopicInWorker = useCallback(
    (slugOrQuery: string): Promise<TopicReply> =>
      new Promise((resolve) => {
        const id = newId('topic');
        const timer = window.setTimeout(() => {
          pendingTopic.current.delete(id);
          resolve({ error: '주제 분석 시간이 초과되었습니다. 다시 시도해 주세요.' });
        }, 20000);
        pendingTopic.current.set(id, (reply) => {
          window.clearTimeout(timer);
          resolve(reply);
        });
        try {
          startWorker().postMessage({ type: 'TOPIC', id, slugOrQuery });
        } catch {
          window.clearTimeout(timer);
          resolve({ error: '분석 엔진을 시작하지 못했습니다.' });
        }
      }),
    [startWorker]
  );

  const openTopic = useCallback(
    async (slugOrQuery: string, opts?: { skipHash?: boolean }) => {
      const def = resolveTopicDefinition(slugOrQuery);
      const requestId = ++topicRequest.current;
      controls.current.forEach((c) => c.finish());
      if (window.innerWidth < 1024) setSidebarOpen(false);
      setView('TOPIC');
      setActiveTopicSlug(def.slug);
      setTopicTurns([]);
      setTopicError('');
      setTopicReport(null);
      setTopicLoading(true);
      setInput('');
      if (!opts?.skipHash) setHashSilently(`/topic/${def.slug}`);
      document.title = `${def.title} — 이재명GPT`;

      const idx = def.isCustom ? null : await loadTopicIndex();
      if (requestId !== topicRequest.current) return;
      const prebuilt = idx?.topics?.[def.slug];
      if (prebuilt) {
        setTopicReport(prebuilt);
        setTopicLoading(false);
        return;
      }

      // 사전 생성 목록에 없는 자유 입력 주제: Web Worker에서 실시간 5대 분석 생성
      const { report, error } = await buildTopicInWorker(def.isCustom ? def.title : def.slug);
      if (requestId !== topicRequest.current) return;
      setTopicLoading(false);
      if (report) {
        setTopicReport(report);
        document.title = `${report.title} — 이재명GPT`;
      } else {
        setTopicError(error || '주제 분석을 생성하지 못했습니다.');
      }
    },
    [buildTopicInWorker, loadTopicIndex]
  );

  const askLocal = useCallback(
    async (query: string, prev: ConversationContextState | null, official: boolean, analysisQuestion?: string): Promise<AnswerReply> => {
      if (!official && wantsCountryQuery(query, prev)) {
        const data = await loadCountryData();
        if (data) {
          const answer = answerCountryQuery(query, prev, data);
          if (answer) return { answer: { ...answer, scope: {
            asOf: data.maxDate, sources: 'all',
            from: answer.context.dateFrom || data.minDate, to: answer.context.dateTo || data.maxDate,
          }} };
        }
      }
      if (!official && !prev && analysisQuestion === undefined) {
        const cache = await loadAnswerCache();
        const key = cacheKey(query);
        const hit = cache && Object.prototype.hasOwnProperty.call(cache.answers, key) ? cache.answers[key] : undefined;
        if (hit?.scope) return { answer: { ...hit, query } };
      }
      return new Promise<AnswerReply>((resolve) => {
        const id = newId('q');
        // Cold starts fetch the corpus and tracker index before the worker can run a query.
        let timer = window.setTimeout(() => {
          resetWorker('발언 자료 준비 시간이 60초를 초과했습니다. 다시 시도해 주세요.');
        }, SEARCH_PREPARE_TIMEOUT_MS);
        awaitingSearch.current.set(id, () => {
          awaitingSearch.current.delete(id);
          window.clearTimeout(timer);
          const limit = analysisQuestion === undefined ? ANSWER_TIMEOUT_MS : 25000;
          timer = window.setTimeout(() => {
            resetWorker(`검색 시간이 ${limit / 1000}초를 초과했습니다. 다시 시도해 주세요.`);
          }, limit);
        });
        pending.current.set(id, (reply) => {
          awaitingSearch.current.delete(id);
          window.clearTimeout(timer);
          resolve(reply);
        });
        try {
          startWorker().postMessage({ type: 'ASK', id, query, prev, analysisQuestion, officialOnly: official });
        } catch {
          resetWorker('검색 엔진을 시작하지 못했습니다. 다시 시도해 주세요.');
        }
      });
    },
    [loadAnswerCache, loadCountryData, resetWorker, startWorker]
  );

  const execPlan = useCallback(
    (question: string, plan: unknown, prev: ConversationContextState | null, official: boolean) =>
      new Promise<ComposedAnswer | null>((resolve) => {
        const id = newId('x');
        const timer = window.setTimeout(() => {
          pending.current.delete(id);
          resolve(null);
        }, 25000);
        pending.current.set(id, (reply) => {
          window.clearTimeout(timer);
          resolve(reply.answer || null);
        });
        try {
          startWorker().postMessage({ type: 'EXEC', id, question, plan, prev, officialOnly: official });
        } catch {
          window.clearTimeout(timer);
          resolve(null);
        }
      }),
    [startWorker]
  );

  const askWorker = useCallback(
    async (query: string, prev: ConversationContextState | null, official = officialOnly): Promise<AnswerReply> => {
      // Do not reuse excerpts, counts or AI context from another source scope.
      if (prev && prev.officialOnly !== undefined && prev.officialOnly !== official) {
        prev = {
          conceptIds: prev.conceptIds, terms: prev.terms, orgs: prev.orgs, topicLabel: prev.topicLabel,
          intent: prev.intent, dateFrom: prev.dateFrom, dateTo: prev.dateTo, resolvedQuery: prev.resolvedQuery, evidenceIds: [],
        };
      }
      const local = (context = prev, analysisQuestion?: string) => askLocal(query, context, official, analysisQuestion);
      const run = async (): Promise<AnswerReply> => {
        if (aiModeRef.current) {
          const answer = await aiToolAnswer(
            query,
            prev,
            rangeRef.current,
            (plan) => execPlan(query, plan, prev, official),
            async () => (await local()).answer || null
          );
          return answer ? { answer } : local();
        }
        if (isPeriodComparison(query) || comparisonRefinement(query, prev) || isMetricFollowup(query, prev)) {
          return local(prev, query);
        }
        const ranking = isBreakdown(query) ? policyRankingOf(prev) : undefined;
        if (ranking && prev) return local({ ...prev, policyRanking: ranking });
        return local();
      };
      const reply = await run();
      if (reply.answer) reply.answer = { ...reply.answer, context: { ...reply.answer.context, officialOnly: official } };
      return reply;
    },
    [askLocal, execPlan, officialOnly]
  );

  const lastContext = (): ConversationContextState | null => {
    const answered = [...turnsRef.current].reverse().find((t) => t.answer);
    return answered?.answer?.context || null;
  };

  const compareQuestion = useCallback((query: string, fallback?: string, official = officialOnly) => {
    const options = parseWordQuestion(query, fallback);
    if (!options) return false;
    if (official && (!options.source || options.source === 'all' || options.source === 'news')) options.source = 'official';
    setInput('');
    window.location.hash = wordHash(options);
    return true;
  }, [officialOnly]);

  const ask = useCallback(
    (q: string, opts?: { fresh?: boolean; official?: boolean }) => {
      const query = q.trim();
      if (!query) return;
      controls.current.forEach((c) => c.finish());
      const fresh = !!opts?.fresh;
      const prev = fresh ? null : lastContext();
      if (compareQuestion(query, prev?.phrases?.[0] || prev?.terms[0] || prev?.topicLabel, opts?.official)) return;
      const turn: Turn = { id: newId('turn'), query, prev, status: 'pending', instant: false, runKey: 0 };
      const tid = fresh ? newId('t') : threadId;
      if (fresh) setThreadId(tid);
      setTurns((ts) => (fresh ? [turn] : [...ts, turn]));
      setView('ASK');
      setInput('');
      document.title = `${query} — 이재명GPT`;
      askWorker(query, prev, opts?.official).then(({ answer, error }) => {
        setTurns((ts) =>
          ts.map((t) => {
            if (t.id !== turn.id || t.status === 'cancelled') return t;
            return answer ? { ...t, status: 'answered', answer } : { ...t, status: 'error', error };
          })
        );
        if (answer) {
          setHashSilently(queryHash(answer.resolvedQuery, answer.context.officialOnly));
          const queries = [
            ...(fresh ? [] : turnsRef.current.filter((t) => t.id !== turn.id && t.status === 'answered').map((t) => t.query)),
            query,
          ];
          upsert(tid, queries);
        }
      });
    },
    [askWorker, threadId, upsert, compareQuestion]
  );

  // 메인 검색창 입력: 주제어면 주제별 5대 분석 페이지로, 자연어 질문이면 기존 대화형 분석으로 연결
  const handleMainSubmit = useCallback(
    (raw: string) => {
      if (compareQuestion(raw)) return;
      const decision = classifyMainInput(raw);
      if (officialOnly) {
        ask(raw, { fresh: true });
      } else if (decision.mode === 'topic') {
        void openTopic(decision.topic.isCustom ? decision.topic.title : decision.topic.slug);
      } else if (decision.query) {
        ask(decision.query, { fresh: true });
      }
    },
    [ask, openTopic, officialOnly, compareQuestion]
  );

  // 주제 분석 페이지 하단 추가 질문 (주제·기간·선택 분석 항목 맥락 자동 전달)
  const askInTopic = useCallback(
    (raw: string, analysisSection?: string) => {
      const query = raw.trim();
      if (!query) return;
      const rep = topicReportRef.current;

      // 새 주제어 또는 명시적인 분석 화면 요청만 새 페이지로 이동한다.
      if (!analysisSection && compareQuestion(query, rep?.shortLabel)) return;
      const classified = classifyMainInput(query);
      if (
        !analysisSection && !officialOnly &&
        classified.mode === 'topic' &&
        (!classified.topic.isCustom || isShortKeyword(query) || requestedTopic(query)) &&
        rep &&
        classified.topic.slug !== rep.slug &&
        !rep.conceptIds.some((id) => classified.topic.conceptIds.includes(id))
      ) {
        void openTopic(classified.topic.slug);
        return;
      }

      controls.current.forEach((c) => c.finish());
      const prevAnswered = [...topicTurnsRef.current].reverse().find((t) => t.answer)?.answer?.context || null;

      // 주제 페이지 기본 문맥 구성
      const topicSeedContext: ConversationContextState | null = rep
        ? {
            officialOnly: false,
            conceptIds: rep.conceptIds,
            topicLabel: rep.title,
            terms: rep.isCustom ? [rep.title] : [],
            orgs: [],
            dateFrom: rep.stats.firstDate || undefined,
            dateTo: rep.stats.latestDate || undefined,
            intent: 'stance',
            resolvedQuery: analysisSection ? `${rep.title} (${analysisSection})` : rep.title,
            evidenceIds: rep.timeline.slice(0, 12).map((t) => t.id),
            analysisState: {
              plan: {
                operation: 'search',
                topic: rep.title,
                focus: '',
                entities: [],
                granularity: 'total',
                from: rep.stats.firstDate || rangeRef.current.min,
                to: rep.stats.latestDate || rangeRef.current.max,
                periods: [],
                sources: 'all',
                goal: 'meaning',
                analysis: true,
              },
              facts: {
                total: rep.stats.remarkCount,
                first: rep.stats.firstDate,
                latest: rep.stats.latestDate,
                from: rep.stats.firstDate,
                to: rep.stats.latestDate,
              },
            },
          }
        : null;

      const prev = prevAnswered || topicSeedContext;
      const turn: Turn = { id: newId('tturn'), query, prev, status: 'pending', instant: false, runKey: 0 };
      setTopicTurns((ts) => [...ts, turn]);

      const searchQuery = !aiModeRef.current && rep && !prevAnswered ? topicQuestion(query, rep) : query;
      askWorker(searchQuery, prev).then(({ answer, error }) => {
        setTopicTurns((ts) =>
          ts.map((t) => {
            if (t.id !== turn.id || t.status === 'cancelled') return t;
            return answer ? { ...t, status: 'answered', answer: { ...answer, query } } : { ...t, status: 'error', error };
          })
        );
      });
    },
    [askWorker, openTopic, officialOnly, compareQuestion]
  );

  const retry = useCallback(
    (turnId: string) => {
      const t = turnsRef.current.find((x) => x.id === turnId);
      if (t) {
        setTurns((ts) => ts.map((x) => (x.id === turnId ? { ...x, status: 'pending', answer: undefined } : x)));
        askWorker(t.query, t.prev).then(({ answer, error }) => {
          setTurns((ts) =>
            ts.map((x) => (x.id === turnId ? (answer ? { ...x, status: 'answered', answer, instant: false, runKey: x.runKey + 1 } : { ...x, status: 'error', error }) : x))
          );
        });
        return;
      }
      const tt = topicTurnsRef.current.find((x) => x.id === turnId);
      if (tt) {
        setTopicTurns((ts) => ts.map((x) => (x.id === turnId ? { ...x, status: 'pending', answer: undefined } : x)));
        askWorker(tt.query, tt.prev).then(({ answer, error }) => {
          setTopicTurns((ts) =>
            ts.map((x) => (x.id === turnId ? (answer ? { ...x, status: 'answered', answer, instant: false, runKey: x.runKey + 1 } : { ...x, status: 'error', error }) : x))
          );
        });
      }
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
        if (answer) setHashSilently(queryHash(answer.resolvedQuery, answer.context.officialOnly));
      }
    },
    [askWorker, sidebarOpen]
  );

  const startNew = () => {
    setSnapshot(null);
    controls.current.forEach((c) => c.finish());
    setTurns([]);
    setTopicTurns([]);
    setInput('');
    setThreadId(newId('t'));
    setView('ASK');
    if (window.innerWidth < 1024) setSidebarOpen(false);
    setHashSilently('');
    document.title = HOME_TITLE;
  };

  // 주소(#) 기반 이동과 공유 링크 (/#/topic/:slug 및 기존 해시 모두 지원)
  const routeFromHash = useCallback(() => {
    const raw = window.location.hash.replace(/^#\/?/, '');
    if (raw.startsWith('answer/')) {
      setTurns([]);
      setSnapshot('loading');
      setView('ASK');
      document.title = '공유한 답변 — 이재명GPT';
      void readSnapshot(raw).then(result => {
        if (window.location.hash.replace(/^#\/?/, '') === raw) setSnapshot(result ?? 'invalid');
      });
      return;
    }
    setSnapshot(null);
    if (!raw) {
      setView('ASK');
      setTurns([]);
      document.title = HOME_TITLE;
      return;
    }
    if (raw === 'words' || raw.startsWith('words?')) {
      setWordsRoute(window.location.hash);
      setView('WORDS');
      setSidebarOpen(false);
      document.title = '단어 빈도와 맥락 — 이재명GPT';
      return;
    }
    if (raw.startsWith('topic/')) {
      const slug = raw.slice('topic/'.length);
      if (slug) void openTopic(slug, { skipHash: true });
      return;
    }
    if (raw.startsWith('ask')) {
      const params = new URLSearchParams(raw.slice(raw.indexOf('?') + 1));
      const q = params.get('q');
      const official = params.get('source') === 'official';
      setOfficialOnly(official);
      if (q) ask(q, { fresh: true, official });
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
      setTrackerId(p || '');
    } else if (head === 'archive') {
      setView('ARCHIVE');
      if (p) setModalDocId(p);
    } else if (head === 'data') setView('DATA');
  }, [ask, openTopic]);

  useEffect(() => {
    routeFromHash();
    window.addEventListener('hashchange', routeFromHash);
    return () => window.removeEventListener('hashchange', routeFromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const navigate = (v: ViewId | ViewTarget, param?: string) => {
    setSnapshot(null);
    controls.current.forEach((c) => c.finish());
    if (window.innerWidth < 1024) setSidebarOpen(false);
    if (v === 'WORDS') {
      const hash = wordHash({ source: officialOnly ? 'official' : 'all' });
      setWordsRoute(hash);
      setHashSilently(hash.slice(1));
    }
    if (v === 'TOPIC') {
      void openTopic(param || activeTopicSlug || 'real-estate');
      return;
    }
    if (v === 'TIMELINE') {
      const dom = timelinesData?.domains.find((d) => d.slug === param || d.name === param || (param ? d.majors.includes(param) : false));
      const slug = dom ? dom.slug : param || timelineSlug;
      setTimelineSlug(slug);
      setHashSilently(`timeline/${slug}`);
    } else if (v === 'TRACKER') {
      setTrackerId(param || '');
      setHashSilently(param ? `tracker/${param}` : 'tracker');
    } else if (v === 'ARCHIVE') {
      if (param) setArchiveFilter(param);
      setHashSilently('archive');
    } else if (v === 'ASK') {
      const last = turnsRef.current[turnsRef.current.length - 1];
      setHashSilently(last?.answer ? queryHash(last.answer.resolvedQuery, last.answer.context.officialOnly) : '');
    } else if (v !== 'WORDS') setHashSilently(v.toLowerCase());
    setView(v);
    const titles: Record<string, string> = {
      SIGNAL: '정책 신호',
      WORDS: '단어 빈도와 맥락',
      TIMELINE: '발언 타임라인',
      TRACKER: '정책 이행 추적',
      ARCHIVE: '발언 아카이브',
      DATA: '데이터 및 방법론',
    };
    document.title = titles[v] ? `${titles[v]} — 이재명GPT` : HOME_TITLE;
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

  const lastTopicTurn = topicTurns[topicTurns.length - 1];
  const topicBusy = !!lastTopicTurn && (lastTopicTurn.status === 'pending' || streamStatus[lastTopicTurn.id] === 'streaming');
  const stopTopic = () => {
    if (!lastTopicTurn) return;
    if (lastTopicTurn.status === 'pending') {
      setTopicTurns((ts) => ts.map((t) => (t.id === lastTopicTurn.id ? { ...t, status: 'cancelled' } : t)));
    } else {
      controls.current.get(lastTopicTurn.id)?.stop();
    }
  };

  const scroll = useAutoScroll(`${turns.length}-${progressTick}`);
  useEffect(() => {
    scroll.setFollow(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns.length]);

  const openDoc = (docId: string) => setModalDocId(docId);
  const modalDocMeta = documents.find((d) => d.doc_id === modalDocId) || null;
  const empty = turns.length === 0;

  return (
    <SearchScopeContext.Provider value={{ officialOnly, setOfficialOnly }}>
    <div className="flex h-[100dvh] w-full overflow-hidden bg-white text-[#171717]">
      <ChatSidebar
        open={sidebarOpen}
        activeView={view}
        threads={threads}
        activeThreadId={threadId}
        onClose={() => setSidebarOpen(false)}
        onNew={startNew}
        onNavigate={(v) => navigate(v)}
        onOpenThread={t => { setSnapshot(null); void restoreThread(t); }}
        onDeleteThread={remove}
        onClearThreads={clearAll}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className="h-14 shrink-0 px-2 sm:px-3 flex items-center justify-between bg-white border-b border-[#F2F2F2]"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <div className="flex items-center gap-1">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="사이드바 열기"
                className="p-2 rounded-lg text-[#737373] hover:bg-[#F4F4F4] hover:text-[#171717]"
              >
                <PanelLeft className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              onClick={startNew}
              className="px-2 py-1 rounded-lg text-[21px] sm:text-[23px] font-bold tracking-tight hover:bg-[#F4F4F4]"
            >
              이재명GPT
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {(!empty || view !== 'ASK') && (
              <button
                type="button"
                onClick={startNew}
                aria-label="새 주제 탐색"
                className="p-2 rounded-lg text-[#737373] hover:bg-[#F4F4F4] hover:text-[#171717]"
              >
                <SquarePen className="w-5 h-5" />
              </button>
            )}
          </div>
        </header>

        {aiNotice && (
          <div role="status" className="text-center text-xs text-[#737373] px-3 py-1 bg-[#FAFAFA] border-b border-[#ECECEC]">
            {aiNotice}{' '}
            <button type="button" className="underline" onClick={() => setAiNotice('')}>
              닫기
            </button>
          </div>
        )}

        {snapshot ? (
          <SharedAnswer snapshot={snapshot} onClose={startNew} />
        ) : view === 'TOPIC' ? (
          <main className="flex-1 overflow-y-auto bg-white">
            <TopicAnalysisPage
              report={topicReport}
              loading={topicLoading}
              error={topicError}
              aiMode={aiMode}
              aiChecking={aiChecking}
              onChangeSearchMode={(m) => void changeSearchMode(m)}
              engineReady={engineReady}
              turns={topicTurns}
              streamStatus={streamStatus}
              busy={topicBusy}
              onAskInTopic={askInTopic}
              onStop={stopTopic}
              onRetry={retry}
              onStatus={onStatus}
              registerControls={registerControls}
              onProgress={onProgress}
              onOpenDocument={openDoc}
              onNavigate={(v, p) => navigate(v, p)}
              onBackHome={startNew}
            />
          </main>
        ) : view === 'ASK' ? (
          empty ? (
            <TopicHome
              officialOnly={officialOnly}
              referenceDate={transparencyData?.event_based?.updated_at}
              input={input}
              onChangeInput={setInput}
              onSubmitInput={handleMainSubmit}
              onOpenTopic={(slug) => officialOnly ? ask(resolveTopicDefinition(slug).title, { fresh: true }) : void openTopic(slug)}
              onNavigateData={() => navigate('DATA')}
            />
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
                  <div className="mb-2 flex justify-center items-center">
                    <QuestionHelper onPick={setInput} hasConversation disabled={busy} />
                  </div>
                  <PromptComposer
                    value={input}
                    onChange={setInput}
                    onSubmit={(q) => {
                      const topic = !officialOnly && requestedTopic(q);
                      if (topic) void openTopic(topic.slug);
                      else ask(q);
                    }}
                    onStop={stop}
                    busy={busy}
                    placeholder="이어서 질문하기"
                    searchMode={aiMode ? 'ai' : 'basic'}
                    searchModeLoading={aiChecking}
                    onChangeSearchMode={(m) => void changeSearchMode(m)}
                  />
                  <p className="mt-1.5 text-center text-[11.5px] text-[#9A9A9A]">
                    공개 발언 원문을 검색해 정리한 답변입니다. 대통령실 공식 서비스가 아닙니다.
                  </p>
                </div>
              </div>
            </main>
          )
        ) : (
          <main className="flex-1 overflow-y-auto">
            {view === 'WORDS' && (docError
              ? <p role="alert" className="text-center p-8">출처 목록을 불러오지 못했습니다. <button className="underline" onClick={() => window.location.reload()}>다시 시도</button></p>
              : <WordView key={wordsRoute} hash={wordsRoute} documents={documents} onOpenDocument={openDoc} />)}
            {view === 'SIGNAL' && (
              <SignalView
                signalData={signalData}
                documents={documents}
                onOpenDocument={openDoc}
                onAskCategoryQuestion={(k) => void openTopic(k)}
              />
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
                  setHashSilently(id ? `tracker/${id}` : 'tracker');
                }}
                onOpenDocument={openDoc}
              />
            )}
            {view === 'ARCHIVE' && (
              <ArchiveView
                documents={documents}
                taxonomy={taxonomy}
                statsData={statsData}
                initialFilterMode={archiveFilter}
                onOpenDocument={openDoc}
              />
            )}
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
    </SearchScopeContext.Provider>
  );
};

export default App;
