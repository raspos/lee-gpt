import React, { useEffect, useState } from 'react';
import type { TopicAnalysisReport } from '../../engine/topicAnalysis';
import type { StreamStatus } from '../../hooks/useStreamingResponse';
import { TopicOverview } from './TopicOverview';
import { TopicInsights } from './TopicInsights';
import './topicReader.css';
import { AnswerTurn, type Turn } from '../chat/AnswerTurn';
import type { ViewTarget } from '../chat/AnswerRenderer';
import { PromptComposer } from '../chat/PromptComposer';

interface TopicAnalysisPageProps {
  report: TopicAnalysisReport | null;
  loading: boolean;
  error?: string;
  aiMode: boolean;
  aiChecking?: boolean;
  onChangeSearchMode: (mode: 'basic' | 'ai') => void;
  engineReady: boolean;
  turns: Turn[];
  streamStatus: Record<string, StreamStatus>;
  busy: boolean;
  onAskInTopic: (question: string, analysisSection?: string) => void;
  onStop: () => void;
  onRetry: (turnId: string) => void;
  onStatus: (id: string, s: StreamStatus) => void;
  registerControls: (id: string, c: { stop: () => void; finish: () => void } | null) => void;
  onProgress: () => void;
  onOpenDocument: (docId: string) => void;
  onNavigate: (view: ViewTarget, param?: string) => void;
  onBackHome: () => void;
}

export const TopicAnalysisPage: React.FC<TopicAnalysisPageProps> = ({
  report,
  loading,
  error,
  aiMode,
  aiChecking = false,
  onChangeSearchMode,
  engineReady,
  turns,
  busy,
  onAskInTopic,
  onStop,
  onRetry,
  onStatus,
  registerControls,
  onProgress,
  onOpenDocument,
  onNavigate,
  onBackHome,
}) => {
  const [topicInput, setTopicInput] = useState('');
  useEffect(() => { setTopicInput(''); }, [report?.slug]);

  if (loading && !report) return <p role="status" className="p-8">주제별 발언을 분석하고 있습니다…</p>;
  if (error || !report) return (
    <div className="p-8">
      <button type="button" onClick={onBackHome}>← 다른 주제</button>
      <p role="alert">{error || '주제 분석 데이터를 불러오지 못했습니다.'}</p>
    </div>
  );

  return (
    <article className="topic-reader">
      <div key={report.slug} className="tr-body">
        <TopicOverview report={report} onOpenDocument={onOpenDocument} onBackHome={onBackHome} />
        <TopicInsights report={report} onOpenDocument={onOpenDocument}
          onTrack={(id) => onNavigate('TRACKER', id)} />
      </div>

      {/* 6. 추가 질문 검색창 (기본 검색 vs AI 심층 분석 선택) */}
      <section id="topic-followup-section" className="pt-7 border-t border-[#E5E5E5] space-y-4">
        {turns.length > 0 && (
          <div className="space-y-6 pb-2">
            {turns.map((t, i) => (
              <AnswerTurn
                key={t.id}
                turn={t}
                isLast={i === turns.length - 1}
                engineReady={engineReady}
                onStatus={onStatus}
                registerControls={registerControls}
                onFollowUp={(q) => onAskInTopic(q)}
                onRetry={onRetry}
                onOpenDocument={onOpenDocument}
                onNavigate={onNavigate}
                onProgress={onProgress}
                aiMode={aiMode}
              />
            ))}
          </div>
        )}

        <PromptComposer
          value={topicInput}
          onChange={setTopicInput}
          onSubmit={(q) => {
            setTopicInput('');
            onAskInTopic(q);
          }}
          onStop={onStop}
          busy={busy}
          placeholder="이 주제에 대해 더 깊이 질문해 보세요."
          searchMode={aiMode ? 'ai' : 'basic'}
          searchModeLoading={aiChecking}
          onChangeSearchMode={onChangeSearchMode}
        />

        <div className="flex flex-wrap gap-1.5">
          {report.suggestedFollowUps.slice(0, 3).map((q) => (
            <button
              key={q}
              type="button"
              disabled={busy}
              onClick={() => {
                onAskInTopic(q);
              }}
              className="min-h-11 px-4 py-2 rounded-2xl text-left bg-[#F4F4F4] text-sm text-[#525252] hover:text-[#171717] hover:bg-[#EAEAEA] disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      </section>
    </article>
  );
};
