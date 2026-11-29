import React, { useMemo, useState } from 'react';
import { TrackedPolicy, TrackerDataset } from '../types';

interface TrackerViewProps {
  trackerData: TrackerDataset | null;
  selectedPolicyId: string;
  onSelectPolicyId: (id: string) => void;
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
}

const STAGE_SYMBOLS: Record<string, string> = {
  '공개 지시 확인': '◆',
  '검토 확인': '◈',
  '정책 발표 확인': '■',
  '입법·예산 절차': '▲',
  '시행 확인': '●',
  '후속 결과 확인': '★',
  '후속 자료 미확인': '◇',
};

export const TrackerView: React.FC<TrackerViewProps> = ({
  trackerData,
  selectedPolicyId,
  onSelectPolicyId,
  onOpenDocument,
}) => {
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [filterStage, setFilterStage] = useState<string>('');
  const [filterMinistry, setFilterMinistry] = useState<string>('');
  const [onlyDeadline, setOnlyDeadline] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string>('');

  const filteredPolicies = useMemo(() => {
    if (!trackerData) return [];
    return trackerData.policies.filter((p) => {
      if (filterCategory && p.policy_major !== filterCategory) return false;
      if (filterStage && p.current_stage !== filterStage) return false;
      if (filterMinistry && !p.ministries.includes(filterMinistry)) return false;
      if (onlyDeadline && !p.has_explicit_deadline) return false;
      return true;
    });
  }, [trackerData, filterCategory, filterStage, filterMinistry, onlyDeadline]);

  const activePolicy: TrackedPolicy | null = useMemo(() => {
    if (!trackerData || trackerData.policies.length === 0) return null;
    if (selectedPolicyId) {
      const found = trackerData.policies.find((p) => p.policy_id === selectedPolicyId);
      if (found) return found;
    }
    return filteredPolicies[0] || trackerData.policies[0];
  }, [trackerData, selectedPolicyId, filteredPolicies]);

  if (!trackerData) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 text-sm font-mono text-neutral-500">
        정책 이행 추적 데이터를 불러오는 중입니다...
      </div>
    );
  }

  const { summary } = trackerData;

  const handleSharePolicy = (policyId: string) => {
    const url = `${window.location.origin}${window.location.pathname}#tracker/${policyId}`;
    navigator.clipboard?.writeText(url);
    setCopiedId(policyId);
    setTimeout(() => setCopiedId(''), 2000);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-12">
      {/* Header & Methodology Note */}
      <header className="border-b-2 border-neutral-950 pb-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-4">
          <div>
            <span className="text-xs font-mono uppercase tracking-widest text-neutral-500">
              TRACKER · PRESIDENTIAL DIRECTIVE TO POLICY EXECUTION
            </span>
            <h1 className="text-3xl sm:text-4xl font-bold text-neutral-950 mt-1">
              정책 이행 — 대통령 지시와 후속 정책 추적
            </h1>
          </div>
          <div className="text-xs font-mono text-neutral-500">
            최종 검증일: {trackerData.updated_at} | 단일 성과 점수 환산 배제 · 분모 투명 공개
          </div>
        </div>
        <p className="text-xs text-neutral-700 bg-neutral-50 p-3.5 border-l-2 border-neutral-950 leading-relaxed">
          <strong>[집계 원칙 및 방법론]</strong> {trackerData.methodology_note}
        </p>
      </header>

      {/* ANALYTICS DASHBOARD (Section 8-5) */}
      <section className="space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border-t border-b border-neutral-900 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200">
          <div className="p-4">
            <div className="text-xs font-mono text-neutral-500 mb-1">전체 지시성 발언 문단</div>
            <div className="text-2xl font-bold font-mono text-neutral-950">
              {summary.total_directive_paragraphs_in_corpus.toLocaleString()}건
            </div>
            <div className="text-[11px] font-mono text-neutral-500 mt-1">
              코퍼스 내 지시 표현 확인
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs font-mono text-neutral-500 mb-1">집중 추적 정책 과제</div>
            <div className="text-2xl font-bold font-mono text-neutral-950">
              {summary.total_tracked_policies}건
            </div>
            <div className="text-[11px] font-mono text-neutral-500 mt-1">
              집계 분모 (N={summary.total_tracked_policies})
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs font-mono text-neutral-500 mb-1">후속 조치 확인 정책</div>
            <div className="text-2xl font-bold font-mono text-neutral-950">
              {summary.followup_confirmed_count} / {summary.total_tracked_policies}건
            </div>
            <div className="text-[11px] font-mono text-neutral-500 mt-1">
              검토·발표·입법·시행·결과 확인
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs font-mono text-neutral-500 mb-1">후속 자료 미확인·대기</div>
            <div className="text-2xl font-bold font-mono text-neutral-950">
              {summary.followup_unconfirmed_count} / {summary.total_tracked_policies}건
            </div>
            <div className="text-[11px] font-mono text-neutral-500 mt-1">
              최근 지시 또는 미발표 (실패 단정 금지)
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs font-mono text-neutral-500 mb-1">지시→후속 발표 평균 소요</div>
            <div className="text-2xl font-bold font-mono text-neutral-950">
              {summary.avg_days_to_followup_announcement}일
            </div>
            <div className="text-[11px] font-mono text-neutral-500 mt-1">
              후속 발표일 확인 과제 기준
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs font-mono text-neutral-500 mb-1">반복 지시 / 기한 명시</div>
            <div className="text-2xl font-bold font-mono text-neutral-950">
              {summary.repeat_directive_policies_count}건 / {summary.deadline_specified_policies_count}건
            </div>
            <div className="text-[11px] font-mono text-neutral-500 mt-1">
              확정 문서 연결 {summary.verified_official_links_count}건
            </div>
          </div>
        </div>

        {/* Stage Distribution & Ministry Distribution */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-2">
          <div className="lg:col-span-7">
            <h2 className="text-sm font-bold text-neutral-950 border-b border-neutral-900 pb-1.5 mb-3">
              정책 이행 7단계별 분포 (도형+텍스트 병기, 클릭 시 필터링)
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {summary.stage_distribution.map((sd) => {
                const isSelected = filterStage === sd.stage;
                const sym = STAGE_SYMBOLS[sd.stage] || '■';
                return (
                  <button
                    key={sd.stage}
                    type="button"
                    onClick={() => setFilterStage(isSelected ? '' : sd.stage)}
                    className={`p-3 border text-left transition-colors ${
                      isSelected
                        ? 'bg-neutral-950 text-white border-neutral-950'
                        : 'bg-white text-neutral-900 border-neutral-300 hover:border-neutral-950'
                    }`}
                  >
                    <div className="text-xs font-mono font-bold mb-1">
                      {sym} {sd.stage}
                    </div>
                    <div className="text-lg font-mono font-bold">
                      {sd.count}{' '}
                      <span className="text-xs font-normal opacity-75">/ {sd.denominator}건</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5">
            <h2 className="text-sm font-bold text-neutral-950 border-b border-neutral-900 pb-1.5 mb-3">
              소관 부처별 관련 정책 과제 분포 (클릭 시 필터링)
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {summary.by_ministry.map((bm) => {
                const isSelected = filterMinistry === bm.ministry;
                return (
                  <button
                    key={bm.ministry}
                    type="button"
                    onClick={() => setFilterMinistry(isSelected ? '' : bm.ministry)}
                    className={`px-2.5 py-1.5 border text-xs transition-colors ${
                      isSelected
                        ? 'bg-neutral-950 text-white border-neutral-950'
                        : 'bg-white text-neutral-800 border-neutral-300 hover:border-neutral-950'
                    }`}
                  >
                    {bm.ministry}{' '}
                    <span className="font-mono font-semibold">({bm.count})</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* FILTER BAR & MASTER-DETAIL VIEW (Section 8-4 & 13-6) */}
      <section className="border-t-2 border-neutral-950 pt-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono text-neutral-500">분야 필터:</span>
            <button
              type="button"
              onClick={() => setFilterCategory('')}
              className={`px-2.5 py-1 border ${
                !filterCategory
                  ? 'bg-neutral-950 text-white border-neutral-950'
                  : 'border-neutral-300 text-neutral-700'
              }`}
            >
              전체 ({trackerData.policies.length})
            </button>
            {summary.by_category.map((bc) => (
              <button
                key={bc.category}
                type="button"
                onClick={() =>
                  setFilterCategory(filterCategory === bc.category ? '' : bc.category)
                }
                className={`px-2.5 py-1 border ${
                  filterCategory === bc.category
                    ? 'bg-neutral-950 text-white border-neutral-950'
                    : 'border-neutral-300 text-neutral-700 hover:border-neutral-950'
                }`}
              >
                {bc.category} ({bc.count})
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={onlyDeadline}
                onChange={(e) => setOnlyDeadline(e.target.checked)}
                className="accent-neutral-950"
              />
              <span>추진 기한 명시 정책만</span>
            </label>
            {(filterCategory || filterStage || filterMinistry || onlyDeadline) && (
              <button
                type="button"
                onClick={() => {
                  setFilterCategory('');
                  setFilterStage('');
                  setFilterMinistry('');
                  setOnlyDeadline(false);
                }}
                className="font-mono underline text-neutral-800"
              >
                필터 초기화
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left 5 cols: Policy List */}
          <div className="lg:col-span-5 space-y-2.5 max-h-[900px] overflow-y-auto pr-1">
            {filteredPolicies.map((tp) => {
              const isSelected = activePolicy?.policy_id === tp.policy_id;
              const sym = STAGE_SYMBOLS[tp.current_stage] || '■';
              return (
                <div
                  key={tp.policy_id}
                  onClick={() => onSelectPolicyId(tp.policy_id)}
                  className={`p-4 border cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-2 border-neutral-950 bg-neutral-50'
                      : 'border-neutral-300 bg-white hover:border-neutral-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-mono mb-1.5">
                    <span className="text-neutral-500">
                      {tp.policy_id} · {tp.policy_major}
                    </span>
                    <span
                      className={`px-2 py-0.5 font-sans font-semibold ${
                        tp.current_stage === '후속 자료 미확인'
                          ? 'border border-neutral-500 text-neutral-700'
                          : 'bg-neutral-950 text-white'
                      }`}
                    >
                      {sym} {tp.current_stage}
                    </span>
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-neutral-950 mb-1.5 leading-snug">
                    {tp.title}
                  </h3>
                  <div className="text-xs text-neutral-600 flex flex-wrap items-center justify-between gap-2">
                    <span>소관: {tp.ministries.slice(0, 2).join(' · ')}</span>
                    <span className="font-mono text-[11px]">
                      최초 지시 {tp.first_directive_date} ({tp.elapsed_days_since_first_directive}일 경과)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right 7 cols: Full Policy Detail Page (Section 8-4 all 14 required fields) */}
          <div className="lg:col-span-7">
            {activePolicy ? (
              <div className="border-2 border-neutral-950 p-5 sm:p-7 bg-white space-y-6">
                <div className="border-b border-neutral-900 pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      <span className="font-bold text-neutral-950">{activePolicy.policy_id}</span>
                      <span className="px-2 py-0.5 border border-neutral-400 font-sans">
                        {activePolicy.policy_major} ({activePolicy.policy_sub.join('·')})
                      </span>
                      <span className="px-2.5 py-0.5 bg-neutral-950 text-white font-sans font-bold">
                        {STAGE_SYMBOLS[activePolicy.current_stage] || '■'}{' '}
                        {activePolicy.current_stage}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSharePolicy(activePolicy.policy_id)}
                      className="px-2.5 py-1 border border-neutral-300 hover:border-neutral-950 text-xs font-mono"
                    >
                      {copiedId === activePolicy.policy_id ? 'URL 복사됨' : '이 정책 추적 URL 공유'}
                    </button>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold text-neutral-950">
                    {activePolicy.title}
                  </h2>
                </div>

                {/* 14 Metadata Grid (Section 8-4) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-b border-neutral-200 pb-5">
                  <div className="p-2.5 bg-neutral-50 border border-neutral-200">
                    <span className="font-mono text-neutral-500 block">담당 기관 (소관 부처)</span>
                    <strong className="text-neutral-950 text-sm">
                      {activePolicy.ministries.join(', ')}
                    </strong>
                  </div>
                  <div className="p-2.5 bg-neutral-50 border border-neutral-200">
                    <span className="font-mono text-neutral-500 block">
                      최초 지시일 및 경과 기간
                    </span>
                    <strong className="text-neutral-950 text-sm font-mono">
                      {activePolicy.first_directive_date} (경과{' '}
                      {activePolicy.elapsed_days_since_first_directive}일)
                    </strong>
                  </div>
                  <div className="p-2.5 bg-neutral-50 border border-neutral-200">
                    <span className="font-mono text-neutral-500 block">
                      후속 정책 발표일 (소요 기간)
                    </span>
                    <strong className="text-neutral-950 text-sm font-mono">
                      {activePolicy.policy_announced_date || '발표 전 / 미확인'}
                      {activePolicy.days_to_policy_announcement !== null
                        ? ` (지시 후 ${activePolicy.days_to_policy_announcement}일 소요)`
                        : ''}
                    </strong>
                  </div>
                  <div className="p-2.5 bg-neutral-50 border border-neutral-200">
                    <span className="font-mono text-neutral-500 block">시행 날짜 및 추진 기한</span>
                    <strong className="text-neutral-950 text-sm">
                      시행: {activePolicy.enforcement_date || '절차 진행 중'} | 기한:{' '}
                      {activePolicy.target_deadline}
                    </strong>
                  </div>
                  <div className="p-2.5 bg-neutral-50 border border-neutral-200 sm:col-span-2">
                    <span className="font-mono text-neutral-500 block">
                      관련 법안 및 대통령령 (국가법령정보센터·의안정보 연계)
                    </span>
                    <strong className="text-neutral-950">{activePolicy.legislation_bill}</strong>
                  </div>
                  <div className="p-2.5 bg-neutral-50 border border-neutral-200 sm:col-span-2">
                    <span className="font-mono text-neutral-500 block">예산 반영 여부</span>
                    <strong className="text-neutral-950">{activePolicy.budget_status}</strong>
                  </div>
                  <div className="p-2.5 bg-neutral-50 border border-neutral-200 sm:col-span-2">
                    <span className="font-mono text-neutral-500 block">
                      공식 연결 검증 근거 (최종 검증일: {activePolicy.last_verified_date})
                    </span>
                    <p className="text-neutral-800 mt-0.5">{activePolicy.verification_reason}</p>
                  </div>
                </div>

                {/* Visual Step-by-Step Timeline */}
                <div>
                  <h3 className="text-sm font-bold text-neutral-950 mb-3">
                    정책 이행 단계별 타임라인 (대통령 공개 지시 → 부처 대응 → 입법·예산 → 시행·결과)
                  </h3>
                  <div className="relative pl-6 border-l-2 border-neutral-900 space-y-4">
                    {activePolicy.stages.map((st, idx) => {
                      const sym =
                        st.status === 'completed'
                          ? '● [완료 확인]'
                          : st.status === 'in_progress'
                          ? '◐ [진행 중]'
                          : '○ [미확인/대기]';
                      return (
                        <div key={`${activePolicy.policy_id}-stage-${idx}`} className="relative">
                          <span
                            className={`absolute -left-[29px] top-1 w-3 h-3 border-2 border-neutral-950 ${
                              st.status === 'completed' ? 'bg-neutral-950' : 'bg-white'
                            }`}
                          />
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono mb-0.5">
                            <span className="font-bold text-neutral-950">{st.stage}</span>
                            <span className="text-neutral-600">{sym}</span>
                            <span className="text-neutral-500">기준일: {st.date}</span>
                          </div>
                          <p className="text-xs sm:text-sm text-neutral-800 leading-relaxed">
                            {st.detail}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Related Presidential Speeches */}
                <div className="border-t border-neutral-200 pt-5">
                  <h3 className="text-sm font-bold text-neutral-950 mb-3">
                    관련 대통령 직접 발언 및 후속 재지시 ({activePolicy.related_speeches.length}건)
                  </h3>
                  <div className="space-y-3">
                    {activePolicy.related_speeches.map((rs) => (
                      <div
                        key={rs.paragraph_id}
                        className="p-3 border border-neutral-200 bg-neutral-50 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-neutral-500 mb-1">
                          <span>
                            {rs.speech_date} · {rs.speech_type}
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => onOpenDocument(rs.doc_id)}
                              className="underline text-neutral-900 font-sans font-semibold"
                            >
                              전문 열람
                            </button>
                            <a
                              href={rs.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline hover:text-neutral-950"
                            >
                              원문 URL ↗
                            </a>
                          </div>
                        </div>
                        <div className="font-bold text-neutral-900 mb-1">{rs.title}</div>
                        <p className="font-serif text-neutral-800 leading-relaxed">“{rs.quote}”</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Related Official Ministry Follow-up Documents */}
                <div className="border-t border-neutral-200 pt-5">
                  <h3 className="text-sm font-bold text-neutral-950 mb-3">
                    관계 부처 공식 대응 및 후속 정책 문서 ({activePolicy.related_followup_docs.length}
                    건)
                  </h3>
                  {activePolicy.related_followup_docs.length > 0 ? (
                    <div className="space-y-2.5">
                      {activePolicy.related_followup_docs.map((fdoc) => (
                        <div
                          key={fdoc.doc_id}
                          className="p-3 border border-neutral-300 bg-white text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-neutral-900">
                                {fdoc.published_date}
                              </span>
                              <span className="px-1.5 py-0.5 bg-neutral-100 text-neutral-800 font-medium">
                                {fdoc.ministry}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 font-mono text-[11px] ${
                                  fdoc.explicit_citation
                                    ? 'bg-neutral-950 text-white'
                                    : 'border border-neutral-400 text-neutral-700'
                                }`}
                              >
                                {fdoc.match_status}
                              </span>
                            </div>
                            <a
                              href={fdoc.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-mono underline text-neutral-800 hover:text-black"
                            >
                              정책브리핑 공식 문서 ↗
                            </a>
                          </div>
                          <div className="font-bold text-neutral-950 mb-1">{fdoc.title}</div>
                          <p className="text-neutral-600 leading-relaxed">{fdoc.summary}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-neutral-500">
                      현재까지 연결된 관계 부처 공개 보도자료가 없습니다.
                    </p>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
};
