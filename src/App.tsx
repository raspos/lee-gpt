import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  MessageSquare,
  PanelLeft,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { ArchiveView } from './components/ArchiveView';
import { AskView, ConversationTurn } from './components/AskView';
import { DataTransparencyView } from './components/DataTransparencyView';
import { SignalView } from './components/SignalView';
import { SpeechDetailModal } from './components/SpeechDetailModal';
import { TimelineView } from './components/TimelineView';
import { TrackerView } from './components/TrackerView';
import { executeAskQuery, TaxonomyConfig } from './searchEngine';
import {
  DataTransparencyDataset,
  DocumentMeta,
  SearchParagraph,
  SignalDataset,
  StatsVerificationDataset,
  TimelinesDataset,
  TrackerDataset,
} from './types';

type ViewId = 'ASK' | 'SIGNAL' | 'TIMELINE' | 'TRACKER' | 'ARCHIVE' | 'DATA';

interface RecentQuestionItem {
  id: string;
  query: string;
  timestamp: string;
}

const HISTORY_STORAGE_KEY = 'lee_gpt_recent_questions_v1';

const EXPLORE_MENUS: { id: ViewId; label: string; icon: React.ReactNode }[] = [
  { id: 'SIGNAL', label: '정책 신호', icon: <Activity className="w-4 h-4" /> },
  { id: 'TIMELINE', label: '발언 타임라인', icon: <Clock className="w-4 h-4" /> },
  { id: 'TRACKER', label: '정책 이행 추적', icon: <CheckCircle2 className="w-4 h-4" /> },
  { id: 'ARCHIVE', label: '발언 아카이브', icon: <Archive className="w-4 h-4" /> },
];

