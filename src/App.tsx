import React, { useCallback, useEffect, useState } from 'react';
import { ArchiveView } from './components/ArchiveView';
import { AskView } from './components/AskView';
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
  StructuredAnswer,
  TimelinesDataset,
  TrackerDataset,
} from './types';

type TabId = 'ASK' | 'SIGNAL' | 'TIMELINE' | 'TRACKER' | 'ARCHIVE' | 'DATA';

const MENU_ITEMS: { id: TabId; ko: string; desc: string }[] = [
  { id: 'ASK', ko: '정책에 묻다', desc: '자연어 질문 및 근거 발언 검색' },
  { id: 'SIGNAL', ko: '정책 신호', desc: '정책별 발언 비중과 변화 분석' },
  { id: 'TIMELINE', ko: '발언의 흐름', desc: '정책 메시지의 시간적 변화' },
  { id: 'TRACKER', ko: '정책 이행', desc: '대통령 지시와 후속 정책 추적' },
  { id: 'ARCHIVE', ko: '발언 기록', desc: '전체 공개 발언 데이터베이스' },
  { id: 'DATA', ko: '데이터 현황', desc: '수집 범위·방법론·검증 결과' },
];

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('ASK');
  const [query, setQuery] = useState<string>('');
  const [answer, setAnswer] = useState<StructuredAnswer | null>(null);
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

  // Load initial JSON bundles
  useEffect(() => {
    Promise.all([
      fetch('./data/taxonomy.json').then((r) => r.json()),
      fetch('./data/docs_meta.json').then((r) => r.json()),
      fetch('./data/signal.json').then((r) => r.json()),
      fetch('./data/timelines.json').then((r) => r.json()),
      fetch('./data/tracker.json').then((r) => r.json()),
      fetch('./data/stats_verification.json').then((r) => r.json()),
      fetch('./data/data_transparency.json').then((r) => r.json()),
      fetch('./data/search_corpus.json').then((r) => r.json()),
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

  // Execute search query against loaded corpus
  const handleExecuteQuery = useCallback(
    (q: string, categoryFilter?: string) => {
      if (!q.trim()) {
        setAnswer(null);
        window.location.hash = 'ask';
        return;
      }
      if (!taxonomy || paragraphs.length === 0) return;

      const res = executeAskQuery(
        q.trim(),
        paragraphs,
        taxonomy,
        trackerData?.policies || [],
        statsData?.indicators || [],
        categoryFilter ? { categoryFilter } : undefined
      );
      setAnswer(res);
      setActiveTab('ASK');
      window.location.hash = `ask?q=${encodeURIComponent(q.trim())}`;
      document.title = `${q.trim()} — 이재명GPT | LEE GPT`;
    },
    [taxonomy, paragraphs, trackerData, statsData]
  );

  // Hash-based URL router for deep-linking & social sharing (Section 7-3 & 17)
  useEffect(() => {
    if (isLoading || !taxonomy) return;

    const applyHashRoute = () => {
      const rawHash = window.location.hash.replace(/^#/, '');
      if (!rawHash) return;

      if (rawHash.startsWith('ask')) {
        setActiveTab('ASK');
        const qIndex = rawHash.indexOf('?q=');
        if (qIndex !== -1) {
          const decodedQ = decodeURIComponent(rawHash.slice(qIndex + 3));
          if (decodedQ) {
            setQuery(decodedQ);
            const res = executeAskQuery(
              decodedQ,
              paragraphs,
              taxonomy,
              trackerData?.policies || [],
              statsData?.indicators || []
            );
            setAnswer(res);
            document.title = `${decodedQ} — 이재명GPT | LEE GPT`;
          }
        }
      } else if (rawHash.startsWith('signal')) {
        setActiveTab('SIGNAL');
        document.title = '정책 신호 (SIGNAL) — 이재명GPT | LEE GPT';
      } else if (rawHash.startsWith('timeline')) {
        setActiveTab('TIMELINE');
        const parts = rawHash.split('/');
        if (parts[1]) {
          setTimelineSlug(decodeURIComponent(parts[1]));
        }
        document.title = '발언의 흐름 (TIMELINE) — 이재명GPT | LEE GPT';
      } else if (rawHash.startsWith('tracker')) {
        setActiveTab('TRACKER');
        const parts = rawHash.split('/');
        if (parts[1]) {
          setSelectedTrackerId(decodeURIComponent(parts[1]));
        }
        document.title = '정책 이행 (TRACKER) — 이재명GPT | LEE GPT';
      } else if (rawHash.startsWith('archive')) {
        setActiveTab('ARCHIVE');
        const parts = rawHash.split('/');
        if (parts[1]) {
          setModalDocId(decodeURIComponent(parts[1]));
        }
        document.title = '발언 기록 (ARCHIVE) — 이재명GPT | LEE GPT';
      } else if (rawHash.startsWith('data')) {
        setActiveTab('DATA');
        document.title = '데이터 현황 (DATA) — 이재명GPT | LEE GPT';
      }
    };

    applyHashRoute();
    window.addEventListener('hashchange', applyHashRoute);
    return () => window.removeEventListener('hashchange', applyHashRoute);
  }, [isLoading, taxonomy, paragraphs, trackerData, statsData]);

  const handleNavigateTab = (tab: TabId, param?: string) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (tab === 'TIMELINE' && param) {
      const matchedDom = timelinesData?.domains.find(
        (d) => d.slug === param || d.name === param || d.majors.includes(param)
      );
      const slug = matchedDom ? matchedDom.slug : 'real-estate';
      setTimelineSlug(slug);
      window.location.hash = `timeline/${slug}`;
    } else if (tab === 'TRACKER' && param) {
      setSelectedTrackerId(param);
      window.location.hash = `tracker/${param}`;
    } else if (tab === 'ARCHIVE' && param) {
      setArchiveFilterMode(param);
      window.location.hash = 'archive';
    } else {
      window.location.hash = tab.toLowerCase();
    }
  };

  const handleOpenDocument = (docId: string, highlightKeyword?: string) => {
    setModalDocId(docId);
    setModalHighlight(highlightKeyword || '');
  };

  const modalDocMeta =
    documents.find((d) => d.doc_id === modalDocId) || null;

  return (
    <div className="min-h-screen flex flex-col bg-white text-neutral-950">
      {/* TOP NAVIGATION HEADER (Minimalist Neutral Design per Section 13-1 & 13-7) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-neutral-900">
        <div className="max-w-7xl mx-auto px-3 sm:px-6">
          <div className="flex items-center justify-between h-14 sm:h-16 gap-2">
            {/* Brand Logo */}
            <button
              type="button"
              onClick={() => {
                setActiveTab('ASK');
                setAnswer(null);
                setQuery('');
                window.location.hash = 'ask';
              }}
              className="flex items-baseline gap-2 text-left shrink-0 py-2"
            >
              <span className="text-lg sm:text-xl font-extrabold tracking-tight text-neutral-950">
                이재명GPT
              </span>
              <span className="text-xs font-mono tracking-widest text-neutral-500 hidden sm:inline">
                LEE GPT
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 border border-neutral-300 text-neutral-600">
                databrew
              </span>
            </button>

            {/* Desktop Navigation */}
            <nav
              aria-label="주요 메뉴"
              className="hidden md:flex items-center space-x-1"
            >
              {MENU_ITEMS.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigateTab(item.id)}
                    className={`px-3.5 py-2 text-xs font-mono transition-colors ${
                      isActive
                        ? 'bg-neutral-950 text-white font-bold'
                        : 'text-neutral-700 hover:text-neutral-950 hover:bg-neutral-100'
                    }`}
                  >
                    <span className="tracking-wider">{item.id}</span>
                    <span className="font-sans ml-1.5 font-medium">{item.ko}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Mobile Navigation Bar (390px optimized, zero horizontal overflow) */}
          <nav
            aria-label="모바일 메뉴"
            className="grid grid-cols-6 md:hidden border-t border-neutral-200 -mx-3 px-1"
          >
            {MENU_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigateTab(item.id)}
                  className={`py-2 px-0.5 text-center transition-colors min-h-[44px] flex flex-col items-center justify-center ${
                    isActive
                      ? 'bg-neutral-950 text-white font-bold'
                      : 'text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  <span className="text-[10px] font-mono leading-tight tracking-tighter">
                    {item.id}
                  </span>
                  <span className="text-[11px] leading-tight mt-0.5 truncate max-w-full">
                    {item.ko}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* MAIN CONTENT VIEWPORT */}
      <main className="flex-1 w-full">
        {isLoading ? (
          <div className="max-w-4xl mx-auto px-4 py-20 text-center space-y-3">
            <div className="inline-block w-6 h-6 border-2 border-neutral-950 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm font-mono text-neutral-600">
              2025.06.04 취임 이후 대통령 공개 발언 데이터베이스를 초기화하고 있습니다...
            </p>
          </div>
        ) : (
          <>
            {activeTab === 'ASK' && (
              <AskView
                query={query}
                onQueryChange={setQuery}
                onExecuteQuery={handleExecuteQuery}
                answer={answer}
                signalData={signalData}
                trackerData={trackerData}
                transparencyData={transparencyData}
                onOpenDocument={handleOpenDocument}
                onNavigateTab={handleNavigateTab}
              />
            )}

            {activeTab === 'SIGNAL' && (
              <SignalView
                signalData={signalData}
                documents={documents}
                onOpenDocument={handleOpenDocument}
                onAskCategoryQuestion={(kwOrCat) => {
                  const q = `${kwOrCat} 관련 대통령의 주요 발언과 정책 지시는 무엇인가요?`;
                  setQuery(q);
                  handleExecuteQuery(q);
                }}
              />
            )}

            {activeTab === 'TIMELINE' && (
              <TimelineView
                timelinesData={timelinesData}
                documents={documents}
                activeSlug={timelineSlug}
                onSelectSlug={(slug) => {
                  setTimelineSlug(slug);
                  window.location.hash = `timeline/${slug}`;
                }}
                onOpenDocument={handleOpenDocument}
                onNavigateTracker={(policyId) => handleNavigateTab('TRACKER', policyId)}
              />
            )}

            {activeTab === 'TRACKER' && (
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

            {activeTab === 'ARCHIVE' && (
              <ArchiveView
                documents={documents}
                taxonomy={taxonomy}
                statsData={statsData}
                initialFilterMode={archiveFilterMode}
                onOpenDocument={handleOpenDocument}
              />
            )}

            {activeTab === 'DATA' && (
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
        onNavigateTracker={(policyId) => handleNavigateTab('TRACKER', policyId)}
      />

      {/* FOOTER (Explicit Non-Official Service Disclaimer & Neutral Principles per Section 2) */}
      <footer className="border-t-2 border-neutral-950 bg-neutral-50 mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-4 text-xs text-neutral-600">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-300 pb-4">
            <div>
              <span className="font-bold text-neutral-950 text-sm">
                이재명GPT | LEE GPT
              </span>
              <span className="mx-2">·</span>
              <span>대통령의 말에서 국정의 방향을 읽다.</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono">
              <a
                href="https://raspos.github.io/databrew/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-neutral-900 hover:text-black"
              >
                databrew 허브 ↗
              </a>
              <button
                type="button"
                onClick={() => handleNavigateTab('DATA')}
                className="underline text-neutral-900 hover:text-black"
              >
                데이터 수집·검증 방법론
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 leading-relaxed">
            <p>
              <strong>[독립 데이터저널리즘 서비스 고지]</strong> 본 서비스는 대한민국 대통령실(청와대)이나
              정부 기관의 공식 서비스가 아닙니다. 대통령을 흉내 내거나 1인칭 화법으로 답변하는 챗봇이
              아니며, 2025년 6월 4일 취임 이후 공개된 공식 발언 원문과 정부 정책 자료를 근거로 국정 운영의
              흐름을 분석하는 <strong>databrew</strong>의 독립 데이터저널리즘 플랫폼입니다.
            </p>
            <p>
              <strong>[데이터 및 분석 원칙]</strong> 성남시장·경기도지사·국회의원·당대표·대선 후보 시절 자료는
              모두 제외했습니다. 외부 생성형 AI API(OpenAI, Gemini, Claude 등)를 일절 사용하지 않고,
              한국어 형태소 분석(Kiwi)과 BM25 전문 검색·동의어 확장 엔진으로 실제 원문만 연결합니다.
              대통령 개인에 대한 평가 점수나 정치적 등급을 산출하지 않습니다.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;
