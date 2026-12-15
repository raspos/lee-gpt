import React, { useMemo, useState } from 'react';
import { TrackedPolicy, TrackerDataset } from '../types';

interface TrackerViewProps {
  trackerData: TrackerDataset | null;
  selectedPolicyId: string;
  onSelectPolicyId: (id: string) => void;
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
}

export const TrackerView: React.FC<TrackerViewProps> = ({
  trackerData,
  selectedPolicyId,
  onSelectPolicyId,
  onOpenDocument,
}) => {
  const [filterStage, setFilterStage] = useState<string>('');
  const [filterCategory, setFilterCategory] = useState<string>('');

  const filteredPolicies = useMemo(() => {
    if (!trackerData) return [];
    return trackerData.policies.filter((p) => {
      if (filterStage && p.current_stage !== filterStage) return false;
      if (filterCategory && p.policy_major !== filterCategory) return false;
      return true;
    });
  }, [trackerData, filterStage, filterCategory]);

  const activePolicy: TrackedPolicy | null = useMemo(() => {
    if (!trackerData || trackerData.policies.length === 0) return null;
    if (selectedPolicyId) {
      const found = filteredPolicies.find(
        (p) => p.policy_id === selectedPolicyId
      );
      if (found) return found;
    }
    return filteredPolicies[0] || trackerData.policies[0];
  }, [trackerData, selectedPolicyId, filteredPolicies]);

  if (!trackerData) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12 text-sm text-[#737373]">
        데이터를 불러오는 중입니다...
      </div>
    );
  }

  const { summary } = trackerData;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-10 text-[#171717]">
      {/* Header & Core Metrics */}
      <header className="space-y-4 border-b border-[#E5E5E5] pb-5">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight">정책 이행 추적</h1>
          <span className="text-xs text-[#737373]">
            추적 과제 {summary.total_tracked_policies}건 · 직접 연결 근거 확인{' '}
            {summary.followup_confirmed_count}건 · 지시부터 발표까지 평균{' '}
            {summary.avg_days_to_followup_announcement}일
          </span>
        </div>

        <p className="text-xs leading-relaxed text-[#525252]">{trackerData.methodology_note}</p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setFilterStage('');
              setFilterCategory('');
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors ${
              !filterStage
                ? 'bg-[#171717] text-[#FFFFFF]'
                : 'bg-[#F4F4F4] text-[#737373] hover:text-[#171717]'
            }`}
          >
            전체 ({summary.total_tracked_policies})
          </button>
          {summary.stage_distribution
            .filter((s) => s.count > 0)
            .map((sd) => (
              <button
                key={sd.stage}
                type="button"
                onClick={() =>
                  setFilterStage(filterStage === sd.stage ? '' : sd.stage)
                }
                className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors ${
                  filterStage === sd.stage
                    ? 'bg-[#171717] text-[#FFFFFF]'
                    : 'bg-[#F4F4F4] text-[#737373] hover:text-[#171717]'
                }`}
              >
                {sd.stage} ({sd.count})
              </button>
            ))}
        </div>
      </header>

      {/* Policy Selector List */}
      <section className="space-y-2">
        <div className="text-xs text-[#737373]">추적 대상 정책 과제 선택</div>
        <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5] max-h-72 overflow-y-auto">
          {filteredPolicies.map((tp) => {
            const isSelected = activePolicy?.policy_id === tp.policy_id;
            return (
              <button
                key={tp.policy_id}
                type="button"
                onClick={() => onSelectPolicyId(tp.policy_id)}
                className={`w-full text-left py-3 px-2.5 flex items-center justify-between gap-3 transition-colors ${
                  isSelected ? 'bg-[#F4F4F4] font-semibold' : 'hover:bg-[#F9F9F9]'
                }`}
              >
                <div className="truncate text-sm text-[#171717]">
                  <span className="text-xs text-[#737373] mr-2">
                    [{tp.policy_major}]
                  </span>
                  {tp.title}
                </div>
                <span className="text-xs text-[#737373] shrink-0">
                  {tp.current_stage}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Selected Policy Detail & Timeline */}
      {activePolicy && (
        <section className="space-y-8 pt-2">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#737373]">
              <span>{activePolicy.policy_major}</span>
              <span>·</span>
              <span>소관: {activePolicy.ministries.join(', ')}</span>
              <span>·</span>
              <span>
                추적 기준 지시 {activePolicy.first_directive_date} (
                {activePolicy.elapsed_days_since_first_directive}일 경과)
              </span>
            </div>
            <h2 className="text-xl font-bold text-[#171717]">
              {activePolicy.title}
            </h2>
            <p className="text-sm text-[#737373] leading-relaxed">
              {activePolicy.verification_reason}
              {!activePolicy.confirmed_speech_ids?.length && <span className="block mt-1">단계별 기록과 대통령 지시 사이의 직접 연결은 미확인입니다.</span>}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs text-[#737373]">
              <div className="p-3 rounded-xl bg-[#F9F9F9]">
                <strong className="text-[#171717] block mb-0.5">
                  관련 법령 및 의안
                </strong>
                {activePolicy.legislation_bill}
              </div>
              <div className="p-3 rounded-xl bg-[#F9F9F9]">
                <strong className="text-[#171717] block mb-0.5">
                  예산 및 추진 기한
                </strong>
                {activePolicy.budget_status} ({activePolicy.target_deadline})
              </div>
            </div>
          </div>

          {/* Step-by-Step Implementation Timeline (Newest stage first) */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">이행 단계별 타임라인 (최신순)</h3>
            <div className="relative pl-5 border-l border-[#171717] space-y-5">
              {[...activePolicy.stages]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((st, idx) => (
                <div
                  key={`${activePolicy.policy_id}-st-${idx}`}
                  className="relative space-y-1"
                >
                  <span
                    className={`absolute -left-[25px] top-1 w-2.5 h-2.5 rounded-full border border-[#171717] ${
                      st.status === 'completed'
                        ? 'bg-[#171717]'
                        : 'bg-[#FFFFFF]'
                    }`}
                  />
                  <div className="flex items-center gap-2 text-xs">
                    <strong className="text-[#171717]">{st.stage}</strong>
                    <span className="text-[#737373]">{st.date || '일자 미확인'} · {st.status === 'pending' ? '근거 미확인' : st.status === 'in_progress' ? '진행 중' : '기록 확인'}</span>
                    {st.source_url && <a className="underline" href={st.source_url} target="_blank" rel="noreferrer">단계 근거 ↗</a>}
                  </div>
                  <p className="text-sm text-[#171717] leading-relaxed">
                    {st.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Related Presidential Remarks (Newest first) */}
          {activePolicy.related_speeches.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">근거 대통령 발언 (최신순)</h3>
              <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5]">
                {[...activePolicy.related_speeches]
                  .sort((a, b) => b.speech_date.localeCompare(a.speech_date))
                  .slice(0, 4)
                  .map((rs) => (
                  <div key={rs.paragraph_id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between text-xs text-[#737373]">
                      <span>
                        {rs.speech_date} · {rs.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenDocument(rs.doc_id)}
                        className="underline text-[#171717]"
                      >
                        전문 보기
                      </button>
                    </div>
                    <p className="text-sm text-[#171717] leading-relaxed">
                      {rs.quotable ? <>“{rs.quote}”</> : <>간접 전달 · {rs.quote}</>}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Related Ministry Follow-up Documents (Newest first) */}
          {activePolicy.related_followup_docs.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">관계 부처 자료와 연결 근거 (최신순)</h3>
              <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5]">
                {[...activePolicy.related_followup_docs]
                  .sort((a, b) => b.published_date.localeCompare(a.published_date))
                  .map((fdoc) => (
                  <div key={fdoc.doc_id} className="py-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#737373]">
                      <span>
                        {fdoc.published_date} · {fdoc.ministry} ·{' '}
                        {fdoc.match_status}
                      </span>
                      <a
                        href={fdoc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline text-[#171717]"
                      >
                        공식 문서 ↗
                      </a>
                    </div>
                    <div className="text-sm font-medium text-[#171717]">
                      {fdoc.title}
                    </div>
                    {fdoc.other_basis && <blockquote className="text-sm">원문에 명시된 별도 근거 · {fdoc.other_basis}</blockquote>}
                    {fdoc.explicit_citation && fdoc.evidence && fdoc.speech_url && (
                      <div className="border-l-2 border-[#D4D4D4] pl-3 text-sm space-y-2">
                        <a className="underline" href={fdoc.speech_url} target="_blank" rel="noreferrer">대통령 지시 근거 ↗</a>
                        <blockquote>{fdoc.speech_excerpt}</blockquote>
                        <a className="underline" href={fdoc.url} target="_blank" rel="noreferrer">후속 조치 근거 ↗</a>
                        <blockquote>{fdoc.evidence}</blockquote>
                      </div>
                    )}
                    <p className="text-xs text-[#737373] leading-relaxed">
                      {fdoc.summary}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
