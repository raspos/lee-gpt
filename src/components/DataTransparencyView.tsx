import React from 'react';
import { DataTransparencyDataset } from '../types';
import { EventTransparency } from './EventTransparency';

interface DataTransparencyViewProps {
  data: DataTransparencyDataset | null;
}

export const DataTransparencyView: React.FC<DataTransparencyViewProps> = ({
  data,
}) => {
  if (!data) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12 text-sm text-[#737373]">
        데이터를 불러오는 중입니다...
      </div>
    );
  }

  const { counts, collection_period } = data;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-10 text-[#171717]">
      {/* Header */}
      <header className="space-y-2 border-b border-[#E5E5E5] pb-5">
        <h1 className="text-2xl font-bold tracking-tight">데이터 및 방법론</h1>
        <p className="text-sm text-[#737373] leading-relaxed">
          이재명GPT는 대통령을 흉내 내거나 생성형 AI가 답변을 지어내는 챗봇이 아닙니다. 2025년 6월 4일 취임 이후 공개된 공식 발언 원문과 정부 정책 자료만 수집·검증하여 연결하는 독립 데이터저널리즘 서비스입니다.
        </p>
      </header>

      {data.event_based && <EventTransparency s={data.event_based} />}

      {/* 1. 핵심 수치 요약 */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">문서 기준 수집 현황 (이전 집계 방식)</h2>
        <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5] text-sm">
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">수집 대상 기간</span>
            <strong className="text-[#171717]">
              {collection_period.start_date} ~ {collection_period.end_date} (취임 이전 자료 포함:{' '}
              {collection_period.pre_inauguration_included_count}건)
            </strong>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">전체 수집 문서 수 (교차 중복 병합 후)</span>
            <strong className="text-[#171717]">
              {counts.total_documents.toLocaleString()}건 (중복 병합{' '}
              {counts.cross_agency_duplicates_merged.toLocaleString()}건)
            </strong>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">대통령 발언·지시 문단 수</span>
            <strong className="text-[#171717]">
              {counts.total_presidential_paragraphs.toLocaleString()}문단
            </strong>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">정책 지시 추출 건수</span>
            <strong className="text-[#171717]">
              문서 {counts.total_directive_documents.toLocaleString()}건 · 문단{' '}
              {counts.total_directive_paragraphs.toLocaleString()}건
            </strong>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">원문 URL 유효성 검증</span>
            <strong className="text-[#171717]">
              {counts.verified_urls_count.toLocaleString()} /{' '}
              {counts.total_documents.toLocaleString()}건
            </strong>
          </div>
        </div>
      </section>

      {/* 2. 출처별 수집 현황 */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">출처별 수집 현황</h2>
        <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5] text-sm">
          {data.by_source.map((s) => (
            <div
              key={s.source}
              className="py-2.5 flex items-center justify-between"
            >
              <span className="text-[#171717]">{s.source}</span>
              <strong className="text-[#171717]">
                {s.count.toLocaleString()}건
              </strong>
            </div>
          ))}
        </div>
      </section>

      {/* 3. 검색 및 분석 방법론 */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">검색 및 분석 방법론</h2>
        <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5]">
          {data.algorithms_and_formulas.map((af) => (
            <div key={af.name} className="py-3.5 space-y-1">
              <div className="text-sm font-semibold text-[#171717]">
                {af.name}
              </div>
              <div className="text-xs font-mono text-[#737373] bg-[#F9F9F9] px-2.5 py-1.5 rounded-lg overflow-x-auto">
                {af.formula}
              </div>
              <p className="text-xs text-[#737373] leading-relaxed">
                {af.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. 수집 범위의 한계 및 제외 기준 */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">수집 범위 및 제외 기준</h2>
        <ul className="space-y-2 text-xs sm:text-sm text-[#737373] list-disc pl-5">
          {data.limitations_and_exclusions.map((lim, idx) => (
            <li key={idx} className="leading-relaxed">
              {lim}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};
