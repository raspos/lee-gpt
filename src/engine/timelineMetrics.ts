import type { TimelineEvent, TimelineComparison } from '../types';
import { groupRows, shiftDay, type DateRange } from './signalMetrics';

/** Shared by the timeline builder and the on-screen explanation of its wider housing scope. */
export const HOUSING_TERMS = [
  '부동산', '집값', '주택', '주택시장', '주택가격', '아파트', '전세', '월세', '전월세',
  '주거', '다주택', '공적주택', '공공주택', '공공임대', '임대주택', '매입임대', '재건축',
  '재개발', '신도시', '택지', '분양', '종부세', '종합부동산세',
];

export type ComparisonMode = 'early_vs_recent' | 'h1_vs_h2_2026' | '30d_vs_prev';
export interface Period extends DateRange { label: string }

export function timelinePeriods(latest: string): Record<ComparisonMode, [Period, Period]> {
  const year = latest.slice(0, 4);
  const recentStart = new Date(Date.UTC(Number(year), Number(latest.slice(5, 7)) - 4, 1)).toISOString().slice(0, 10);
  return {
    early_vs_recent: [
      { label: '취임 초기', start: '2025-06-04', end: '2025-09-30' },
      { label: '최근 4개월', start: recentStart, end: latest },
    ],
    h1_vs_h2_2026: [
      { label: year + '년 상반기', start: year + '-01-01', end: latest < year + '-06-30' ? latest : year + '-06-30' },
      { label: year + '년 하반기', start: year + '-07-01', end: latest < year + '-07-01' ? year + '-12-31' : latest },
    ],
    '30d_vs_prev': [
      { label: '직전 30일', start: shiftDay(latest, -59), end: shiftDay(latest, -30) },
      { label: '최근 30일', start: shiftDay(latest, -29), end: latest },
    ],
  };
}

export function timelineSummary(events: TimelineEvent[], period?: DateRange) {
  const rows = period ? events.filter(e => e.speech_date >= period.start && e.speech_date <= period.end) : events;
  return {
    rows, directives: rows.filter(e => e.is_directive),
    keywords: groupRows(rows, e => e.keywords).slice(0, 12).map(k => k.label),
  };
}

export function comparisonPeriods(events: TimelineEvent[], latest: string) {
  const periods = timelinePeriods(latest);
  const compare = (mode: ComparisonMode): TimelineComparison => {
    const [left, right] = periods[mode];
    const a = timelineSummary(events, left);
    const b = timelineSummary(events, right);
    return {
      label_a: left.label, label_b: right.label, count_a: a.rows.length, count_b: b.rows.length,
      directives_a: a.directives.length, directives_b: b.directives.length,
      top_keywords_a: a.keywords, top_keywords_b: b.keywords,
      sample_quote_a: a.rows[0]?.quote || '', sample_quote_b: b.rows[0]?.quote || '',
      sample_quotable_a: a.rows[0]?.quotable ?? false, sample_quotable_b: b.rows[0]?.quotable ?? false,
    };
  };
  return {
    early_vs_recent: compare('early_vs_recent'),
    h1_vs_h2_2026: compare('h1_vs_h2_2026'),
    '30d_vs_prev': compare('30d_vs_prev'),
  };
}

/** Pixel sizes avoid percentage-height resolution inside an auto-height grid track. */
export function barPixels(count: number, max: number) {
  return count ? Math.max(2, Math.round(108 * count / Math.max(max, 1))) : 0;
}
