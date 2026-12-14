import React from 'react';
import { DataTransparencyDataset } from '../types';
import { EventTransparency } from './EventTransparency';
import { collectionTime } from '../utils/collectionTime';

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

      <section className="space-y-2 text-sm" aria-label="갱신 시각과 수집 상태">
        <p>공개 데이터 생성: {collectionTime(data.generated_at)}</p>
        <p>수집 절차 종료: {collectionTime(data.collection_completed_at)} · {data.collection_status === 'ok' ? '수집 기록 정상' : data.collection_status === 'partial' ? '일부 출처 갱신 제한' : '전체 수집 완료 여부 확인 필요'}</p>
        {data.source_coverage && <p>이번 실행에서 수집을 확인한 출처 {data.source_coverage.observed}/{data.source_coverage.expected}개</p>}
        <p>출처별 마지막 수집 기록: {collectionTime(data.collection_last_attempt_at)}</p>
        <p>원자료 최신 기준일: {data.source_reference_date || '기록 없음'} · 검증된 발언 최신일: {data.event_based?.updated_at || '기록 없음'}</p>
        <p className="text-xs text-[#737373]">생성 시각은 새 원자료 수집 성공을 뜻하지 않습니다. 예약은 매일 09:00·21:00 KST이며 GitHub Actions 전달 지연이나 누락이 발생할 수 있습니다.</p>
        {data.collection_run?.url && <a className="underline" href={data.collection_run.url} target="_blank" rel="noreferrer">마지막 수집 실행 기록</a>}
        {data.collection_run?.note && <p className="text-xs text-[#737373]">{data.collection_run.note}</p>}
        <div className="divide-y divide-[#E5E5E5]">
          {data.collection_logs.map(log => <div key={log.source} className="py-2">
            <p>{log.source} · {log.status}{log.fetched != null && <> · 수집 {log.fetched.toLocaleString()}건</>}{log.added != null && <> · 신규 {log.added.toLocaleString()}건</>}</p>
            <p className="text-xs text-[#737373]">시도: {collectionTime(log.last_run)} · 마지막 성공: {collectionTime(log.last_success)}</p>
            {log.note && <p className="text-xs text-[#737373]">{log.note}</p>}
          </div>)}
        </div>
      </section>

      {data.event_based && <EventTransparency s={data.event_based} />}

      {/* 1. 핵심 수치 요약 */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">문서 기준 수집 현황 (이전 집계 방식)</h2>
        <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5] text-sm">
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">보존 원자료 기간</span>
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
