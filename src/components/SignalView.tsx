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
  { key: '2026', label: '올해' },
  { key: 'all', label: '취임 이후 전체' },
  { key: 'custom', label: '기간 지정' },
];

const STREAM_PALETTE = [
  '#171717',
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
  const [customEnd, setCustomEnd] = useState<string>('2026-11-29');
  const [selectedNetNode, setSelectedNetNode] = useState<string>('');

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
      .slice(0, 20)
      .map(([keyword, count]) => ({ keyword, count }));

    return {
      key: 'custom',
      label: `${customStart} ~ ${customEnd}`,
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
      <div className="max-w-4xl mx-auto px-4 py-12 text-sm text-[#737373]">
        데이터를 불러오는 중입니다...
      </div>
    );
  }

  const top6Categories = signalData.periods['all'].categories
    .slice(0, 6)
    .map((c) => c.category);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-12 text-[#171717]">
      {/* Minimal Header & Period Selector */}
      <header className="space-y-4 border-b border-[#E5E5E5] pb-5">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight">정책 신호</h1>
          <span className="text-xs text-[#737373]">
            {activePeriod.start_date} ~ {activePeriod.end_date} ·{' '}
            {activePeriod.total_segments !== undefined
              ? `중복 제거한 대통령 발언 ${activePeriod.total_segments.toLocaleString()}건`
              : `자료 ${activePeriod.total_documents.toLocaleString()}건`}{' '}
            · 지시 {activePeriod.total_directives.toLocaleString()}건
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PERIOD_KEYS.map((pk) => (
            <button
              key={pk.key}
              type="button"
              onClick={() => setSelectedPeriodKey(pk.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors ${
                selectedPeriodKey === pk.key
                  ? 'bg-[#171717] text-[#FFFFFF]'
                  : 'bg-[#F4F4F4] text-[#737373] hover:text-[#171717]'
              }`}
            >
              {pk.label}
            </button>
          ))}
        </div>

        {selectedPeriodKey === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <input
              type="date"
              min="2025-06-04"
              max="2026-12-31"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="border border-[#E5E5E5] rounded-lg px-2.5 py-1.5"
            />
            <span className="text-[#737373]">~</span>
            <input
              type="date"
              min="2025-06-04"
              max="2026-12-31"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="border border-[#E5E5E5] rounded-lg px-2.5 py-1.5"
            />
          </div>
        )}
      </header>

      {/* 1. 정책 분야별 발언 비중 및 변화 (Mobile-friendly bar list) */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold">정책 분야별 발언 비중</h2>
          <span className="text-xs text-[#737373]">분야 클릭 시 관련 발언 검색</span>
        </div>

        <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5]">
          {activePeriod.categories.map((cat) => (
            <div
              key={cat.category}
              onClick={() => onAskCategoryQuestion(cat.category)}
              className="py-3 flex items-center gap-3 cursor-pointer hover:bg-[#F9F9F9] px-1 transition-colors"
            >
              <div className="w-24 sm:w-28 text-sm font-medium shrink-0">
                {cat.category}
              </div>
              <div className="flex-1 h-2 bg-[#F4F4F4] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#171717] rounded-full"
                  style={{ width: `${Math.min(cat.share_pct * 2.2, 100)}%` }}
                />
              </div>
              <div className="w-16 text-right text-xs font-medium shrink-0">
                {cat.share_pct}%{' '}
                <span className="text-[#737373]">({cat.count})</span>
              </div>
              <div className="w-14 text-right text-xs shrink-0">
                <span
                  className={
                    cat.delta_share_pct > 0
                      ? 'text-[#171717] font-semibold'
                      : 'text-[#737373]'
                  }
                >
                  {cat.delta_share_pct > 0
                    ? `+${cat.delta_share_pct}%p`
                    : `${cat.delta_share_pct}%p`}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. 월별 정책 의제 흐름 (SVG Stream Bar) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">월별 주요 정책 의제 흐름</h2>
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#737373]">
            {top6Categories.map((cat, idx) => (
              <span key={cat} className="inline-flex items-center gap-1">
                <span
                  className="w-2.5 h-2.5 rounded-sm inline-block"
                  style={{
                    backgroundColor: STREAM_PALETTE[idx % STREAM_PALETTE.length],
                  }}
                />
                <span>{cat}</span>
              </span>
            ))}
          </div>
        </div>

        <div className="w-full overflow-x-auto border border-[#E5E5E5] rounded-xl p-4 bg-[#FFFFFF]">
          <svg
            viewBox="0 0 900 240"
            className="w-full min-w-[540px] h-56"
            role="img"
            aria-label="월별 주요 정책 의제 흐름"
          >
            {signalData.monthly_series.map((mItem, mIdx) => {
              const x = 35 + mIdx * 47;
              const barWidth = 28;
              const totalTop6 =
                top6Categories.reduce(
                  (acc, c) => acc + (mItem.counts[c] || 0),
                  0
                ) || 1;
              let currentY = 200;

              return (
                <g
                  key={mItem.month}
                  className="cursor-pointer"
                  onClick={() => onAskCategoryQuestion(top6Categories[0])}
                >
                  {top6Categories.map((cat, cIdx) => {
                    const val = mItem.counts[cat] || 0;
                    const h = Math.max(
                      (val / Math.max(totalTop6, 60)) * 160,
                      0
                    );
                    currentY -= h;
                    return (
                      <rect
                        key={`${mItem.month}-${cat}`}
                        x={x}
                        y={currentY}
                        width={barWidth}
                        height={h}
                        fill={STREAM_PALETTE[cIdx % STREAM_PALETTE.length]}
                      >
                        <title>
                          {mItem.month} {cat}: {val}건 ({mItem.shares[cat]}%)
                        </title>
                      </rect>
                    );
                  })}
                  <text
                    x={x + barWidth / 2}
                    y={220}
                    textAnchor="middle"
                    className="text-[10px] fill-[#737373]"
                  >
                    {mItem.month.slice(2)}
                  </text>
                </g>
              );
            })}
            <line
              x1="25"
              y1="200"
              x2="885"
              y2="200"
              stroke="#E5E5E5"
              strokeWidth="1"
            />
          </svg>
        </div>
      </section>

      {/* 3. 새롭게 부상한 키워드 & 정책 지시 유형 */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-8">
        <div className="space-y-3">
          <h2 className="text-base font-semibold">주요 정책 키워드</h2>
          <div className="flex flex-wrap gap-1.5">
            {activePeriod.top_keywords.slice(0, 16).map((kw) => (
              <button
                key={kw.keyword}
                type="button"
                onClick={() => onAskCategoryQuestion(kw.keyword)}
                className="px-3 py-1.5 rounded-full bg-[#F4F4F4] hover:bg-[#E5E5E5] text-xs text-[#171717] transition-colors"
              >
                {kw.keyword}{' '}
                <span className="text-[#737373] ml-0.5">{kw.count}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <h2 className="text-base font-semibold">정책 지시 유형 분포</h2>
          <div className="space-y-2">
            {signalData.directive_distribution.slice(0, 6).map((dd) => {
              const maxCnt = Math.max(
                signalData.directive_distribution[0]?.count || 1,
                1
              );
              return (
                <div
                  key={dd.type}
                  onClick={() =>
                    dd.sample_doc_id && onOpenDocument(dd.sample_doc_id)
                  }
                  className="flex items-center gap-3 text-xs cursor-pointer hover:opacity-80"
                >
                  <span className="w-24 font-medium shrink-0">{dd.type}</span>
                  <div className="flex-1 h-2 bg-[#F4F4F4] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#171717] rounded-full"
                      style={{
                        width: `${Math.round((dd.count / maxCnt) * 100)}%`,
                      }}
                    />
                  </div>
                  <span className="w-12 text-right text-[#737373]">
                    {dd.count}건
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. 정책 분야 간 동시 언급 네트워크 (SVG) */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold">정책 분야 간 동시 언급 구조</h2>
          <span className="text-xs text-[#737373]">노드 클릭 시 관련 질문 탐색</span>
        </div>
        <div className="border border-[#E5E5E5] rounded-xl p-4 bg-[#F9F9F9]">
          <svg
            viewBox="0 0 500 320"
            className="w-full h-64"
            role="img"
            aria-label="정책 분야 간 동시 언급 네트워크"
          >
            {(() => {
              const nodes = signalData.co_mention_network.nodes.slice(0, 12);
              const cx = 250;
              const cy = 160;
              const radius = 115;
              const coords: Record<
                string,
                { x: number; y: number; count: number }
              > = {};
              nodes.forEach((n, idx) => {
                const angle =
                  (idx / nodes.length) * 2 * Math.PI - Math.PI / 2;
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
                        stroke={isHighlighted ? '#171717' : '#E5E5E5'}
                        strokeWidth={Math.min(
                          Math.max(edge.weight / 40, 1),
                          4.5
                        )}
                        strokeOpacity={isHighlighted ? 0.55 : 0.2}
                      />
                    );
                  })}
                  {nodes.map((n) => {
                    const pos = coords[n.id];
                    const r = Math.min(
                      Math.max(Math.sqrt(n.count) * 0.85, 13),
                      22
                    );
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
                          fill={isSelected ? '#171717' : '#FFFFFF'}
                          stroke="#171717"
                          strokeWidth="1.5"
                        />
                        <text
                          x={pos.x}
                          y={pos.y + 3.5}
                          textAnchor="middle"
                          className={`text-[10px] font-medium ${
                            isSelected ? 'fill-[#FFFFFF]' : 'fill-[#171717]'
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
        </div>
      </section>

      {/* 5. 최근 국무회의·수석보좌관회의 주요 지시 (Mobile responsive list) */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">최근 국무회의 주요 의제 및 지시</h2>
        <div className="divide-y divide-[#E5E5E5] border-t border-b border-[#E5E5E5]">
          {signalData.cabinet_meetings.slice(0, 8).map((cm) => (
            <div
              key={cm.doc_id}
              onClick={() => onOpenDocument(cm.doc_id)}
              className="py-3.5 cursor-pointer hover:bg-[#F9F9F9] px-1 transition-colors space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#737373]">
                <span className="font-medium text-[#171717]">{cm.date}</span>
                <span>{cm.categories.join(' · ')}</span>
              </div>
              <div className="text-sm font-medium text-[#171717]">
                {cm.title}
              </div>
              {cm.quote && (
                <p className="text-xs text-[#737373] line-clamp-2">
                  “{cm.quote}”
                </p>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
