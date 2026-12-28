import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ComposedAnswer, ConversationContextState } from '../../engine/types';
import { buildStreamUnits, visibility } from '../../engine/streamPlan';
import { answerText, queryHash, scopeLabel, snapshotHash } from '../../engine/shareAnswer';
import { measureLines } from '../../hooks/answerLines';
import { prefersReducedMotion, StreamStatus, useStreamingResponse } from '../../hooks/useStreamingResponse';
import { AnswerRenderer, ViewTarget } from './AnswerRenderer';
import { SourceDrawer } from './SourceDrawer';
import { wordHash, type Scope } from '../../engine/wordUsage';

export interface Turn {
  id: string;
  query: string;
  prev: ConversationContextState | null;
  status: 'pending' | 'answered' | 'error' | 'cancelled';
  answer?: ComposedAnswer;
  /** 기록 복원처럼 스트리밍 없이 바로 보일 때 */
  instant: boolean;
  runKey: number;
  error?: string;
}

interface Props {
  turn: Turn;
  isLast: boolean;
  engineReady: boolean;
  aiMode?:boolean;
  onStatus: (turnId: string, status: StreamStatus) => void;
  registerControls: (turnId: string, c: { stop: () => void; finish: () => void } | null) => void;
  onFollowUp: (q: string) => void;
  onRetry: (turnId: string) => void;
  onOpenDocument: (docId: string) => void;
  onNavigate: (view: ViewTarget, param?: string) => void;
  onProgress: () => void;
}

export function answerToPlainText(a: ComposedAnswer): string {
  const lines = a.scope ? [scopeLabel(a.topicLabel, a.scope), ''] : [];
  lines.push(answerText(a));
  if (a.citations.length) {
    lines.push('\n출처');
    for (const c of a.citations) lines.push(`[${c.n}] ${c.date} ${c.kindLabel} ${c.url}`);
  }
  lines.push('\n— 이재명GPT (databrew 독립 서비스, 대통령실 공식 서비스 아님)');
  return lines.join('\n');
}

