import React from 'react';
import { DataTransparencyDataset } from '../types';

interface DataTransparencyViewProps {
  data: DataTransparencyDataset | null;
}

export const DataTransparencyView: React.FC<DataTransparencyViewProps> = ({ data }) => {
  if (!data) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 text-sm font-mono text-neutral-500">
        데이터 검증 현황을 불러오는 중입니다...
      </div>
    );
  }

  const { counts, collection_period } = data;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-12">
      {/* Header */}
      <header className="border-b-2 border-neutral-950 pb-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-3">
          <div>
            <span className="text-xs font-mono uppercase tracking-widest text-neutral-500">
              DATA · COLLECTION COVERAGE, METHODOLOGY & QUALITY AUDIT
            </span>
            <h1 className="text-3xl sm:text-4xl font-bold text-neutral-950 mt-1">
              데이터 현황 — 수집 범위·방법론·검증 결과
            </h1>
          </div>
          <div className="text-xs font-mono text-neutral-600">
            최종 자동 갱신 및 무결성 검증: {data.updated_at}
          </div>
        </div>
        <p className="text-xs sm:text-sm text-neutral-700 bg-neutral-50 p-4 border-l-2 border-neutral-950 leading-relaxed">
          이재명GPT(LEE GPT)는 대통령실 공식 서비스가 아니며, 공개된 공식 원문을 근거로 국정 운영의
          흐름을 분석하는 <strong>databrew</strong>의 독립 데이터저널리즘 플랫폼입니다. 외부 생성형
          AI API(OpenAI, Gemini, Claude 등)를 일절 사용하지 않고, 원문 데이터와 분석 데이터를 물리적으로
          분리하여 관리합니다.
        </p>
      </header>

      {/* 1. Core Audit Metrics Grid (Section 12 All Required Items) */}
      <section>
        <h2 className="text-xl font-bold text-neutral-950 border-b border-neutral-900 pb-2 mb-4">
          1. 전체 수집 및 검증 핵심 지표
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 border-t border-l border-neutral-300">
          {[
            {
              label: '전체 수집 문서 수 (중복 병합 후)',
              val: `${counts.total_documents.toLocaleString()}건`,
              sub: '각 문서 고유 ID 및 원문 URL 보유',
            },
            {
              label: '대통령 발언·지시 문단 수',
              val: `${counts.total_presidential_paragraphs.toLocaleString()}문단`,
              sub: `직접 발언·인용 ${counts.total_direct_quote_paragraphs.toLocaleString()}문단`,
            },
            {
              label: '전체 수집 대상 기간',
              val: `${collection_period.start_date} ~ ${collection_period.end_date}`,
              sub: `취임 이전 자료 포함: ${collection_period.pre_inauguration_included_count}건 (100% 배제)`,
            },
            {
              label: '교차 출처 중복 병합 건수',
              val: `${counts.cross_agency_duplicates_merged.toLocaleString()}건`,
              sub: '청와대-정책브리핑 동일 연설 대표/보조 연결',
            },
            {
              label: '원문 URL 유효성 검증 현황',
              val: `${counts.verified_urls_count.toLocaleString()} / ${counts.total_documents.toLocaleString()}건`,
              sub: `유효하지 않은 URL: ${counts.invalid_urls_count}건`,
            },
            {
              label: '정책 지시 추출 건수',
              val: `문서 ${counts.total_directive_documents.toLocaleString()}건`,
              sub: `지시 문단 ${counts.total_directive_paragraphs.toLocaleString()}건`,
            },
            {
              label: '정책 이행 연결 (확정 / 후보)',
              val: `확정 ${counts.policy_verified_links}건 / 후보 ${counts.policy_candidate_links}건`,
              sub: `추적 정책 과제 ${counts.policy_tracker_projects}건`,
            },
            {
              label: '공식 통계 연계 및 수치 발언',
              val: `${counts.official_statistics_linked}대 공식 지표`,
              sub: `수치 포함 발언 ${counts.total_numeric_paragraphs.toLocaleString()}문단`,
            },
          ].map((item) => (
            <div
              key={item.label}
              className="p-4 border-r border-b border-neutral-300 bg-white"
            >
              <div className="text-xs font-mono text-neutral-500 mb-1">{item.label}</div>
              <div className="text-lg sm:text-xl font-bold font-mono text-neutral-950">
                {item.val}
              </div>
              <div className="text-[11px] text-neutral-600 mt-1">{item.sub}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Breakdown by Source, Speech Type, and Month */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Source & Speech Type */}
        <div className="lg:col-span-6 space-y-8">
          <div>
            <h2 className="text-lg font-bold text-neutral-950 border-b border-neutral-900 pb-2 mb-3">
              2. 공식 출처별 수집 건수
            </h2>
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="border-b border-neutral-300 font-mono text-xs text-neutral-500">
                  <th className="py-2 text-left">출처 기관</th>
                  <th className="py-2 text-right">수집 문서 수</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {data.by_source.map((s) => (
                  <tr key={s.source}>
                    <td className="py-2 font-medium text-neutral-900">{s.source}</td>
                    <td className="py-2 text-right font-mono font-bold text-neutral-950">
                      {s.count.toLocaleString()}건
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <h2 className="text-lg font-bold text-neutral-950 border-b border-neutral-900 pb-2 mb-3">
              3. 발언 유형별 수집 건수
            </h2>
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="border-b border-neutral-300 font-mono text-xs text-neutral-500">
                  <th className="py-2 text-left">발언 유형 태그</th>
                  <th className="py-2 text-right">수집 문서 수</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {data.by_speech_type.map((st) => (
                  <tr key={st.speech_type}>
                    <td className="py-2 font-medium text-neutral-900">{st.speech_type}</td>
                    <td className="py-2 text-right font-mono font-bold text-neutral-950">
                      {st.count.toLocaleString()}건
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Monthly & Policy Category Breakdown */}
        <div className="lg:col-span-6 space-y-8">
          <div>
            <h2 className="text-lg font-bold text-neutral-950 border-b border-neutral-900 pb-2 mb-3">
              4. 월별 수집 건수 (2025.06 ~ 2026.11)
            </h2>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-xs font-mono">
              {data.by_month.map((m) => (
                <div key={m.month} className="p-2.5 border border-neutral-200 bg-neutral-50">
                  <div className="text-neutral-500">{m.month}</div>
                  <div className="text-sm font-bold text-neutral-950 mt-0.5">
                    {m.count.toLocaleString()}건
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-lg font-bold text-neutral-950 border-b border-neutral-900 pb-2 mb-3">
              5. 19대 정책 분야별 분류 건수 (다중 분류 적용)
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              {data.by_category.map((cat) => (
                <div
                  key={cat.category}
                  className="p-2.5 border border-neutral-200 flex items-center justify-between"
                >
                  <span className="font-semibold text-neutral-900">{cat.category}</span>
                  <span className="font-mono font-bold text-neutral-950">
                    {cat.count.toLocaleString()}건
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 6. Collection Protocol, Failure Logs & Terms of Use */}
      <section>
        <h2 className="text-xl font-bold text-neutral-950 border-b border-neutral-900 pb-2 mb-4">
          6. 출처별 수집 상태·실패 기록 및 데이터 이용 조건
        </h2>
        <div className="overflow-x-auto border border-neutral-300">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-neutral-100 border-b border-neutral-300 font-mono text-xs text-neutral-600">
                <th className="py-2.5 px-3">데이터 출처</th>
                <th className="py-2.5 px-3">수집 및 검증 상태</th>
                <th className="py-2.5 px-3">수집 방식 및 오류 대응 기록</th>
                <th className="py-2.5 px-3">이용 조건 및 저작권 정책</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {data.collection_logs.map((log) => (
                <tr key={log.source}>
                  <td className="py-3 px-3 font-bold text-neutral-950">{log.source}</td>
                  <td className="py-3 px-3 font-mono text-xs">
                    <span className="px-2 py-0.5 bg-neutral-950 text-white">{log.status}</span>
                  </td>
                  <td className="py-3 px-3 text-xs text-neutral-700">{log.protocol}</td>
                  <td className="py-3 px-3 text-xs text-neutral-600">{log.license}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 7. Search Algorithm & Indicator Formulas */}
      <section>
        <h2 className="text-xl font-bold text-neutral-950 border-b border-neutral-900 pb-2 mb-4">
          7. 검색 알고리즘 및 분석 지표 산식 공개
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {data.algorithms_and_formulas.map((af) => (
            <div key={af.name} className="p-5 border border-neutral-300 bg-white space-y-2">
              <h3 className="text-base font-bold text-neutral-950">{af.name}</h3>
              <div className="p-2.5 bg-neutral-100 font-mono text-xs text-neutral-900 overflow-x-auto">
                {af.formula}
              </div>
              <p className="text-xs text-neutral-700 leading-relaxed">{af.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 8. Limitations & Exclusions */}
      <section className="border-t-2 border-neutral-950 pt-8">
        <h2 className="text-xl font-bold text-neutral-950 mb-4">
          8. 수집 범위의 한계 및 제외 기준 명시
        </h2>
        <ul className="space-y-2.5 text-xs sm:text-sm text-neutral-800">
          {data.limitations_and_exclusions.map((lim, idx) => (
            <li key={idx} className="pl-4 border-l-2 border-neutral-900 py-0.5">
              {lim}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};
