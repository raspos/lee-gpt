import React, { useEffect, useState } from 'react';
import { DocumentMeta, TrackedPolicy } from '../types';
import { isYonhap, sameOutletCount, sourceKind, sourceLabel } from '../engine/sourceLabels';

type Detail = DocumentMeta & {
  paragraph_ids?: string[];
  paragraphs?: { id: string; text: string; attribution: string; dir: boolean; speaker_name: string }[];
};

interface SpeechDetailModalProps {
  docMeta: DocumentMeta | null;
  highlightKeyword?: string;
  allDocuments: DocumentMeta[];
  trackerPolicies: TrackedPolicy[];
  onClose: () => void;
  onSelectDocument: (docId: string, highlightKeyword?: string) => void;
  onNavigateTracker: (policyId: string) => void;
}

export const SpeechDetailModal: React.FC<SpeechDetailModalProps> = ({
  docMeta,
  highlightKeyword,
  allDocuments,
  trackerPolicies,
  onClose,
  onSelectDocument,
  onNavigateTracker,
}) => {
  const [fullDoc, setFullDoc] = useState<Detail | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [localFilter, setLocalFilter] = useState<string>(highlightKeyword || '');
  const [copiedState, setCopiedState] = useState<string>('');

  useEffect(() => {
    setLocalFilter(highlightKeyword || '');
  }, [highlightKeyword]);

  useEffect(() => {
    if (!docMeta) {
      setFullDoc(null);
      return;
    }
    const monthKey = docMeta.speech_date.slice(0, 7);
    const controller = new AbortController();
    setLoading(true);
    fetch(`./data/chunks/docs_${monthKey}.json`, { signal: controller.signal })
      .then((res) => res.json())
      .then((chunkMap) => {
        if (chunkMap && chunkMap[docMeta.doc_id]) {
          setFullDoc(chunkMap[docMeta.doc_id]);
        } else {
          setFullDoc(docMeta);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFullDoc(docMeta);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [docMeta]);

  if (!docMeta) return null;

  const target: Detail = fullDoc?.doc_id === docMeta.doc_id ? fullDoc : docMeta;
  const kind = sourceKind(target);
  const label = sourceLabel(kind, target.attribution);
  const news = kind === 'news';
  const outletCount = sameOutletCount(target);
  const paragraphs = target.paragraphs?.map(p => p.text) ?? (target.full_text || target.preview_quote || '')
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const relatedDocs = allDocuments
    .filter(
      (d) =>
        d.doc_id !== target.doc_id &&
        d.policy_major.some((m) => target.policy_major.includes(m))
    )
    .slice(0, 4);

  const relatedTrackers = trackerPolicies
    .filter((tp) => tp.confirmed_speech_ids?.includes(target.doc_id))
    .slice(0, 3);

  const highlightText = (text: string, kw: string) => {
    const cleanKw = kw.trim();
    if (!cleanKw || cleanKw.length < 2) return text;
    const parts = text.split(new RegExp(`(${cleanKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
    return parts.map((part, i) =>
      part.toLowerCase() === cleanKw.toLowerCase() ? (
        <mark key={i} className="bg-neutral-950 text-white px-1">
          {part}
        </mark>
      ) : (
        part
      )
    );
  };

  const handleCopyText = (txt: string, key: string) => {
    navigator.clipboard?.writeText(txt);
    setCopiedState(key);
    setTimeout(() => setCopiedState(''), 2000);
  };

  const handleShareDoc = () => {
    const url = `${window.location.origin}${window.location.pathname}#archive/${target.doc_id}`;
    navigator.clipboard?.writeText(url);
    setCopiedState('share');
    setTimeout(() => setCopiedState(''), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-2 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="발언 상세 페이지"
    >
      <div className="bg-white border-2 border-neutral-950 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Modal Bar */}
        <div className="px-4 sm:px-6 py-3.5 bg-neutral-950 text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2 text-xs font-mono truncate">
            <span>{target.doc_id}</span>
            <span>·</span>
            <span>{target.speech_date}</span>
            <span>·</span>
            <span>{target.speech_type}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleShareDoc}
              className="px-2.5 py-1 border border-neutral-600 text-xs font-mono hover:bg-neutral-800"
            >
              {copiedState === 'share' ? '공유 URL 복사됨' : '공유하기'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="px-3 py-1 bg-white text-neutral-950 text-xs font-bold hover:bg-neutral-200"
            >
              닫기 ✕
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-8 overflow-y-auto space-y-6">
          {/* Header Meta */}
          <div className="border-b-2 border-neutral-950 pb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-neutral-600 mb-2">
              <strong className="text-neutral-950">{label}</strong>
              <span>{target.source_org}</span>
              {target.meeting_type && <span>회의 유형 · {target.meeting_type}</span>}
              {target.chair && <span>주재 · {target.chair}</span>}
              {target.author && <span>브리핑 작성 · {target.author}</span>}
              {!news && target.location && target.location !== '장소 미확인' && <span>장소 · {target.location}</span>}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-neutral-950 mb-4">
              {target.title}
            </h2>
            {news && (
              <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm leading-relaxed text-amber-950">
                <strong>공식 발언록 미확보</strong> · 이 문서에는 언론사가 전한 인용과 설명이 담겨 있습니다.
                {outletCount > 1 && <p>연합뉴스 기사 {outletCount}건은 동일 매체의 관련 보도입니다. 독립적인 출처는 1곳입니다.</p>}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {target.policy_major.map((cat) => (
                  <span
                    key={cat}
                    className="px-2.5 py-0.5 bg-neutral-950 text-white font-semibold"
                  >
                    분야: {cat}
                  </span>
                ))}
                {target.keywords.map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => setLocalFilter(localFilter === kw ? '' : kw)}
                    className={`px-2 py-0.5 border ${
                      localFilter === kw
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'border-neutral-300 text-neutral-700 hover:border-neutral-900'
                    }`}
                  >
                    #{kw}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <a
                  href={target.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 border border-neutral-950 text-neutral-950 hover:bg-neutral-950 hover:text-white transition-colors"
                >
                  {news ? '언론 보도 인용 · 연합뉴스 기사 원문' : label + ' 원문'} ↗
                </a>
                {target.secondary_urls?.map((sUrl, idx) => (
                  <a
                    key={sUrl}
                    href={sUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 border border-neutral-300 text-neutral-700 hover:border-neutral-950"
                  >
                    {isYonhap(sUrl) ? '언론 보도 인용 · 연합뉴스 관련 기사' : '관련 자료'} {idx + 1} ↗
                  </a>
                ))}
                {target.video_url && (
                  <a
                    href={target.video_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 border border-neutral-300 text-neutral-700 hover:border-neutral-950"
                  >
                    KTV 영상 아카이브 ↗
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Key Quotes Box */}
          {target.key_quotes && target.key_quotes.length > 0 && (
            <div className="bg-neutral-50 border-l-4 border-neutral-950 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-mono text-neutral-500">
                <span className="font-bold text-neutral-900">{news ? '연합뉴스가 인용한 대통령 발언' : '주요 인용문'}</span>
                <button
                  type="button"
                  onClick={() =>
                    handleCopyText(
                      `“${target.key_quotes![0]}” — ${label} · ${target.source_org} (${target.speech_date}, ${target.title}, ${target.url})`,
                      'main-quote'
                    )
                  }
                  className="underline text-neutral-800 hover:text-black"
                >
                  {copiedState === 'main-quote' ? '인용문 복사됨' : '인용문 복사'}
                </button>
              </div>
              {target.key_quotes.slice(0, 3).map((kq, idx) => (
                <blockquote
                  key={idx}
                  className="font-serif text-sm sm:text-base text-neutral-950 leading-relaxed"
                >
                  “{highlightText(kq, localFilter)}”
                </blockquote>
              ))}
            </div>
          )}

          {/* In-Document Paragraph Search & Paragraph-by-Paragraph Reader */}
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-900 pb-2 mb-4">
              <h3 className="text-base font-bold text-neutral-950">
                {news ? '보도 발췌' : kind === 'briefing' ? '브리핑 발췌' : '수록 문단'} ({paragraphs.length}개 문단)
              </h3>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={localFilter}
                  onChange={(e) => setLocalFilter(e.target.value)}
                  placeholder="원문 내 키워드 하이라이트..."
                  className="border border-neutral-300 px-2.5 py-1 text-xs focus:outline-none focus:border-neutral-900"
                />
                {localFilter && (
                  <button
                    type="button"
                    onClick={() => setLocalFilter('')}
                    className="text-xs font-mono text-neutral-500 hover:text-neutral-950"
                  >
                    해제
                  </button>
                )}
              </div>
            </div>

            {loading ? (
              <div className="py-8 text-xs font-mono text-neutral-500">
                문단을 불러오는 중…
              </div>
            ) : (
              <div className="space-y-4">
                {paragraphs.map((p, idx) => {
                  const row = target.paragraphs?.[idx];
                  const pId = row?.id || target.paragraph_ids?.[idx] || `발췌 ${idx + 1}`;
                  const paragraphLabel = sourceLabel(kind, row?.attribution ?? target.attribution);
                  return (
                    <div
                      key={pId}
                      className="p-3.5 border border-neutral-200 hover:border-neutral-400 transition-colors group"
                    >
                      <div className="flex flex-wrap gap-1 items-center justify-between text-xs text-neutral-600 mb-1.5">
                        <span>{paragraphLabel} · {pId}</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyText(
                              `${p}\n— ${paragraphLabel} · ${target.source_org} (${target.speech_date}, ${target.title}, ${target.url})`,
                              pId
                            )
                          }
                          className="text-neutral-600 hover:text-neutral-950 underline"
                        >
                          {copiedState === pId ? '복사됨' : '문단과 출처 복사'}
                        </button>
                      </div>
                      {row && <p className="mb-1.5 text-xs text-neutral-600">
                        {news || kind === 'briefing' ? '인용 대상' : '발언·작성'} · {row.speaker_name || '미확인'}
                        {news && (row.attribution === 'reported_indirect' ? ' · 간접 인용' : ' · 직접 인용')}
                        {row.dir ? ' · 대통령 지시' : ' · 지시 분류 없음'}
                      </p>}
                      <p className="text-sm sm:text-base text-neutral-900 leading-relaxed whitespace-pre-line">
                        {highlightText(p, localFilter)}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Linked Follow-up Policies & Related Speeches */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-neutral-300">
            <div>
              <h4 className="text-sm font-bold text-neutral-950 mb-2.5">
                이 발언과 직접 연결된 후속 정책
              </h4>
              <div className="space-y-2">
                {!relatedTrackers.length && <p className="text-sm text-neutral-600">직접 연결을 확인한 후속 정책이 없습니다.</p>}
                {relatedTrackers.map((tp) => (
                  <button
                    key={tp.policy_id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateTracker(tp.policy_id);
                    }}
                    className="w-full text-left p-2.5 border border-neutral-300 hover:border-neutral-950 text-xs flex items-center justify-between gap-2"
                  >
                    <span className="font-semibold text-neutral-900 truncate">{tp.title}</span>
                    <span className="px-1.5 py-0.5 bg-neutral-900 text-white font-mono shrink-0">
                      {tp.current_stage}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-sm font-bold text-neutral-950 mb-2.5">
                같은 정책 분야 관련 발언
              </h4>
              <div className="space-y-2">
                {relatedDocs.map((rd) => (
                  <button
                    key={rd.doc_id}
                    type="button"
                    onClick={() => onSelectDocument(rd.doc_id, localFilter)}
                    className="w-full text-left p-2.5 border border-neutral-200 hover:border-neutral-950 text-xs flex items-center justify-between gap-2"
                  >
                    <span className="truncate font-medium text-neutral-900">{rd.title}</span>
                    <span className="font-mono text-neutral-500 shrink-0">{rd.speech_date}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
