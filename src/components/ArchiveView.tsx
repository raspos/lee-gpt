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
  const [eventFilter, setEventFilter] = useState<string>('');
  const [onlyDirectives, setOnlyDirectives] = useState<boolean>(
    initialFilterMode === 'directives'
  );
  const [onlyNumbers, setOnlyNumbers] = useState<boolean>(initialFilterMode === 'numbers');
  const [showStatsBenchmarks, setShowStatsBenchmarks] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const pageSize = 20;

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim();
    const terms = q.split(/\s+/).filter(Boolean);

    return documents.filter((d) => {
      if (d.speech_date < dateFrom || d.speech_date > dateTo) return false;
      if (selectedCategory && !d.policy_major.includes(selectedCategory)) return false;
      if (selectedSpeechType && d.speech_type !== selectedSpeechType) return false;
      if (selectedMinistry && !d.mentioned_orgs.includes(selectedMinistry)) return false;
      if (
        eventFilter &&
        !d.event_name.includes(eventFilter) &&
        !d.title.includes(eventFilter)
      ) {
        return false;
      }
      if (onlyDirectives && !d.is_directive) return false;
      if (onlyNumbers && d.mentioned_numbers.length === 0) return false;

      if (q) {
        const hay = `${d.title} ${d.event_name} ${d.preview_quote} ${d.keywords.join(' ')} ${d.mentioned_orgs.join(' ')} ${d.mentioned_numbers.join(' ')}`;
        if (searchMode === 'exact') {
          if (!hay.includes(q)) return false;
        } else if (searchMode === 'multi_and') {
          if (!terms.every((t) => hay.includes(t))) return false;
        } else {
          // Natural / OR with synonym awareness
          if (!terms.some((t) => hay.includes(t))) return false;
        }
      }
      return true;
    });
  }, [
    documents,
    searchQuery,
    searchMode,
    dateFrom,
    dateTo,
    selectedCategory,
    selectedSpeechType,
    selectedMinistry,
    eventFilter,
    onlyDirectives,
    onlyNumbers,
  ]);

  const totalPages = Math.max(Math.ceil(filteredDocs.length / pageSize), 1);
  const currentSlice = filteredDocs.slice((page - 1) * pageSize, page * pageSize);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSearchMode('natural');
    setDateFrom('2025-06-04');
    setDateTo('2026-11-29');
    setSelectedCategory('');
    setSelectedSpeechType('');
    setSelectedMinistry('');
    setEventFilter('');
    setOnlyDirectives(false);
    setOnlyNumbers(false);
    setPage(1);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      {/* Header */}
      <header className="border-b-2 border-neutral-950 pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <span className="text-xs font-mono uppercase tracking-widest text-neutral-500">
            ARCHIVE · PRESIDENTIAL SPEECHES & OFFICIAL RECORDS DATABASE
          </span>
          <h1 className="text-3xl sm:text-4xl font-bold text-neutral-950 mt-1">
            발언 기록 — 대통령 공개 발언 디지털 아카이브
          </h1>
          <p className="text-xs sm:text-sm text-neutral-600 mt-1">
            2025년 6월 4일 취임 이후 대통령실 연설문·브리핑·대한민국 정책브리핑·공식 SNS 원문{' '}
            {documents.length.toLocaleString()}건을 다차원 조건으로 검색합니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowStatsBenchmarks(!showStatsBenchmarks)}
          className={`px-4 py-2 text-xs font-mono border transition-colors self-start md:self-end ${
            showStatsBenchmarks
              ? 'bg-neutral-950 text-white border-neutral-950'
              : 'bg-white text-neutral-900 border-neutral-900 hover:bg-neutral-100'
          }`}
        >
          {showStatsBenchmarks
            ? '▲ 13대 공식 통계 대조 패널 닫기'
            : '▼ 공식 통계 연계 및 대통령 언급 수치 검증 (13대 지표)'}
        </button>
      </header>

      {/* SECTION 11: OFFICIAL STATISTICS VERIFICATION PANEL */}
      {showStatsBenchmarks && statsData && (
        <section className="border-2 border-neutral-950 p-5 sm:p-6 bg-neutral-50 space-y-6">
          <div className="border-b border-neutral-900 pb-3">
            <h2 className="text-xl font-bold text-neutral-950">
              공식 통계 연계 및 숫자 발언 검증 (한국은행 ECOS · 통계청 KOSIS)
            </h2>
            <p className="text-xs text-neutral-700 mt-1">{statsData.verification_principle}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {statsData.indicators.map((ind) => {
              const latest = ind.official_series[ind.official_series.length - 1];
              return (
                <div key={ind.stat_id} className="border border-neutral-300 bg-white p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2 border-b border-neutral-200 pb-2">
                    <div>
                      <span className="text-xs font-mono text-neutral-500">
                        [{ind.policy_major}] {ind.category}
                      </span>
                      <h3 className="text-sm font-bold text-neutral-950">{ind.indicator_name}</h3>
                    </div>
                    <a
                      href={ind.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-mono underline text-neutral-700 shrink-0"
                    >
                      {ind.source_org.split(' ')[0]} ↗
                    </a>
                  </div>

                  <div className="text-xs space-y-1 bg-neutral-50 p-2.5 border border-neutral-200">
                    <div className="font-mono">
                      <strong>최신 공식 통계:</strong>{' '}
                      {latest ? `${latest.period} 기준 ${latest.value} (${latest.unit || ind.unit})` : '공식 통계표 참조'}
                    </div>
                    <div>
                      <strong>모집단·정의:</strong> {ind.population}
                    </div>
                    <div>
                      <strong>계절조정 여부:</strong> {ind.seasonal_adjustment}
                    </div>
                    <div className="text-neutral-600 pt-1 border-t border-neutral-200">
                      <strong>대조 유의사항:</strong> {ind.comparison_caution}
                    </div>
                  </div>

                  {/* Recent official time series pills */}
                  {ind.official_series.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                      {ind.official_series.slice(-5).map((pt) => (
                        <span
                          key={pt.period}
                          className="px-2 py-0.5 bg-neutral-100 border border-neutral-200"
                        >
                          {pt.period}: <strong>{pt.value}</strong>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Matched Presidential Numeric Statements */}
                  {ind.matched_presidential_statements.length > 0 && (
                    <div className="pt-2 border-t border-neutral-200 space-y-2">
                      <span className="text-xs font-mono font-bold text-neutral-800 block">
                        관련 수치 포함 대통령 실제 발언 ({ind.matched_presidential_statements.length}건):
                      </span>
                      {ind.matched_presidential_statements.slice(0, 2).map((stmt) => (
                        <div
                          key={stmt.paragraph_id}
                          onClick={() => onOpenDocument(stmt.doc_id, stmt.extracted_numbers[0])}
                          className="text-xs p-2 border border-neutral-200 hover:border-neutral-950 cursor-pointer"
                        >
                          <div className="flex items-center justify-between font-mono text-[11px] text-neutral-500 mb-0.5">
                            <span>{stmt.speech_date}</span>
                            <span>언급 수치: {stmt.extracted_numbers.join(', ')}</span>
                          </div>
                          <p className="text-neutral-900 line-clamp-2">{stmt.statement_text}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* MULTI-DIMENSIONAL SEARCH & FILTER PANEL (Section 9-1 All 11 Search Features) */}
      <section className="border border-neutral-300 p-5 bg-neutral-50 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-7 flex border border-neutral-900 bg-white">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="검색어 입력 (자연어, 단일/복수 키워드, 정확한 인용 문구 검색)"
              aria-label="아카이브 검색어 입력"
              className="w-full px-3.5 py-2.5 text-sm focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                className="px-3 text-xs font-mono text-neutral-500 hover:text-neutral-950"
              >
                지우기
              </button>
            )}
          </div>

          {/* Search Mode Radio Buttons */}
          <div className="lg:col-span-5 flex flex-wrap items-center gap-2 text-xs">
            {[
              { id: 'natural', label: '자연어·키워드(OR)' },
              { id: 'multi_and', label: '복수 키워드(AND)' },
              { id: 'exact', label: '정확한 문구 일치' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setSearchMode(m.id as typeof searchMode);
                  setPage(1);
                }}
                className={`px-3 py-2 border font-medium ${
                  searchMode === m.id
                    ? 'bg-neutral-950 text-white border-neutral-950'
                    : 'bg-white text-neutral-800 border-neutral-300'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Filter Row 2: Date Range, Category, Speech Type, Ministry, Event */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="font-mono text-neutral-500 block mb-1">날짜 범위 (취임 이후)</label>
            <div className="flex items-center gap-1">
              <input
                type="date"
                min="2025-06-04"
                max="2026-12-31"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="w-full border border-neutral-300 px-2 py-1.5 bg-white font-mono"
              />
              <span>~</span>
              <input
                type="date"
                min="2025-06-04"
                max="2026-12-31"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="w-full border border-neutral-300 px-2 py-1.5 bg-white font-mono"
              />
            </div>
          </div>

          <div>
            <label className="font-mono text-neutral-500 block mb-1">정책 분야별 (19대 분류)</label>
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setPage(1);
              }}
              className="w-full border border-neutral-300 px-2.5 py-1.5 bg-white"
            >
              <option value="">전체 정책 분야</option>
              {taxonomy?.categories.map((c) => (
                <option key={c.id} value={c.major}>
                  {c.major} ({c.subcategories.join('·')})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="font-mono text-neutral-500 block mb-1">발언 유형별 (10대 유형)</label>
            <select
              value={selectedSpeechType}
              onChange={(e) => {
                setSelectedSpeechType(e.target.value);
                setPage(1);
              }}
              className="w-full border border-neutral-300 px-2.5 py-1.5 bg-white"
            >
              <option value="">전체 발언 유형</option>
              {SPEECH_TYPES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="font-mono text-neutral-500 block mb-1">담당 부처·기관별</label>
            <select
              value={selectedMinistry}
              onChange={(e) => {
                setSelectedMinistry(e.target.value);
                setPage(1);
              }}
              className="w-full border border-neutral-300 px-2.5 py-1.5 bg-white"
            >
              <option value="">전체 언급 부처·기관</option>
              {taxonomy?.ministries.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="font-mono text-neutral-500 block mb-1">행사명 검색</label>
            <input
              type="text"
              value={eventFilter}
              onChange={(e) => {
                setEventFilter(e.target.value);
                setPage(1);
              }}
              placeholder="예: 국무회의, APEC, 간담회"
              className="w-full border border-neutral-300 px-2.5 py-1.5 bg-white"
            />
          </div>
        </div>

        {/* Filter Row 3: Directives Only & Numbers Included Checkboxes */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-200 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-neutral-900">
              <input
                type="checkbox"
                checked={onlyDirectives}
                onChange={(e) => {
                  setOnlyDirectives(e.target.checked);
                  setPage(1);
                }}
                className="accent-neutral-950"
              />
              <span>지시성 발언만 검색 (대책 마련·제도 개선·기한 설정 등)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-neutral-900">
              <input
                type="checkbox"
                checked={onlyNumbers}
                onChange={(e) => {
                  setOnlyNumbers(e.target.checked);
                  setPage(1);
                }}
                className="accent-neutral-950"
              />
              <span>숫자·통계 수치가 포함된 발언만 검색</span>
            </label>
          </div>

          <div className="flex items-center gap-4 font-mono">
            <span>
              검색 결과: <strong className="text-neutral-950">{filteredDocs.length.toLocaleString()}</strong>건
            </span>
            <button
              type="button"
              onClick={handleResetFilters}
              className="underline text-neutral-700 hover:text-black"
            >
              전체 조건 초기화
            </button>
          </div>
        </div>
      </section>

      {/* RESULTS LIST */}
      <section className="divide-y divide-neutral-200 border-t-2 border-b border-neutral-950">
        {currentSlice.length > 0 ? (
          currentSlice.map((doc) => (
            <article key={doc.doc_id} className="py-5 hover:bg-neutral-50/70 transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <span className="font-bold text-neutral-950">{doc.speech_date}</span>
                  <span className="px-2 py-0.5 bg-neutral-100 text-neutral-800 font-sans">
                    {doc.speech_type}
                  </span>
                  {doc.is_directive && (
                    <span className="px-2 py-0.5 bg-neutral-950 text-white font-sans font-semibold">
                      지시 ({doc.directive_types.slice(0, 2).join('·')})
                    </span>
                  )}
                  <span className="text-neutral-500">{doc.source_org}</span>
                  <span className="text-neutral-400">({doc.paragraph_count}개 문단)</span>
                </div>
                <div className="flex items-center gap-3 text-xs font-mono">
                  <button
                    type="button"
                    onClick={() => onOpenDocument(doc.doc_id, searchQuery.trim())}
                    className="px-2.5 py-1 bg-neutral-950 text-white hover:bg-neutral-800 font-sans font-medium"
                  >
                    상세·문단별 탐색
                  </button>
                  <a
                    href={doc.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline text-neutral-600 hover:text-neutral-950"
                  >
                    공식 원문 ↗
                  </a>
                </div>
              </div>

              <h2
                onClick={() => onOpenDocument(doc.doc_id, searchQuery.trim())}
                className="text-base sm:text-lg font-bold text-neutral-950 hover:underline cursor-pointer mb-2"
              >
                {doc.title}
              </h2>

              <p className="text-xs sm:text-sm text-neutral-700 leading-relaxed mb-3 line-clamp-3">
                {doc.preview_quote}
              </p>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {doc.policy_major.map((cat) => (
                  <span
                    key={cat}
                    className="px-2 py-0.5 bg-neutral-100 text-neutral-900 font-semibold"
                  >
                    {cat}
                  </span>
                ))}
                {doc.keywords.slice(0, 5).map((kw) => (
                  <span key={kw} className="px-2 py-0.5 text-neutral-500">
                    #{kw}
                  </span>
                ))}
                {doc.mentioned_orgs.slice(0, 4).map((org) => (
                  <span
                    key={org}
                    className="px-2 py-0.5 border border-neutral-300 text-neutral-700"
                  >
                    부처: {org}
                  </span>
                ))}
                {doc.mentioned_numbers.slice(0, 4).map((num) => (
                  <span
                    key={num}
                    className="px-2 py-0.5 border border-neutral-300 font-mono text-neutral-800"
                  >
                    수치: {num}
                  </span>
                ))}
                {doc.deadlines.map((dl) => (
                  <span
                    key={dl}
                    className="px-2 py-0.5 bg-neutral-900 text-white font-mono"
                  >
                    기한: {dl}
                  </span>
                ))}
              </div>
            </article>
          ))
        ) : (
          <div className="py-16 text-center text-sm text-neutral-500">
            지정하신 필터 조건에 일치하는 발언 문서가 없습니다. 검색어나 날짜·분류 필터를 조정해
            보세요.
          </div>
        )}
      </section>

      {/* PAGINATION */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2 font-mono text-xs">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-2 border border-neutral-300 disabled:opacity-40 hover:border-neutral-950"
          >
            ← 이전
          </button>
          <span className="px-4 py-2">
            페이지 <strong>{page}</strong> / {totalPages} (총 {filteredDocs.length.toLocaleString()}건)
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-3 py-2 border border-neutral-300 disabled:opacity-40 hover:border-neutral-950"
          >
            다음 →
          </button>
        </div>
      )}
    </div>
  );
};
