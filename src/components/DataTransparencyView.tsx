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
          2025년 6월 4일 취임 이후 대통령의 공식 발언록, 브리핑, 직접 작성한 SNS와 연합뉴스 보도를 수집합니다. 공식 자료와 보도 단독 기록은 구분하며, 발언 수에는 수집 범위와 보도량의 변화도 영향을 줍니다.
        </p>
        <p className="text-sm text-[#525252] leading-relaxed">
          기본 검색은 브라우저에서 공개 색인과 사전 계산 결과를 조회합니다. AI 심층 분석을 선택하면 질문, 필요한 최근 대화와 기간·주제 조건, 선별한 발언 및 집계가 분석 서버를 거쳐 OpenAI로 전달될 수 있습니다. 연결이나 분석에 실패하면 기본 검색 결과를 제공합니다. 민감한 정보는 입력하지 마세요.
        </p>
      </header>

      <section className="space-y-2 text-sm" aria-label="갱신 시각과 수집 상태">
        <p>공개 데이터 생성: {collectionTime(data.generated_at)}</p>
        <p>마지막 전체 수집 절차 종료: {collectionTime(data.collection_completed_at)} · {data.collection_status === 'ok' ? '수집 기록 정상' : data.collection_status === 'partial' ? '일부 출처 갱신 제한' : '전체 수집 완료 여부 확인 필요'}</p>
        {data.source_coverage && <p>이번 실행에서 수집을 확인한 출처 {data.source_coverage.observed}/{data.source_coverage.expected}개</p>}
        <p>출처별 마지막 수집 기록: {collectionTime(data.collection_last_attempt_at)}</p>
        <p>원자료 최신 기준일: {data.source_reference_date || '기록 없음'} · 검증된 발언 최신일: {data.event_based?.updated_at || '기록 없음'}</p>
        <p className="text-xs text-[#737373]">생성 시각은 새 원자료 수집 성공을 뜻하지 않습니다. 예약은 매일 09:00·21:00 KST이며 GitHub Actions 전달 지연이나 누락이 발생할 수 있습니다.</p>
        {data.collection_run?.url && <a className="underline" href={data.collection_run.url} target="_blank" rel="noreferrer">마지막 수집 실행 기록</a>}
        {data.collection_run?.note && <p className="text-xs text-[#737373]">{data.collection_run.note}</p>}
        <p className="text-xs leading-relaxed text-[#525252]">
          {data.collection_run?.mode === 'incremental' && '최근 목록만 확인한 증분 수집입니다. '}
          공식 X 원본과 대통령실 SNS 게시판의 수집 범위는 다릅니다. 영상 자막 {data.event_based?.counts.video_transcripts ?? 0}건 · ECOS는 인증키와 응답 상태에 따라 갱신 · KOSIS 직접 수집 미지원
        </p>
        {data.x_sync && <div className="space-y-1 border-l-2 border-[#D4D4D4] pl-3 text-xs leading-relaxed">
          <p className="font-medium">공식 X 공개 원문 · {collectionTime(data.x_sync.checked_at)} 확인
            {Date.now() - Date.parse(data.x_sync.checked_at) > 48 * 3600_000 ? ' · 48시간 이상 갱신 지연' :
              data.x_sync.status === 'failed' ? ' · 수집 실패' : data.x_sync.status === 'partial' ? ' · 일부 수집' : ''}</p>
          <p>이번에 확보한 게시물 {data.x_sync.added}건 · 검증 보류 후보 {data.x_sync.pending}건 · 공유 목록 {data.x_sync.published}건</p>
          <p>공개 목록에서 찾은 글은 X 임베드나 FxTwitter·vxTwitter 등을 통해 작성자와 게시물 번호, 본문을 확인합니다. 짧은 한마디도 직접 쓴 글로 확인되면 발언에 포함합니다.</p>
          <p>링크·사진·영상만 올린 경우에도 게시물은 보존합니다. 직접 쓴 설명이 없으면 발언 검색과 통계에서 제외합니다. 공유한 기사의 제목과 본문, 운영자 공지, 중복 발언도 따로 걸러냅니다.</p>
          <p>공개 목록에 없는 글도 있을 수 있습니다. <a className="underline" href="https://leex.databrew.co.kr/" target="_blank" rel="noreferrer">이재명 X 트래커</a>의 반응 수와 AI 분석은 별도로 갱신됩니다.</p>
        </div>}
        <div className="divide-y divide-[#E5E5E5]">
          {data.collection_logs.map(log => <div key={log.source} className="py-2">
            <p>{log.source === '대통령 공식 X' ? '대통령 공식 X (트래커 공개 원장)' : log.source} · {log.status}{log.fetched != null && <> · 수집 {log.fetched.toLocaleString()}건</>}{log.added != null && <> · 신규 {log.added.toLocaleString()}건</>}</p>
            <p className="text-xs text-[#737373]">시도: {collectionTime(log.last_run)} · 마지막 성공: {collectionTime(log.last_success)}</p>
            {log.observation !== 'observed' && log.observation !== 'supplemental' && log.observation !== 'unchanged' && <p className="text-xs font-medium">이번 실행에서 새 자료 미확보 · {log.last_success ? '마지막 성공 이후 수집 공백 가능' : '성공 기록 없음'}</p>}
            {log.note && <p className="text-xs text-[#737373] [overflow-wrap:anywhere]">{log.note}</p>}
          </div>)}
        </div>
      </section>

      {data.event_based && <EventTransparency s={data.event_based} />}

      {/* 1. 핵심 수치 요약 */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">사전 분류 후 문서와 발언 후보</h2>
        <p className="text-sm text-[#525252]">화자 재검증과 개별 발언 중복 제거 전 수치입니다. 후보 문단이 없는 문서는 제외합니다.</p>
        <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5] text-sm">
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">보존 원자료 기간</span>
            <strong className="text-[#171717]">
              {collection_period.start_date} ~ {collection_period.end_date} (취임 이전 자료 포함:{' '}
              {collection_period.pre_inauguration_included_count}건)
            </strong>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">발언 후보가 포함된 문서</span>
            <strong className="text-[#171717]">
              {counts.total_documents.toLocaleString()}건 (이 중 중복을 병합한 문서{' '}
              {counts.cross_agency_duplicates_merged.toLocaleString()}건)
            </strong>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">재검증 전 발언 후보</span>
            <strong className="text-[#171717]">
              {counts.total_presidential_paragraphs.toLocaleString()}문단
            </strong>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">정책 지시 후보</span>
            <strong className="text-[#171717]">
              문서 {counts.total_directive_documents.toLocaleString()}건 · 문단{' '}
              {counts.total_directive_paragraphs.toLocaleString()}건
            </strong>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <span className="text-[#737373]">원문 URL 수록</span>
            <strong className="text-[#171717]">
              {counts.verified_urls_count.toLocaleString()} /{' '}
              {counts.total_documents.toLocaleString()}건
            </strong>
          </div>
        </div>
      </section>

      {/* 2. 출처별 수집 현황 */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">발언 후보가 포함된 문서의 대표 출처</h2>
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
