import React from 'react';
import type { EventBasedSummary } from '../types';
import { collectionTime } from '../utils/collectionTime';

const reasons: Record<string, string> = {
  excluded: '짧은 문장·서명 등',
  other_speaker: '다른 사람의 발언',
  external_news_link: '공유 기사',
  reporter_question: '기자·진행자 질문',
  spokesperson_background: '배경 설명',
  unverified_quote: '발언자 확인 불가',
  excluded_other_speaker: '다른 사람의 발언',
  excluded_shared_headline: '공유 기사 제목·발췌',
  excluded_unverified_quote: '발언자 확인 불가',
  excluded_not_presidential: '논평·여론조사 등 비발언 자료',
  excluded_too_short: '정제 후 길이 부족',
};

/** 데이터 및 방법론: 발언 기준 현황, 공식/보도 구성, 월별 비교, 출처별 수집 상태 */
export const EventTransparency: React.FC<{ s: EventBasedSummary }> = ({ s }) => {
  const c = s.counts;
  const precheck = c.prevalidation_exclusions;
  const excludedBefore = Object.values(precheck || {}).reduce((total, count) => total + count, 0);
  const breakdown = (values: Record<string, number>) =>
    Object.entries(values).map(([reason, count]) => `${reasons[reason] || '기타'} ${count.toLocaleString()}건`).join(' · ');
  const maxMonth = Math.max(...s.by_month.map((m) => m.segments_official + m.segments_news_only), 1);
  const row = (label: string, value: React.ReactNode) => (
    <div className="py-2.5 flex items-center justify-between gap-4">
      <span className="text-[#737373]">{label}</span>
      <strong className="text-right">{value}</strong>
    </div>
  );
  const recentTotal = s.recent30.segments_official + s.recent30.segments_news_only;
  return (
    <section className="space-y-8">
      <div className="space-y-3">
        <h2 className="text-base font-semibold">발언 기록 현황</h2>
        <p className="text-[13px] text-[#737373] leading-relaxed">{s.method}</p>
        <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5] text-sm">
          {row('원본 수집 문서 (출처 전체)', `${c.raw_documents_total.toLocaleString()}건`)}
          {precheck && row('정제 후 사전 분류한 문단', `${(c.corpus_paragraphs + excludedBefore).toLocaleString()}문단`)}
          {row('사전 분류를 통과한 발언 후보', `${c.corpus_paragraphs.toLocaleString()}문단`)}
          {row('화자 재검증을 통과한 유효 문단', `${c.validated_paragraphs.toLocaleString()}문단`)}
          {row('중복 제거 후 개별 발언', `${c.segments_total.toLocaleString()}건`)}
          {row('발언 사건 (회의·행사·게시물 단위)', `${c.events_total.toLocaleString()}건`)}
          {row('공식 발언록·브리핑·SNS로 확인된 발언', `${c.segments_official.toLocaleString()}건 (공식 자료 확인율 ${c.official_coverage_pct}%)`)}
          {row('언론 보도로만 확인된 발언', `${c.segments_news_only.toLocaleString()}건`)}
          {row('대통령 직접 발언·직접 쓴 SNS 본문', `${c.segments_direct.toLocaleString()}건`)}
          {row('영상 자막 확보', `${c.video_transcripts}건`)}
        </div>
        <div className="text-[13px] text-[#525252] leading-relaxed space-y-1.5">
          {precheck && <p><strong>사전 분류에서 {excludedBefore.toLocaleString()}문단 제외</strong> · {breakdown(precheck)}</p>}
          <p><strong>화자 재검증에서 {c.excluded_paragraphs.toLocaleString()}문단 추가 제외</strong> · {breakdown(c.exclusion_breakdown)}</p>
          {precheck && <p>두 단계에서 제외된 문단은 총 {(excludedBefore + c.excluded_paragraphs).toLocaleString()}개입니다. 원문 줄을 문장으로 합치거나 공유 기사 미리보기를 정리한 뒤의 문단을 기준으로 합니다.</p>}
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">공식 발언과 언론 보도 구성</h2>
        <p className="text-sm">
          최근 30일({s.recent30.from} ~ {s.recent30.to}) 개별 발언 {recentTotal.toLocaleString()}건 중 공식 자료로 확인된 발언은 {s.recent30.segments_official.toLocaleString()}건(
          {Math.round((s.recent30.segments_official / Math.max(recentTotal, 1)) * 100)}%), 언론 보도로만 확인된 발언은 {s.recent30.segments_news_only.toLocaleString()}건입니다.
        </p>
        <div className="space-y-1" role="img" aria-label="월별 공식 발언과 보도로만 확인된 발언 수">
          {s.by_month.map((m) => {
            const tot = m.segments_official + m.segments_news_only;
            return (
              <div key={m.month} className="flex items-center gap-2 text-[12px]">
                <span className="w-14 shrink-0 text-[#737373]">{m.month.replace('-', '.')}</span>
                <div className="flex-1 flex h-3.5 rounded-sm overflow-hidden bg-[#F4F4F4]">
                  <div style={{ width: `${(m.segments_official / maxMonth) * 100}%` }} className="bg-[#171717]" title={`공식 ${m.segments_official}건`} />
                  <div style={{ width: `${(m.segments_news_only / maxMonth) * 100}%` }} className="bg-[#B5B5B5]" title={`보도로만 ${m.segments_news_only}건`} />
                </div>
                <span className="w-24 shrink-0 text-right tabular-nums text-[#525252]">
                  {tot} <span className="text-[#9A9A9A]">({m.segments_news_only})</span>
                </span>
              </div>
            );
          })}
          <div className="flex gap-4 pt-1 text-[12px] text-[#737373]">
            <span className="flex items-center gap-1">
              <i className="inline-block w-3 h-3 bg-[#171717]" />
              공식 자료로 확인
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block w-3 h-3 bg-[#B5B5B5]" />
              보도로만 확인 (괄호 안)
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">출처별 수집 현황</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[520px]">
            <thead>
              <tr className="text-left text-[#737373]">
                <th className="py-2 pr-3 font-medium border-b border-[#E5E5E5]">출처</th>
                <th className="py-2 pr-3 font-medium border-b border-[#E5E5E5]">문서</th>
                <th className="py-2 pr-3 font-medium border-b border-[#E5E5E5]">최신 자료일</th>
                <th className="py-2 font-medium border-b border-[#E5E5E5]">마지막 수집</th>
              </tr>
            </thead>
            <tbody>
              {s.raw_by_source.map((r) => {
                const sources = r.source === '대통령 공식 X'
                  ? [['공개 링크 대조', '대통령 공식 X (공개 링크·원문 확인)'], ['트래커 공개 원장', r.source]]
                  : [['', r.source]];
                return (
                  <tr key={r.source} className="align-top">
                    <td className="py-2 pr-3 border-b border-[#F0F0F0]">{r.source}</td>
                    <td className="py-2 pr-3 border-b border-[#F0F0F0] tabular-nums">{r.documents.toLocaleString()}</td>
                    <td className="py-2 pr-3 border-b border-[#F0F0F0]">{r.latest}</td>
                    <td className="py-2 border-b border-[#F0F0F0] text-[#525252]">
                      {sources.map(([label, name]) => {
                        const log = s.collection_log[name];
                        const status = log?.status === 'ok' ? '수집 ' + log.fetched + '건'
                          : log?.status === 'unavailable' ? '수집 불가'
                          : log?.status === 'unchanged' ? '대조 완료 · 신규 본문 없음'
                          : log?.status === 'empty' ? '가져온 자료 없음' : '수집 상태 확인 필요';
                        return <div key={name} className="break-words">
                          {label && <strong>{label} · </strong>}
                          {log ? collectionTime(log.last_run) + ' · ' + status : '기록 없음'}
                          {(!label || name === '대통령 공식 X') && log?.note && <p className="text-xs text-neutral-600">{log.note}</p>}
                        </div>;
                      })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ul className="list-disc pl-5 text-[13px] text-[#525252] space-y-1">
          {s.limitations.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
    </section>
  );
};
