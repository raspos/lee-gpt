import React, { useMemo, useState } from 'react';
import { TaxonomyConfig } from '../searchEngine';
import { DocumentMeta, StatsVerificationDataset } from '../types';

interface ArchiveViewProps {
  documents: DocumentMeta[];
  taxonomy: TaxonomyConfig | null;
  statsData: StatsVerificationDataset | null;
  initialFilterMode?: string;
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
}

const SPEECH_TYPES = [
  '취임사 및 주요 연설',
  '국무회의 모두발언',
  '국무회의 토론 및 지시',
  '부처 업무보고',
  '기자회견',
  '현장 방문 및 간담회',
  '경제 관련 회의',
  '외교 정상회담 및 공동 기자회견',
  '공식 담화문',
  '공식 SNS 메시지',
];

export const ArchiveView: React.FC<ArchiveViewProps> = ({
  documents,
  taxonomy,
  statsData,
  initialFilterMode,
  onOpenDocument,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchMode, setSearchMode] = useState<'natural' | 'exact' | 'multi_and'>('natural');
  const [dateFrom, setDateFrom] = useState<string>('2025-06-04');
  const [dateTo, setDateTo] = useState<string>('2026-11-29');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [selectedSpeechType, setSelectedSpeechType] = useState<string>('');
  const [selectedMinistry, setSelectedMinistry] = useState<string>('');
  const [onlyDirectives, setOnlyDirectives] = useState<boolean>(
    initialFilterMode === 'directives'
  );
  const [onlyNumbers, setOnlyNumbers] = useState<boolean>(
    initialFilterMode === 'numbers'
  );
  const [showStatsBenchmarks, setShowStatsBenchmarks] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const pageSize = 20;

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim();
    const terms = q.split(/\s+/).filter(Boolean);

    return documents.filter((d) => {
      if (d.speech_date < dateFrom || d.speech_date > dateTo) return false;
      if (selectedCategory && !d.policy_major.includes(selectedCategory))
        return false;
      if (selectedSpeechType && d.speech_type !== selectedSpeechType)
        return false;
      if (selectedMinistry && !d.mentioned_orgs.includes(selectedMinistry))
        return false;
      if (onlyDirectives && !d.is_directive) return false;
      if (onlyNumbers && d.mentioned_numbers.length === 0) return false;

      if (q) {
        const hay = `${d.title} ${d.event_name} ${d.preview_quote} ${d.keywords.join(
          ' '
        )} ${d.mentioned_orgs.join(' ')} ${d.mentioned_numbers.join(' ')}`;
        if (searchMode === 'exact') {
          if (!hay.includes(q)) return false;
        } else if (searchMode === 'multi_and') {
          if (!terms.every((t) => hay.includes(t))) return false;
        } else {
          if (!terms.some((t) => hay.includes(t))) return false;
        }
      }
      return true;
    }).sort((a, b) => b.speech_date.localeCompare(a.speech_date));
  }, [
    documents,
    searchQuery,
    searchMode,
    dateFrom,
    dateTo,
    selectedCategory,
    selectedSpeechType,
    selectedMinistry,
    onlyDirectives,
    onlyNumbers,
  ]);

  const totalPages = Math.max(Math.ceil(filteredDocs.length / pageSize), 1);
  const currentSlice = filteredDocs.slice(
    (page - 1) * pageSize,
    page * pageSize
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    setSearchMode('natural');
    setDateFrom('2025-06-04');
    setDateTo('2026-11-29');
    setSelectedCategory('');
    setSelectedSpeechType('');
    setSelectedMinistry('');
    setOnlyDirectives(false);
    setOnlyNumbers(false);
    setPage(1);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-8 text-[#171717]">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 border-b border-[#E5E5E5] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">발언 아카이브</h1>
          <p className="text-xs text-[#737373] mt-1">
            2025.06.04 취임 이후 공개 발언 원문 {documents.length.toLocaleString()}건
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowStatsBenchmarks(!showStatsBenchmarks)}
          className="text-xs text-[#171717] underline underline-offset-2 self-start sm:self-auto"
        >
          {showStatsBenchmarks
            ? '공식 통계 대조 닫기'
            : '공식 통계 연계 및 숫자 검증 (13대 지표)'}
        </button>
      </header>

      {/* Collapsible Official Statistics Verification */}
      {showStatsBenchmarks && statsData && (
        <section className="p-4 rounded-xl bg-[#F9F9F9] border border-[#E5E5E5] space-y-4">
          <div className="text-xs text-[#737373] leading-relaxed">
            {statsData.verification_principle}
          </div>
          <div className="divide-y divide-[#E5E5E5]">
            {statsData.indicators.map((ind) => {
              const latest =
                ind.official_series[ind.official_series.length - 1];
              return (
                <div key={ind.stat_id} className="py-3 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm text-[#171717]">
                      [{ind.category}] {ind.indicator_name}
                    </strong>
                    <a
                      href={ind.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#737373] underline hover:text-[#171717]"
                    >
                      {ind.source_org} ↗
                    </a>
                  </div>
                  <div className="text-[#171717]">
                    최신 관측치:{' '}
                    {latest
                      ? `${latest.period} 기준 ${latest.value} (${
                          latest.unit || ind.unit
                        })`
                      : '공식 통계표 참조'}{' '}
                    · {ind.seasonal_adjustment}
                  </div>
                  <p className="text-[#737373]">{ind.comparison_caution}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Filter Panel */}
      <section className="space-y-3 bg-[#F9F9F9] p-4 rounded-2xl border border-[#E5E5E5]">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="키워드 또는 인용 문구 검색..."
            aria-label="아카이브 검색어 입력"
            className="flex-1 rounded-xl border border-[#E5E5E5] bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#171717] placeholder:text-[#737373] focus:outline-none focus:border-[#737373]"
          />
          <div className="flex gap-1.5 text-xs shrink-0">
            {[
              { id: 'natural', label: '자연어' },
              { id: 'multi_and', label: '모두 포함' },
              { id: 'exact', label: '정확한 문구' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setSearchMode(m.id as typeof searchMode);
                  setPage(1);
                }}
                className={`px-3 py-2 rounded-xl font-medium ${
                  searchMode === m.id
                    ? 'bg-[#171717] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] text-[#737373] border border-[#E5E5E5]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <select
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-[#171717]"
          >
            <option value="">전체 정책 분야</option>
            {taxonomy?.categories.map((c) => (
              <option key={c.id} value={c.major}>
                {c.major}
              </option>
            ))}
          </select>

          <select
            value={selectedSpeechType}
            onChange={(e) => {
              setSelectedSpeechType(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-[#171717]"
          >
            <option value="">전체 발언 유형</option>
            {SPEECH_TYPES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={selectedMinistry}
            onChange={(e) => {
              setSelectedMinistry(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-[#171717]"
          >
            <option value="">전체 언급 부처</option>
            {taxonomy?.ministries.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[#737373]">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#171717]">
              <input
                type="checkbox"
                checked={onlyDirectives}
                onChange={(e) => {
                  setOnlyDirectives(e.target.checked);
                  setPage(1);
                }}
                className="accent-[#171717]"
              />
              <span>지시성 발언만</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#171717]">
              <input
                type="checkbox"
                checked={onlyNumbers}
                onChange={(e) => {
                  setOnlyNumbers(e.target.checked);
                  setPage(1);
                }}
                className="accent-[#171717]"
              />
              <span>수치 포함 발언만</span>
            </label>
          </div>

          <div className="flex items-center gap-3">
            <span>
              검색 결과{' '}
              <strong className="text-[#171717]">
                {filteredDocs.length.toLocaleString()}
              </strong>
              건
            </span>
            <button
              type="button"
              onClick={handleResetFilters}
              className="underline hover:text-[#171717]"
            >
              초기화
            </button>
          </div>
        </div>
      </section>

      {/* Results List */}
      <section className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5]">
        {currentSlice.length > 0 ? (
          currentSlice.map((doc) => (
            <article key={doc.doc_id} className="py-4 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#737373]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#171717]">
                    {doc.speech_date}
                  </span>
                  <span>·</span>
                  <span>{doc.speech_type}</span>
                  <span>·</span>
                  <span>{doc.source_org}</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenDocument(doc.doc_id, searchQuery.trim())
                    }
                    className="text-[#171717] font-medium underline underline-offset-2"
                  >
                    상세·문단별 탐색
                  </button>
                  <a
                    href={doc.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-[#171717]"
                  >
                    원문 ↗
                  </a>
                </div>
              </div>

              <h2
                onClick={() => onOpenDocument(doc.doc_id, searchQuery.trim())}
                className="text-base font-semibold text-[#171717] hover:underline cursor-pointer"
              >
                {doc.title}
              </h2>

              <p className="text-sm text-[#737373] leading-relaxed line-clamp-2">
                {doc.preview_quote}
              </p>
            </article>
          ))
        ) : (
          <div className="py-12 text-center text-sm text-[#737373]">
            조건에 일치하는 발언 문서가 없습니다.
          </div>
        )}
      </section>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 text-xs text-[#737373]">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1.5 rounded-lg border border-[#E5E5E5] disabled:opacity-40 text-[#171717]"
          >
            이전
          </button>
          <span>
            <strong className="text-[#171717]">{page}</strong> / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-3 py-1.5 rounded-lg border border-[#E5E5E5] disabled:opacity-40 text-[#171717]"
          >
            다음
          </button>
        </div>
      )}
    </div>
  );
};
