import React, { useEffect, useState } from 'react';
import { DocumentMeta, TrackedPolicy } from '../types';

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
  const [fullDoc, setFullDoc] = useState<DocumentMeta | null>(null);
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
    setLoading(true);
    fetch(`./data/chunks/docs_${monthKey}.json`)
      .then((res) => res.json())
      .then((chunkMap) => {
        if (chunkMap && chunkMap[docMeta.doc_id]) {
          setFullDoc(chunkMap[docMeta.doc_id]);
        } else {
          setFullDoc(docMeta);
        }
      })
      .catch(() => {
        setFullDoc(docMeta);
      })
      .finally(() => setLoading(false));
  }, [docMeta]);

  if (!docMeta) return null;

  const target = fullDoc || docMeta;
  const paragraphs = (target.full_text || target.preview_quote || '')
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
    .filter((tp) => target.policy_major.includes(tp.policy_major))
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
              <span>행사: {target.event_name}</span>
              <span>|</span>
              <span>장소: {target.location}</span>
              <span>|</span>
              <span>출처: {target.source_org}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-neutral-950 mb-4">
              {target.title}
            </h2>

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
                  공식 원문 링크 ↗
                </a>
                {target.secondary_urls?.map((sUrl, idx) => (
                  <a
                    key={sUrl}
                    href={sUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 border border-neutral-300 text-neutral-700 hover:border-neutral-950"
                  >
                    보조 공식 출처 {idx + 1} ↗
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
                <span className="font-bold text-neutral-900">주요 인용문 (Core Quotes)</span>
                <button
                  type="button"
                  onClick={() =>
                    handleCopyText(
                      `“${target.key_quotes![0]}” — 이재명 대통령 (${target.speech_date}, ${target.title}, ${target.url})`,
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
                발언 전문 — 문단 단위 탐색 ({paragraphs.length}개 문단)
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
                발언 전문 데이터를 불러오는 중...
              </div>
            ) : (
              <div className="space-y-4">
                {paragraphs.map((p, idx) => {
                  const pId = `${target.doc_id}-P${String(idx + 1).padStart(2, '0')}`;
                  return (
                    <div
                      key={pId}
                      className="p-3.5 border border-neutral-200 hover:border-neutral-400 transition-colors group"
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono text-neutral-400 mb-1.5">
                        <span>문단 #{idx + 1} ({pId})</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyText(
                              `“${p}” — 이재명 대통령 (${target.speech_date}, ${target.title}, ${target.url})`,
                              pId
                            )
                          }
                          className="text-neutral-600 hover:text-neutral-950 underline"
                        >
                          {copiedState === pId ? '이 문단 복사됨' : '이 문단 인용 복사'}
                        </button>
                      </div>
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
                연결된 후속 정책 이행 과제 (TRACKER)
              </h4>
              <div className="space-y-2">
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