export const App: React.FC = () => {
  const [activeView, setActiveView] = useState<ViewId>('ASK');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false); // Starts collapsed per Section 3
  const [query, setQuery] = useState<string>('');
  const [conversation, setConversation] = useState<ConversationTurn[]>([]);
  const [recentQuestions, setRecentQuestions] = useState<RecentQuestionItem[]>([]);

  const [timelineSlug, setTimelineSlug] = useState<string>('real-estate');
  const [selectedTrackerId, setSelectedTrackerId] = useState<string>('TRK-2025-001');
  const [archiveFilterMode, setArchiveFilterMode] = useState<string>('');

  // Modal state for full speech inspection
  const [modalDocId, setModalDocId] = useState<string>('');
  const [modalHighlight, setModalHighlight] = useState<string>('');

  // Datasets loaded from static JSON
  const [taxonomy, setTaxonomy] = useState<TaxonomyConfig | null>(null);
  const [paragraphs, setParagraphs] = useState<SearchParagraph[]>([]);
  const [documents, setDocuments] = useState<DocumentMeta[]>([]);
  const [signalData, setSignalData] = useState<SignalDataset | null>(null);
  const [timelinesData, setTimelinesData] = useState<TimelinesDataset | null>(null);
  const [trackerData, setTrackerData] = useState<TrackerDataset | null>(null);
  const [statsData, setStatsData] = useState<StatsVerificationDataset | null>(null);
  const [transparencyData, setTransparencyData] =
    useState<DataTransparencyDataset | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Load recent questions from localStorage
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setRecentQuestions(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const saveRecentQuestion = useCallback((q: string) => {
    setRecentQuestions((prev) => {
      const filtered = prev.filter((item) => item.query !== q);
      const next: RecentQuestionItem[] = [
        {
          id: `rq-${Date.now()}`,
          query: q,
          timestamp: new Date().toISOString(),
        },
        ...filtered,
      ].slice(0, 30);
      try {
        window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleDeleteRecentQuestion = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setRecentQuestions((prev) => {
      const next = prev.filter((item) => item.id !== id);
      try {
        window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleClearAllRecentQuestions = () => {
    setRecentQuestions([]);
    try {
      window.localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  // Load initial JSON bundles with cache-busting query string so updates reflect immediately
  useEffect(() => {
    const v = '20261129_v4';
    Promise.all([
      fetch(`./data/taxonomy.json?v=${v}`).then((r) => r.json()),
      fetch(`./data/docs_meta.json?v=${v}`).then((r) => r.json()),
      fetch(`./data/signal.json?v=${v}`).then((r) => r.json()),
      fetch(`./data/timelines.json?v=${v}`).then((r) => r.json()),
      fetch(`./data/tracker.json?v=${v}`).then((r) => r.json()),
      fetch(`./data/stats_verification.json?v=${v}`).then((r) => r.json()),
      fetch(`./data/data_transparency.json?v=${v}`).then((r) => r.json()),
      fetch(`./data/search_corpus.json?v=${v}`).then((r) => r.json()),
    ])
      .then(([tax, docsMeta, sig, tl, trk, st, dt, corpus]) => {
        setTaxonomy(tax);
        setDocuments(docsMeta.documents || []);
        setSignalData(sig);
        setTimelinesData(tl);
        setTrackerData(trk);
        setStatsData(st);
        setTransparencyData(dt);
        setParagraphs(corpus.paragraphs || []);
      })
      .catch((err) => {
        console.error('Failed to load LEE GPT datasets:', err);
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  // Execute search query and append to conversational stream (or restore single question)
  const handleExecuteQuery = useCallback(
    (q: string, replaceConversation: boolean = false) => {
      const trimmed = q.trim();
      if (!trimmed) {
        setConversation([]);
        window.location.hash = 'ask';
        return;
      }
      if (!taxonomy || paragraphs.length === 0) return;

      const res = executeAskQuery(
        trimmed,
        paragraphs,
        taxonomy,
        trackerData?.policies || [],
        statsData?.indicators || []
      );
      const newTurn: ConversationTurn = {
        id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        query: trimmed,
        answer: res,
        createdAt: new Date().toISOString(),
      };

      setConversation((prev) =>
        replaceConversation ? [newTurn] : [...prev, newTurn]
      );
      saveRecentQuestion(trimmed);
      setActiveView('ASK');
      window.location.hash = `ask?q=${encodeURIComponent(trimmed)}`;
      document.title = `${trimmed} — 이재명GPT`;
    },
    [taxonomy, paragraphs, trackerData, statsData, saveRecentQuestion]
  );

  // Hash-based URL router for deep-linking & social sharing (Section 8)
  useEffect(() => {
    if (isLoading || !taxonomy) return;

    const applyHashRoute = () => {
      const rawHash = window.location.hash.replace(/^#/, '');
      if (!rawHash || rawHash === 'ask') {
        return;
      }

      if (rawHash.startsWith('ask')) {
        setActiveView('ASK');
        const qIndex = rawHash.indexOf('?q=');
        if (qIndex !== -1) {
          const decodedQ = decodeURIComponent(rawHash.slice(qIndex + 3));
          if (decodedQ) {
            setConversation((prev) => {
              if (prev.length > 0 && prev[prev.length - 1].query === decodedQ) {
                return prev;
              }
              const res = executeAskQuery(
                decodedQ,
                paragraphs,
                taxonomy,
                trackerData?.policies || [],
                statsData?.indicators || []
              );
              return [
                {
                  id: `turn-hash-${Date.now()}`,
                  query: decodedQ,
                  answer: res,
                  createdAt: new Date().toISOString(),
                },
              ];
            });
            document.title = `${decodedQ} — 이재명GPT`;
          }
        }
      } else if (rawHash.startsWith('signal')) {
        setActiveView('SIGNAL');
        document.title = '정책 신호 — 이재명GPT';
      } else if (rawHash.startsWith('timeline')) {
        setActiveView('TIMELINE');
        const parts = rawHash.split('/');
        if (parts[1]) {
          setTimelineSlug(decodeURIComponent(parts[1]));
        }
        document.title = '발언 타임라인 — 이재명GPT';
      } else if (rawHash.startsWith('tracker')) {
        setActiveView('TRACKER');
        const parts = rawHash.split('/');
        if (parts[1]) {
          setSelectedTrackerId(decodeURIComponent(parts[1]));
        }
        document.title = '정책 이행 추적 — 이재명GPT';
      } else if (rawHash.startsWith('archive')) {
        setActiveView('ARCHIVE');
        const parts = rawHash.split('/');
        if (parts[1]) {
          setModalDocId(decodeURIComponent(parts[1]));
        }
        document.title = '발언 아카이브 — 이재명GPT';
      } else if (rawHash.startsWith('data')) {
        setActiveView('DATA');
        document.title = '데이터 및 방법론 — 이재명GPT';
      }
    };

    applyHashRoute();
    window.addEventListener('hashchange', applyHashRoute);
    return () => window.removeEventListener('hashchange', applyHashRoute);
  }, [isLoading, taxonomy, paragraphs, trackerData, statsData]);

  const handleStartNewQuestion = () => {
    setConversation([]);
    setQuery('');
    setActiveView('ASK');
    setSidebarOpen(false);
    window.location.hash = '';
    document.title = '이재명GPT';
  };

  const handleNavigateView = (view: ViewId, param?: string) => {
    setActiveView(view);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (view === 'TIMELINE' && param) {
      const matchedDom = timelinesData?.domains.find(
        (d) => d.slug === param || d.name === param || d.majors.includes(param)
      );
      const slug = matchedDom ? matchedDom.slug : 'real-estate';
      setTimelineSlug(slug);
      window.location.hash = `timeline/${slug}`;
    } else if (view === 'TRACKER' && param) {
      setSelectedTrackerId(param);
      window.location.hash = `tracker/${param}`;
    } else if (view === 'ARCHIVE' && param) {
      setArchiveFilterMode(param);
      window.location.hash = 'archive';
    } else if (view === 'ASK') {
      window.location.hash = 'ask';
    } else {
      window.location.hash = view.toLowerCase();
    }
  };

  const handleOpenDocument = (docId: string, highlightKeyword?: string) => {
    setModalDocId(docId);
    setModalHighlight(highlightKeyword || '');
  };

  const modalDocMeta =
    documents.find((d) => d.doc_id === modalDocId) || null;

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFFFF] text-[#171717]">
      {/* COLLAPSIBLE LEFT SIDEBAR DRAWER (Section 3 & Section 6) */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/25 transition-opacity"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="사이드바 메뉴"
        className={`fixed top-0 left-0 z-50 h-full w-[268px] bg-[#F9F9F9] border-r border-[#E5E5E5] flex flex-col transition-transform duration-200 ease-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Top Sidebar Bar */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#E5E5E5]">
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="사이드바 닫기"
            className="p-2 rounded-lg text-[#737373] hover:text-[#171717] hover:bg-[#E5E5E5]/60 transition-colors"
          >
            <PanelLeft className="w-5 h-5" />
          </button>
          <span className="text-lg font-extrabold tracking-tight text-[#171717]">이재명GPT</span>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="닫기"
            className="p-2 rounded-lg text-[#737373] hover:text-[#171717] sm:hidden"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ＋ 새 질문 Button */}
        <div className="p-3">
          <button
            type="button"
            onClick={handleStartNewQuestion}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#FFFFFF] border border-[#E5E5E5] hover:bg-[#F4F4F4] text-sm font-semibold text-[#171717] transition-colors"
          >
            <Plus className="w-4 h-4 stroke-[2.2]" />
            <span>새 질문</span>
          </button>
        </div>

        {/* Scrollable Middle: 탐색 & 최근 질문 */}
        <div className="flex-1 overflow-y-auto px-3 py-2 space-y-6">
          {/* 탐색 (Explore) — Pure Korean labels only */}
          <div>
            <div className="px-2.5 mb-1.5 text-xs font-medium text-[#737373]">
              탐색
            </div>
            <nav className="space-y-0.5">
              {EXPLORE_MENUS.map((item) => {
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigateView(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm transition-colors ${
                      isActive
                        ? 'bg-[#E5E5E5]/80 font-semibold text-[#171717]'
                        : 'text-[#171717] hover:bg-[#E5E5E5]/50'
                    }`}
                  >
                    <span className="text-[#737373]">{item.icon}</span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* 최근 질문 (Recent Questions from localStorage) */}
          <div>
            <div className="px-2.5 mb-1.5 flex items-center justify-between text-xs font-medium text-[#737373]">
              <span>최근 질문</span>
              {recentQuestions.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllRecentQuestions}
                  className="text-[11px] text-[#737373] hover:text-[#171717] underline"
                >
                  전체 삭제
                </button>
              )}
            </div>

            {recentQuestions.length > 0 ? (
              <div className="space-y-0.5">
                {recentQuestions.map((rq) => (
                  <div
                    key={rq.id}
                    onClick={() => {
                      setSidebarOpen(false);
                      handleExecuteQuery(rq.query, true);
                    }}
                    className="group flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm text-[#171717] hover:bg-[#E5E5E5]/50 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <MessageSquare className="w-3.5 h-3.5 text-[#737373] shrink-0" />
                      <span className="truncate text-xs">{rq.query}</span>
                    </div>
                    <button
                      type="button"
                      aria-label="질문 기록 삭제"
                      onClick={(e) => handleDeleteRecentQuestion(rq.id, e)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-[#737373] hover:text-[#171717] transition-opacity shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="px-3 py-2 text-xs text-[#737373]">
                검색한 질문 기록이 여기에 저장됩니다.
              </p>
            )}
          </div>
        </div>

        {/* Bottom Sidebar: 데이터 및 방법론 & DataBrew */}
        <div className="p-3 border-t border-[#E5E5E5] space-y-1">
          <button
            type="button"
            onClick={() => handleNavigateView('DATA')}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm transition-colors ${
              activeView === 'DATA'
                ? 'bg-[#E5E5E5]/80 font-semibold text-[#171717]'
                : 'text-[#171717] hover:bg-[#E5E5E5]/50'
            }`}
          >
            <Database className="w-4 h-4 text-[#737373]" />
            <span>데이터 및 방법론</span>
          </button>

          <a
            href="https://raspos.github.io/databrew/"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm text-[#737373] hover:text-[#171717] hover:bg-[#E5E5E5]/50 transition-colors"
          >
            <span>DataBrew</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </aside>

      {/* MINIMAL TOP BAR: Sidebar Toggle & Prominent '이재명GPT' Title */}
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 flex items-center justify-between bg-[#FFFFFF]/90 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSidebarOpen((prev) => !prev)}
            aria-label="사이드바 열기"
            className="p-2 rounded-lg text-[#737373] hover:text-[#171717] hover:bg-[#F4F4F4] transition-colors"
          >
            <PanelLeft className="w-5 h-5 sm:w-6 sm:h-6" />
          </button>

          <button
            type="button"
            onClick={handleStartNewQuestion}
            className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#171717] hover:opacity-80 transition-opacity px-1 py-1"
          >
            이재명GPT
          </button>
        </div>

        {(activeView !== 'ASK' || conversation.length > 0) && (
          <button
            type="button"
            onClick={handleStartNewQuestion}
            aria-label="새 질문"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#737373] hover:text-[#171717] hover:bg-[#F4F4F4] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>새 질문</span>
          </button>
        )}
      </header>

      {/* MAIN VIEWPORT */}
      <main className="flex-1 flex flex-col w-full">
        {isLoading ? (
          <div className="flex-1 flex items-center justify-center px-4">
            <div className="w-5 h-5 border-2 border-[#171717] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {activeView === 'ASK' && (
              <AskView
                query={query}
                onQueryChange={setQuery}
                onExecuteQuery={(q) => handleExecuteQuery(q, false)}
                conversation={conversation}
                onOpenDocument={handleOpenDocument}
                onNavigateView={handleNavigateView}
              />
            )}

            {activeView === 'SIGNAL' && (
              <SignalView
                signalData={signalData}
                documents={documents}
                onOpenDocument={handleOpenDocument}
                onAskCategoryQuestion={(kwOrCat) => {
                  const q = `${kwOrCat}에 대한 대통령의 주요 발언과 지시는?`;
                  handleExecuteQuery(q, true);
                }}
              />
            )}

            {activeView === 'TIMELINE' && (
              <TimelineView
                timelinesData={timelinesData}
                documents={documents}
                activeSlug={timelineSlug}
                onSelectSlug={(slug) => {
                  setTimelineSlug(slug);
                  window.location.hash = `timeline/${slug}`;
                }}
                onOpenDocument={handleOpenDocument}
                onNavigateTracker={(policyId) =>
                  handleNavigateView('TRACKER', policyId)
                }
              />
            )}

            {activeView === 'TRACKER' && (
              <TrackerView
                trackerData={trackerData}
                selectedPolicyId={selectedTrackerId}
                onSelectPolicyId={(id) => {
                  setSelectedTrackerId(id);
                  window.location.hash = `tracker/${id}`;
                }}
                onOpenDocument={handleOpenDocument}
              />
            )}

            {activeView === 'ARCHIVE' && (
              <ArchiveView
                documents={documents}
                taxonomy={taxonomy}
                statsData={statsData}
                initialFilterMode={archiveFilterMode}
                onOpenDocument={handleOpenDocument}
              />
            )}

            {activeView === 'DATA' && (
              <DataTransparencyView data={transparencyData} />
            )}
          </>
        )}
      </main>

      {/* SPEECH DETAIL MODAL */}
      <SpeechDetailModal
        docMeta={modalDocMeta}
        highlightKeyword={modalHighlight}
        allDocuments={documents}
        trackerPolicies={trackerData?.policies || []}
        onClose={() => setModalDocId('')}
        onSelectDocument={(id, kw) => handleOpenDocument(id, kw)}
        onNavigateTracker={(policyId) => handleNavigateView('TRACKER', policyId)}
      />
    </div>
  );
};

export default App;
