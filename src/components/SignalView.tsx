import React, { useMemo, useState } from 'react';
import { DocumentMeta, SignalDataset, SignalPeriodData } from '../types';

interface SignalViewProps {
  signalData: SignalDataset | null;
  documents: DocumentMeta[];
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
  onAskCategoryQuestion: (category: string) => void;
}

const PERIOD_KEYS = [
  { key: '7d', label: '최근 7일' },
  { key: '30d', label: '최근 30일' },
  { key: '90d', label: '최근 90일' },
  { key: '180d', label: '최근 180일' },
  { key: '2026', label: '올해 (2026)' },
  { key: 'all', label: '취임 이후 전체' },
  { key: 'custom', label: '사용자 지정 기간' },
];

const STREAM_PALETTE = [
  '#0a0a0a',
  '#404040',
  '#737373',
  '#a3a3a3',
  '#d4d4d4',
  '#e5e5e5',
];

export const SignalView: React.FC<SignalViewProps> = ({
  signalData,
  documents,
  onOpenDocument,
  onAskCategoryQuestion,
}) => {
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>('30d');
  const [customStart, setCustomStart] = useState<string>('2026-06-01');
  const [customEnd, setCustomEnd] = useState<string>('2026-11-25');
  const [selectedNetNode, setSelectedNetNode] = useState<string>('');

  // Dynamic calculation for custom date range if selected
  const activePeriod: SignalPeriodData | null = useMemo(() => {
    if (!signalData) return null;
    if (selectedPeriodKey !== 'custom') {
      return signalData.periods[selectedPeriodKey] || signalData.periods['30d'];
    }
    const filtered = documents.filter(
      (d) => d.speech_date >= customStart && d.speech_date <= customEnd
    );
    const total = Math.max(filtered.length, 1);
    const catCount: Record<string, number> = {};
    const catDir: Record<string, number> = {};
    const catDl: Record<string, number> = {};
    const catOrg: Record<string, number> = {};
    const catSpec: Record<string, number> = {};
    const catSample: Record<string, { doc_id: string; title: string; speech_date: string }> = {};
    const kwCount: Record<string, number> = {};

    for (const d of filtered) {
      for (const kw of d.keywords) {
        kwCount[kw] = (kwCount[kw] || 0) + 1;
      }
      for (const c of d.policy_major) {
        catCount[c] = (catCount[c] || 0) + 1;
        if (d.is_directive) catDir[c] = (catDir[c] || 0) + 1;
        if (d.deadlines.length > 0) catDl[c] = (catDl[c] || 0) + 1;
        if (d.mentioned_orgs.length > 0) catOrg[c] = (catOrg[c] || 0) + 1;
        catSpec[c] = (catSpec[c] || 0) + d.specificity_score;
        if (!catSample[c]) {
          catSample[c] = { doc_id: d.doc_id, title: d.title, speech_date: d.speech_date };
        }
      }
    }

    const baseCats = signalData.periods['all'].categories.map((bc) => bc.category);
    const categories = baseCats
      .map((cat) => {
        const cnt = catCount[cat] || 0;
        const share = Math.round((cnt / total) * 1000) / 10;
        return {
          category: cat,
          count: cnt,
          share_pct: share,
          prev_count: 0,
          prev_share_pct: share,
          delta_share_pct: 0,
          directive_count: catDir[cat] || 0,
          deadline_count: catDl[cat] || 0,
          org_mention_count: catOrg[cat] || 0,
          avg_specificity: cnt > 0 ? Math.round(((catSpec[cat] || 0) / cnt) * 100) / 100 : 0,
          sample_doc: catSample[cat],
        };
      })
      .sort((a, b) => b.count - a.count);

    const top_keywords = Object.entries(kwCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 25)
      .map(([keyword, count]) => ({ keyword, count }));

    return {
      key: 'custom',
      label: `사용자 지정 (${customStart} ~ ${customEnd})`,
      start_date: customStart,
      end_date: customEnd,
      prev_start_date: '',
      prev_end_date: '',
      total_documents: filtered.length,
      total_directives: filtered.filter((d) => d.is_directive).length,
      total_with_deadlines: filtered.filter((d) => d.deadlines.length > 0).length,
      total_with_orgs: filtered.filter((d) => d.mentioned_orgs.length > 0).length,
      total_with_numbers: filtered.filter((d) => d.mentioned_numbers.length > 0).length,
      categories,
      top_keywords,
      emerging_keywords: signalData.periods['30d'].emerging_keywords,
    };
  }, [signalData, selectedPeriodKey, customStart, customEnd, documents]);

  if (!signalData || !activePeriod) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 text-sm font-mono text-neutral-500">
        정책 신호 데이터를 불러오는 중입니다...
      </div>
    );
  }

  const period30d = signalData.periods['30d'];
  const top6Categories = signalData.periods['all'].categories.slice(0, 6).map((c) => c.category);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-14">
      {/* Header & Caution Note */}
      <header className="border-b-2 border-neutral-950 pb-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-4">
          <div>
            <span className="text-xs font-mono uppercase tracking-widest text-neutral-500">
              SIGNAL · POLICY AGENDA STRUCTURE & DYNAMICS
            </span>
            <h1 className="text-3xl sm:text-4xl font-bold text-neutral-950 mt-1">
              정책 신호 — 발언 비중과 국정 의제의 변화
            </h1>
          </div>
          <div className="text-xs font-mono text-neutral-500">
            기준 시점: {signalData.updated_at} | 모든 그래프 클릭 시 실제 발언 연결
          </div>
        </div>

        {/* Period Selector Buttons (Section 6-1) */}
        <div className="flex flex-wrap items-center gap-1.5 mb-4">
          {PERIOD_KEYS.map((pk) => (
            <button
              key={pk.key}
              type="button"
              onClick={() => setSelectedPeriodKey(pk.key)}
              className={`px-3.5 py-2 text-xs sm:text-sm font-medium border transition-colors min-h-[38px] ${
                selectedPeriodKey === pk.key
                  ? 'bg-neutral-950 text-white border-neutral-950'
                  : 'bg-white text-neutral-800 border-neutral-300 hover:border-neutral-950'
              }`}
            >
              {pk.label}
            </button>
          ))}
        </div>

        {selectedPeriodKey === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 p-3 bg-neutral-50 border border-neutral-300 text-xs font-mono mb-4">
            <span>시작일:</span>
            <input
              type="date"
              min="2025-06-04"
              max="2026-11-25"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="border border-neutral-400 px-2 py-1 bg-white"
            />
            <span>~ 종료일:</span>
            <input
              type="date"
              min="2025-06-04"
              max="2026-11-25"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="border border-neutral-400 px-2 py-1 bg-white"
            />
            <span className="text-neutral-600">
              (2025-06-04 대통령 취임 이후 구간만 설정 가능)
            </span>
          </div>
        )}

        <p className="text-xs text-neutral-600 bg-neutral-50 p-3 border-l-2 border-neutral-900">
          <strong>[해석 유의사항]</strong> {signalData.caution_note}
        </p>
      </header>

      {/* Top KPI Strip (Section 6-2 Core Indicators) */}
      <section className="grid grid-cols-2 sm:grid-cols-5 border-t border-b border-neutral-900 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200">
        <div className="p-4">
          <div className="text-xs font-mono text-neutral-500 mb-1">분석 기간 발언 문서</div>
          <div className="text-2xl sm:text-3xl font-bold font-mono text-neutral-950">
            {activePeriod.total_documents.toLocaleString()}건
          </div>
          <div className="text-[11px] font-mono text-neutral-500 mt-1">
            {activePeriod.start_date} ~ {activePeriod.end_date}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-mono text-neutral-500 mb-1">지시 빈도 (지시성 문장 확인)</div>
          <div className="text-2xl sm:text-3xl font-bold font-mono text-neutral-950">
            {activePeriod.total_directives.toLocaleString()}건
          </div>
          <div className="text-[11px] font-mono text-neutral-500 mt-1">
            전체 대비{' '}
            {Math.round(
              (activePeriod.total_directives / Math.max(activePeriod.total_documents, 1)) * 100
            )}
            %
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-mono text-neutral-500 mb-1">담당 기관·부처 명시 발언</div>
          <div className="text-2xl sm:text-3xl font-bold font-mono text-neutral-950">
            {activePeriod.total_with_orgs.toLocaleString()}건
          </div>
          <div className="text-[11px] font-mono text-neutral-500 mt-1">
            소관 부처 직접 언급
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-mono text-neutral-500 mb-1">추진 기한 명시 발언</div>
          <div className="text-2xl sm:text-3xl font-bold font-mono text-neutral-950">
            {activePeriod.total_with_deadlines.toLocaleString()}건
          </div>
          <div className="text-[11px] font-mono text-neutral-500 mt-1">
            연도·연내·완료 시한 명시
          </div>
        </div>
        <div className="p-4 col-span-2 sm:col-span-1">
          <div className="text-xs font-mono text-neutral-500 mb-1">정량 수치·단위 포함 발언</div>
          <div className="text-2xl sm:text-3xl font-bold font-mono text-neutral-950">
            {activePeriod.total_with_numbers.toLocaleString()}건
          </div>
          <div className="text-[11px] font-mono text-neutral-500 mt-1">
            발언 구체성 측정 기준
          </div>
        </div>
      </section>

      {/* VIZ 1 & 2: 정책 분야별 발언 비중 그래프 + 최근 30일과 직전 30일 비교 & 발언 구체성 테이블 */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7">
          <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-4">
            <h2 className="text-xl font-bold text-neutral-950">
              1. 정책 분야별 발언량·비중 및 직전 기간 대비 변화
            </h2>
            <span className="text-xs font-mono text-neutral-500">
              막대 클릭 시 관련 발언 검색
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-neutral-900 font-mono text-xs text-neutral-500">
                  <th className="py-2 pr-2">정책 대분류</th>
                  <th className="py-2 px-2 text-right">발언량</th>
                  <th className="py-2 px-2 text-right">비중(%)</th>
                  <th className="py-2 px-2 text-right">전기 대비</th>
                  <th className="py-2 px-2 text-right">지시/기한/부처</th>
                  <th className="py-2 pl-2 text-right">구체성</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {activePeriod.categories.map((cat) => (
                  <tr
                    key={cat.category}
                    onClick={() => {
                      if (cat.sample_doc) {
                        onOpenDocument(cat.sample_doc.doc_id);
                      } else {
                        onAskCategoryQuestion(cat.category);
                      }
                    }}
                    className="hover:bg-neutral-50 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 pr-2 font-bold text-neutral-950">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span>{cat.category}</span>
                      </div>
                      <div className="w-28 sm:w-40 h-1.5 bg-neutral-100">
                        <div
                          className="h-full bg-neutral-900"
                          style={{ width: `${Math.min(cat.share_pct * 2.2, 100)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-semibold">
                      {cat.count}건
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono">{cat.share_pct}%</td>
                    <td className="py-2.5 px-2 text-right font-mono">
                      <span
                        className={`px-1.5 py-0.5 ${
                          cat.delta_share_pct > 0
                            ? 'bg-neutral-900 text-white'
                            : cat.delta_share_pct < 0
                            ? 'bg-neutral-200 text-neutral-800'
                            : 'text-neutral-400'
                        }`}
                      >
                        {cat.delta_share_pct > 0
                          ? `+${cat.delta_share_pct}%p`
                          : `${cat.delta_share_pct}%p`}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-neutral-600">
                      {cat.directive_count} / {cat.deadline_count} / {cat.org_mention_count}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono text-neutral-900">
                      {cat.avg_specificity.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* VIZ 5 & 6: 최근 30일 vs 직전 30일 비교 + 새롭게 등장한 정책 키워드 */}
        <div className="lg:col-span-5 space-y-8">
          <div>
            <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-4">
              <h2 className="text-xl font-bold text-neutral-950">
                2. 최근 30일 vs 직전 30일 비중 비교
              </h2>
              <span className="text-xs font-mono text-neutral-500">변화폭 상위 분야</span>
            </div>
            <div className="space-y-3">
              {[...period30d.categories]
                .sort((a, b) => Math.abs(b.delta_share_pct) - Math.abs(a.delta_share_pct))
                .slice(0, 7)
                .map((c) => (
                  <div
                    key={c.category}
                    onClick={() => c.sample_doc && onOpenDocument(c.sample_doc.doc_id)}
                    className="p-3 border border-neutral-200 hover:border-neutral-900 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-xs font-mono mb-1.5">
                      <strong className="font-sans text-sm text-neutral-950">{c.category}</strong>
                      <span>
                        직전 30일 {c.prev_share_pct}% ({c.prev_count}건) → 최근 30일{' '}
                        <strong>
                          {c.share_pct}% ({c.count}건)
                        </strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 items-center text-[11px] font-mono">
                      <div className="bg-neutral-100 h-2 relative">
                        <div
                          className="bg-neutral-400 h-full"
                          style={{ width: `${Math.min(c.prev_share_pct * 2, 100)}%` }}
                        />
                      </div>
                      <div className="bg-neutral-100 h-2 relative">
                        <div
                          className="bg-neutral-950 h-full"
                          style={{ width: `${Math.min(c.share_pct * 2, 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-4">
              <h2 className="text-xl font-bold text-neutral-950">
                3. 새롭게 부상한 정책 키워드
              </h2>
              <span className="text-xs font-mono text-neutral-500">클릭 시 원문 확인</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {activePeriod.emerging_keywords.map((ek) => (
                <button
                  key={ek.keyword}
                  type="button"
                  onClick={() =>
                    ek.sample_doc_id
                      ? onOpenDocument(ek.sample_doc_id, ek.keyword)
                      : onAskCategoryQuestion(ek.keyword)
                  }
                  className="px-3 py-1.5 border border-neutral-400 hover:border-neutral-950 text-xs text-left transition-colors"
                >
                  <span className="font-bold text-neutral-950">{ek.keyword}</span>
                  <span className="font-mono text-neutral-500 ml-1.5">
                    ({ek.previous_count}→{ek.current_count}건
                    {ek.is_brand_new ? ' · NEW' : ''})
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* VIZ 3 & 4: 정책별 월간 비중 변화 & 정책 의제 스트림 그래프 (SVG) */}
      <section className="border-t-2 border-neutral-950 pt-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-6 gap-2">
          <div>
            <h2 className="text-xl font-bold text-neutral-950">
              4. 정책 의제 월간 스트림 그래프 및 월별 발언 비중 변화 (2025.06 ~ 2026.11)
            </h2>
            <p className="text-xs text-neutral-600 mt-1">
              취임 이후 18개월간 상위 6대 핵심 정책 분야({top6Categories.join(' · ')})의 월별 발언량
              흐름과 비중 변화를 보여줍니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
            {top6Categories.map((cat, idx) => (
              <span key={cat} className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-3 inline-block border border-neutral-900"
                  style={{ backgroundColor: STREAM_PALETTE[idx % STREAM_PALETTE.length] }}
                />
                <span>{cat}</span>
              </span>
            ))}
          </div>
        </div>

        {/* SVG Stacked Stream/Bar Chart */}
        <div className="w-full overflow-x-auto border border-neutral-200 p-4 bg-white">
          <svg
            viewBox="0 0 900 260"
            className="w-full min-w-[640px] h-64"
            role="img"
            aria-label="정책 의제 월간 스트림 그래프"
          >
            {signalData.monthly_series.map((mItem, mIdx) => {
              const x = 40 + mIdx * 47;
              const barWidth = 30;
              const totalTop6 =
                top6Categories.reduce((acc, c) => acc + (mItem.counts[c] || 0), 0) || 1;
              let currentY = 215;

              return (
                <g
                  key={mItem.month}
                  className="cursor-pointer"
                  onClick={() => onAskCategoryQuestion(top6Categories[0])}
                >
                  {top6Categories.map((cat, cIdx) => {
                    const val = mItem.counts[cat] || 0;
                    const h = Math.max((val / Math.max(totalTop6, 60)) * 170, 0);
                    currentY -= h;
                    return (
                      <rect
                        key={`${mItem.month}-${cat}`}
                        x={x}
                        y={currentY}
                        width={barWidth}
                        height={h}
                        fill={STREAM_PALETTE[cIdx % STREAM_PALETTE.length]}
                        stroke="#ffffff"
                        strokeWidth="0.5"
                      >
                        <title>
                          {mItem.month} {cat}: {val}건 (월 비중 {mItem.shares[cat]}%)
                        </title>
                      </rect>
                    );
                  })}
                  <text
                    x={x + barWidth / 2}
                    y={235}
                    textAnchor="middle"
                    className="text-[10px] fill-neutral-600 font-mono"
                  >
                    {mItem.month.slice(2)}
                  </text>
                  <text
                    x={x + barWidth / 2}
                    y={248}
                    textAnchor="middle"
                    className="text-[9px] fill-neutral-400 font-mono"
                  >
                    ({mItem.total_docs}건)
                  </text>
                </g>
              );
            })}
            <line x1="30" y1="215" x2="885" y2="215" stroke="#0a0a0a" strokeWidth="1" />
          </svg>
        </div>
      </section>

      {/* VIZ 4: 발언 키워드 월간 히트맵 */}
      <section className="border-t border-neutral-300 pt-8">
        <div className="flex items-baseline justify-between mb-4">
          <h2 className="text-xl font-bold text-neutral-950">
            5. 주요 정책 키워드 월별 출현 히트맵
          </h2>
          <span className="text-xs font-mono text-neutral-500">
            셀 클릭 시 해당 키워드 발언 검색
          </span>
        </div>
        <div className="overflow-x-auto border border-neutral-200">
          <table className="w-full text-xs font-mono border-collapse min-w-[680px]">
            <thead>
              <tr className="bg-neutral-100 border-b border-neutral-300 text-neutral-600">
                <th className="py-2 px-3 text-left font-sans">정책 키워드</th>
                {signalData.monthly_series.map((m) => (
                  <th key={m.month} className="py-2 px-1.5 text-center">
                    {m.month.slice(2)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {signalData.keyword_heatmap.slice(0, 14).map((row) => (
                <tr key={row.keyword} className="hover:bg-neutral-50">
                  <td className="py-2 px-3 font-sans font-bold text-neutral-900">
                    <button
                      type="button"
                      onClick={() => onAskCategoryQuestion(row.keyword)}
                      className="hover:underline text-left"
                    >
                      {row.keyword}
                    </button>
                  </td>
                  {row.monthly.map((cell) => {
                    const bgClass =
                      cell.count >= 25
                        ? 'bg-neutral-950 text-white font-bold'
                        : cell.count >= 12
                        ? 'bg-neutral-700 text-white'
                        : cell.count >= 5
                        ? 'bg-neutral-300 text-neutral-950'
                        : cell.count >= 1
                        ? 'bg-neutral-100 text-neutral-700'
                        : 'bg-white text-neutral-300';
                    return (
                      <td
                        key={`${row.keyword}-${cell.month}`}
                        onClick={() => onAskCategoryQuestion(`${cell.month} ${row.keyword}`)}
                        className={`py-2 px-1 text-center cursor-pointer border-l border-neutral-100 ${bgClass}`}
                        title={`${cell.month} '${row.keyword}': ${cell.count}건`}
                      >
                        {cell.count}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* VIZ 7, 8, 9: 정책 분야 간 동시 언급 네트워크 + 정책 지시 유형별 분포 + 주요 발언 집중 날짜 */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 border-t border-neutral-300 pt-8">
        {/* Co-mention Network SVG */}
        <div className="lg:col-span-6">
          <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-4">
            <h2 className="text-xl font-bold text-neutral-950">
              6. 정책 분야 간 동시 언급 네트워크
            </h2>
            <span className="text-xs font-mono text-neutral-500">
              노드 클릭 시 복합 정책 발언 탐색
            </span>
          </div>
          <div className="border border-neutral-200 p-4 bg-neutral-50">
            <svg
              viewBox="0 0 500 360"
              className="w-full h-72"
              role="img"
              aria-label="정책 분야 간 동시 언급 네트워크"
            >
              {(() => {
                const nodes = signalData.co_mention_network.nodes.slice(0, 12);
                const cx = 250;
                const cy = 180;
                const radius = 130;
                const coords: Record<string, { x: number; y: number; count: number }> = {};
                nodes.forEach((n, idx) => {
                  const angle = (idx / nodes.length) * 2 * Math.PI - Math.PI / 2;
                  coords[n.id] = {
                    x: cx + radius * Math.cos(angle),
                    y: cy + radius * Math.sin(angle),
                    count: n.count,
                  };
                });

                return (
                  <>
                    {signalData.co_mention_network.edges.map((edge, eIdx) => {
                      const u = coords[edge.source];
                      const v = coords[edge.target];
                      if (!u || !v) return null;
                      const isHighlighted =
                        !selectedNetNode ||
                        edge.source === selectedNetNode ||
                        edge.target === selectedNetNode;
                      return (
                        <line
                          key={`edge-${eIdx}`}
                          x1={u.x}
                          y1={u.y}
                          x2={v.x}
                          y2={v.y}
                          stroke={isHighlighted ? '#171717' : '#e5e5e5'}
                          strokeWidth={Math.min(Math.max(edge.weight / 35, 1), 5)}
                          strokeOpacity={isHighlighted ? 0.65 : 0.2}
                        >
                          <title>
                            {edge.source} ↔ {edge.target}: 동시 언급 {edge.weight}건
                          </title>
                        </line>
                      );
                    })}
                    {nodes.map((n) => {
                      const pos = coords[n.id];
                      const r = Math.min(Math.max(Math.sqrt(n.count) * 0.9, 12), 24);
                      const isSelected = selectedNetNode === n.id;
                      return (
                        <g
                          key={n.id}
                          className="cursor-pointer"
                          onClick={() => {
                            setSelectedNetNode(isSelected ? '' : n.id);
                            onAskCategoryQuestion(n.id);
                          }}
                        >
                          <circle
                            cx={pos.x}
                            cy={pos.y}
                            r={r}
                            fill={isSelected ? '#0a0a0a' : '#ffffff'}
                            stroke="#0a0a0a"
                            strokeWidth="2"
                          />
                          <text
                            x={pos.x}
                            y={pos.y + 4}
                            textAnchor="middle"
                            className={`text-[10px] font-bold ${
                              isSelected ? 'fill-white' : 'fill-neutral-950'
                            }`}
                          >
                            {n.name}
                          </text>
                        </g>
                      );
                    })}
                  </>
                );
              })()}
            </svg>
            <div className="mt-2 text-xs text-neutral-600 flex flex-wrap gap-2">
              <span className="font-mono font-semibold">주요 동시 언급 쌍:</span>
              {signalData.co_mention_network.edges.slice(0, 5).map((e) => (
                <button
                  key={`${e.source}-${e.target}`}
                  type="button"
                  onClick={() => onAskCategoryQuestion(`${e.source} 및 ${e.target}`)}
                  className="underline hover:text-neutral-950 font-mono"
                >
                  {e.source}×{e.target}({e.weight}건)
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Directive Type Distribution & Peak Dates */}
        <div className="lg:col-span-6 space-y-8">
          <div>
            <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-4">
              <h2 className="text-xl font-bold text-neutral-950">
                7. 정책 지시의 유형별 분포
              </h2>
              <span className="text-xs font-mono text-neutral-500">10대 지시 유형</span>
            </div>
            <div className="space-y-2">
              {signalData.directive_distribution.map((dd) => {
                const maxCnt = Math.max(signalData.directive_distribution[0]?.count || 1, 1);
                return (
                  <div
                    key={dd.type}
                    onClick={() => dd.sample_doc_id && onOpenDocument(dd.sample_doc_id)}
                    className="flex items-center gap-3 py-1 cursor-pointer hover:bg-neutral-50"
                  >
                    <span className="w-28 text-xs font-bold text-neutral-900 shrink-0">
                      {dd.type}
                    </span>
                    <div className="flex-1 h-3 bg-neutral-100">
                      <div
                        className="h-full bg-neutral-900"
                        style={{ width: `${Math.round((dd.count / maxCnt) * 100)}%` }}
                      />
                    </div>
                    <span className="w-14 text-right text-xs font-mono font-semibold text-neutral-900">
                      {dd.count}건
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between border-b border-neutral-900 pb-2 mb-3">
              <h2 className="text-xl font-bold text-neutral-950">
                8. 주요 발언·지시가 집중된 날짜
              </h2>
              <span className="text-xs font-mono text-neutral-500">클릭 시 원문 이동</span>
            </div>
            <div className="divide-y divide-neutral-200 border-t border-b border-neutral-200 text-xs">
              {signalData.peak_dates.slice(0, 6).map((pd) => (
                <div
                  key={pd.date}
                  onClick={() => onOpenDocument(pd.sample_doc_id)}
                  className="py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-neutral-50"
                >
                  <div className="truncate">
                    <span className="font-mono font-bold text-neutral-950 mr-2">{pd.date}</span>
                    <span className="text-neutral-800 font-medium">{pd.sample_title}</span>
                  </div>
                  <div className="font-mono text-neutral-500 shrink-0">
                    발언 {pd.doc_count}건 (지시 {pd.directive_count})
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* VIZ 10: 국무회의·수석보좌관회의별 주요 정책 주제 */}
      <section className="border-t-2 border-neutral-950 pt-8">
        <div className="flex items-baseline justify-between mb-4">
          <div>
            <h2 className="text-xl font-bold text-neutral-950">
              9. 국무회의·수석보좌관회의 회차별 주요 정책 의제 및 지시 사항
            </h2>
            <p className="text-xs text-neutral-600 mt-1">
              일반 연설문보다 구체적인 부처별 정책 지시와 법령 심의·의결이 집중된 국무회의·수석보좌관회의
              기록입니다.
            </p>
          </div>
          <span className="text-xs font-mono text-neutral-500">
            총 {signalData.cabinet_meetings.length}회 주요 회의 수록
          </span>
        </div>

        <div className="overflow-x-auto border border-neutral-200">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-neutral-100 border-b border-neutral-300 font-mono text-xs text-neutral-600">
                <th className="py-2.5 px-3">일자</th>
                <th className="py-2.5 px-3">회의명</th>
                <th className="py-2.5 px-3">다룬 정책 분야</th>
                <th className="py-2.5 px-3">지시 유형 및 소관 부처</th>
                <th className="py-2.5 px-3">핵심 발언 요약</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {signalData.cabinet_meetings.slice(0, 15).map((cm) => (
                <tr
                  key={cm.doc_id}
                  onClick={() => onOpenDocument(cm.doc_id)}
                  className="hover:bg-neutral-50 cursor-pointer"
                >
                  <td className="py-3 px-3 font-mono font-bold text-neutral-950 whitespace-nowrap">
                    {cm.date}
                  </td>
                  <td className="py-3 px-3 font-semibold text-neutral-950">{cm.title}</td>
                  <td className="py-3 px-3">
                    <div className="flex flex-wrap gap-1">
                      {cm.categories.map((c) => (
                        <span
                          key={c}
                          className="px-1.5 py-0.5 bg-neutral-100 text-neutral-800 text-xs"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-xs">
                    <div className="font-mono text-neutral-800">
                      {cm.directive_types.slice(0, 2).join(', ') || '국정 점검'}
                    </div>
                    <div className="text-neutral-500">
                      {cm.mentioned_orgs.slice(0, 3).join(' · ')}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-xs text-neutral-700 max-w-md">
                    <p className="line-clamp-2">{cm.quote}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