export const AnswerTurn: React.FC<Props> = ({
  turn,
  isLast,
  engineReady,
  aiMode=false,
  onStatus,
  registerControls,
  onFollowUp,
  onRetry,
  onOpenDocument,
  onNavigate,
  onProgress,
}) => {
  const answer = turn.answer;
  const focus = answer?.context.phrases?.[0] || answer?.context.terms[0] || answer?.topicLabel;
  const source = answer?.context.searchSource;
  const scope: Scope = source || (answer?.context.officialOnly ? 'official' : 'all');
  const output = useRef<HTMLDivElement>(null);
  const key = `${turn.id}-${turn.runKey}`;
  const instant = turn.instant || !isLast;
  const [plan, setPlan] = useState<{ key: string; units: ReturnType<typeof buildStreamUnits> }>();
  const units = answer && plan?.key === key ? plan.units : null;
  useLayoutEffect(() => {
    if (!answer || !output.current || units) return;
    const lines = instant || prefersReducedMotion() ? undefined : measureLines(output.current, answer.blocks);
    const mobile = output.current.clientWidth < 550;
    setPlan({ key, units: buildStreamUnits(answer.blocks, mobile ? 8500 : 6200, mobile, lines) });
  }, [answer, key, instant, units]);
  const { shown, status, stop, finish } = useStreamingResponse(units, key, instant);
  const [activeCite, setActiveCite] = useState<number | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [copied, setCopied] = useState<'' | 'answer' | 'link' | 'query'>('');
  const [manualCopy, setManualCopy] = useState('');
  const [shareError, setShareError] = useState('');

  useEffect(() => {
    onStatus(turn.id, turn.status === 'pending' ? 'streaming' : status);
  }, [status, turn.status, turn.id, onStatus]);

  useEffect(() => {
    registerControls(turn.id, { stop, finish });
    return () => registerControls(turn.id, null);
  }, [turn.id, stop, finish, registerControls]);

  useEffect(() => {
    onProgress();
  }, [shown, onProgress]);

  const vis = useMemo(() => (units && answer ? visibility(units, shown, answer.blocks.length)
    : answer?.blocks.map(() => ({ visible: true, end: -1 })) ?? []), [units, shown, answer]);
  const done = status === 'done';
  const stopped = status === 'stopped';

  const copy = async (text: string, kind: 'answer' | 'link' | 'query') => {
    setManualCopy('');
    setShareError('');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(''), 1600);
    } catch {
      setManualCopy(text);
    }
  };

  const share = async (kind: 'link' | 'query') => {
    if (!answer) return;
    let hash;
    try {
      hash = kind === 'link' ? await snapshotHash(answer) : queryHash(answer.resolvedQuery, answer.context.officialOnly);
    } catch {
      setShareError('답변 링크를 만들 수 없습니다. 답변 복사를 이용해 주세요.');
      return;
    }
    const shareUrl = `${window.location.origin}${window.location.pathname}#${hash}`;
    const nav = navigator as Navigator & { share?: (d: { title: string; url: string }) => Promise<void> };
    if (nav.share && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
      try {
        await nav.share({ title: `${answer?.resolvedQuery} — 이재명GPT`, url: shareUrl });
        return;
      } catch {
        // 취소 시 링크 복사로
      }
    }
    await copy(shareUrl, kind);
  };

  return (
    <section className="space-y-4" aria-label={`질문: ${turn.query}`}>
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-[20px] bg-[#F4F4F4] px-4 py-2.5 text-[15.5px] leading-relaxed text-[#171717] break-words">{turn.query}</div>
      </div>

      <div className="min-h-[28px]" aria-live="polite" aria-busy={status === 'streaming'}>
        {answer?.scope && <p className="text-xs leading-5 text-[#666]">{scopeLabel(answer.topicLabel, answer.scope)}</p>}
        {turn.status === 'pending' && (
          <div className="flex items-center gap-2 text-[15px] text-[#737373] py-1">
            <span className="lee-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>{aiMode?'공개 발언과 맥락을 분석하고 있습니다…':engineReady?'관련 공개 발언을 찾고 있습니다…':'발언 자료를 불러오고 있습니다…'}</span>
          </div>
        )}
        {turn.status === 'cancelled' && <p className="text-[14px] text-[#737373]">답변을 중단했습니다.</p>}
        {turn.status === 'error' && (
          <p className="text-[15px] text-[#525252]">
            {turn.error && /[가-힣]/.test(turn.error) ? turn.error : '검색 중 오류가 발생했습니다. 다시 시도해 주세요.'}
            <button type="button" className="ml-2 underline" onClick={() => onRetry(turn.id)}>
              다시 시도
            </button>
          </p>
        )}
        {answer && (
          <div ref={output} data-answer-progress={status} aria-hidden={!units} className={units ? undefined : 'invisible'}>
            <AnswerRenderer
              blocks={answer.blocks}
              vis={vis}
              streaming={status === 'streaming'}
              citations={answer.citations}
              activeCite={activeCite}
              onCite={(n) => setActiveCite((c) => (c === n ? null : n))}
              onOpenDocument={onOpenDocument}
              onNavigate={onNavigate}
            />
          </div>
        )}
        {answer && status === 'streaming' && (
          <button type="button" onClick={finish} className="text-[13px] text-[#666] underline underline-offset-2 py-2">
            전체 답변 바로 보기
          </button>
        )}
        {answer && stopped && (
          <div className="mt-2 flex items-center gap-3 text-[13px] text-[#737373]">
            <span>출력을 멈췄습니다.</span>
            <button type="button" onClick={finish} className="underline underline-offset-2 hover:text-[#171717]">
              전체 답변 보기
            </button>
          </div>
        )}
      </div>

      {answer && done && (
        <div className="lee-fade-in">
          <div className="flex flex-wrap items-center gap-1 -ml-2 text-[#737373] select-none">
            <IconButton label={copied === 'answer' ? '복사됨' : '답변 복사'} onClick={() => copy(answerToPlainText(answer), 'answer')}>
              {copied === 'answer' ? '복사됨' : '복사'}
            </IconButton>
            <IconButton label="다시 검색" onClick={() => onRetry(turn.id)}>
              다시 검색
            </IconButton>
            <IconButton label="검색어 공유" onClick={() => share('query')}>
              {copied === 'query' ? '검색 링크 복사됨' : '검색어 공유'}
            </IconButton>
            <IconButton label="답변 공유" onClick={() => share('link')}>
              {copied === 'link' ? '답변 링크 복사됨' : '답변 공유'}
            </IconButton>
            {answer.citations.length > 0 && (
              <IconButton label="출처 확인" onClick={() => setSourcesOpen((o) => !o)}>
                출처
              </IconButton>
            )}
            {copied && <span className="ml-1 text-[12px]">{copied === 'answer' ? '답변을 복사했습니다' : '링크를 복사했습니다'}</span>}
          </div>
          {shareError && <p role="alert" className="text-xs">{shareError}</p>}
          {manualCopy && <textarea readOnly aria-label="직접 복사할 내용" className="w-full text-xs" value={manualCopy} onFocus={e => e.target.select()} />}
          <SourceDrawer citations={answer.citations} open={sourcesOpen} onToggle={() => setSourcesOpen((o) => !o)} onOpenDocument={onOpenDocument} />
          {focus && focus.length <= 60 && !answer.noEvidence && (
            <a className="inline-block py-2 text-sm text-[#245793] underline underline-offset-4"
              href={wordHash({ term: focus, source: scope })}>‘{focus}’ 단어 빈도와 맥락 비교</a>
          )}
          {isLast && (answer.followUps.length > 0 || aiMode) && (
            <div className="mt-4 flex flex-col items-start gap-2">
              {[...new Set([...answer.followUps,...(aiMode?['맥락은?','의미는?','이전 발언과 달라진 점은?']:[])])].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => onFollowUp(f)}
                  className="text-left text-[14px] text-[#171717] px-3.5 py-2 rounded-2xl border border-[#E5E5E5] hover:bg-[#F4F4F4] transition-colors"
                >
                  {f}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="px-2 py-2 min-h-[36px] text-xs rounded-lg hover:bg-[#F4F4F4] hover:text-[#171717] transition-colors">
      {children}
    </button>
  );
}
