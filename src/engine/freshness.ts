/**
 * 최신성(Freshness) 모델
 *
 * 검색 실행 시점과 실제 발언일의 차이로 0~100점을 매긴다.
 * 구간 경계에서 점수가 급변하지 않도록 아래 기준점 사이를 선형 보간한다(연속 감쇠).
 *   1일 100 · 3일 95 · 7일 85 · 14일 70 · 30일 50 · 90일 25 · 180일 10 · 365일 0
 *
 * 질문 유형별로 관련성·최신성·출처 신뢰도의 비중을 달리한다. 세 점수는 모두 0~100으로 정규화한다.
 * 관련성은 '이번 질문의 최고 관련성 대비 비율'로 정규화하고, 최소 관련성 기준을 넘지 못한 자료는
 * 아무리 최신이어도 후보에서 뺀다.
 */

const POINTS: [number, number][] = [
  [0, 100],
  [1, 100],
  [3, 95],
  [7, 85],
  [14, 70],
  [30, 50],
  [90, 25],
  [180, 10],
  [365, 0],
];

export function freshnessScore(days: number): number {
  if (days <= 0) return 100;
  for (let i = 1; i < POINTS.length; i++) {
    const [d1, s1] = POINTS[i];
    const [d0, s0] = POINTS[i - 1];
    if (days <= d1) return s0 + ((s1 - s0) * (days - d0)) / (d1 - d0);
  }
  return 0;
}

export function daysAgo(date: string, nowMs: number): number {
  const t = Date.parse(`${date}T12:00:00+09:00`);
  return Math.max(0, (nowMs - t) / 86400000);
}

export type RankMode = 'general' | 'current' | 'recent' | 'specific' | 'history';

export const RANK_WEIGHTS: Record<RankMode, { rel: number; fresh: number; trust: number; label: string }> = {
  general: { rel: 0.6, fresh: 0.25, trust: 0.15, label: '일반 정책 질문' },
  current: { rel: 0.5, fresh: 0.35, trust: 0.15, label: '현재 정책 입장' },
  recent: { rel: 0.45, fresh: 0.4, trust: 0.15, label: '최근 발언 질문' },
  specific: { rel: 0.8, fresh: 0.05, trust: 0.15, label: '특정 발언·시점 검색' },
  history: { rel: 0.75, fresh: 0.05, trust: 0.2, label: '과거 발언 비교' },
};

/** 최신성과 무관하게 넘어야 하는 최소 관련성 (최고 관련성 대비 %) */
export const MIN_RELEVANCE = 35;

/** 최신 발언 집중 검색 창 (일) */
export const RECENT_WINDOW_DAYS = 30;
