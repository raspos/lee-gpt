/**
 * AI ON 분석 계획(구조화된 도구 명령)
 *
 * AI는 자연어 질문과 직전 분석 상태를 보고 이 구조 하나를 만든다.
 * 프로그램은 값을 검증·보정한 뒤 검증된 검색·집계 도구로만 실행한다.
 * 후속 질문에서는 직전 계획을 그대로 받고 사용자가 바꾼 항목만 고친 전체 계획을 돌려받는다.
 */

export const OPERATIONS = ['search', 'trend', 'compare_periods', 'compare_entities', 'rank_topics', 'breakdown'] as const;
export type Operation = (typeof OPERATIONS)[number];
export const GOALS = ['show', 'meaning', 'change', 'implication'] as const;
export type Goal = (typeof GOALS)[number];

export interface PlanPeriod {
  label: string;
  from: string;
  to: string;
}

export interface AnalysisPlan {
  /** search: 발언 검색 · trend: 월별 빈도 · compare_periods: 기간 비교 · compare_entities: 국가·기관·인물 언급 비교 · rank_topics: 정책 주제 순위 · breakdown: 세부 주제 분류 */
  operation: Operation;
  /** 분석 대상 주제 (예: 부동산, 지역 균형발전). 국가 비교·순위에서는 비워도 된다 */
  topic: string;
  /** 주제 안에서 좁힌 세부 주제 (예: 주택가격). 없으면 빈 문자열 */
  focus: string;
  /** 비교 대상(국가·기관·인물) 또는 세분화할 상위 주제 */
  entities: string[];
  granularity: 'total' | 'monthly';
  /** 단일 검색·집계 기간. 빈 문자열이면 전체 기간 */
  from: string;
  to: string;
  /** compare_periods 전용 비교 기간 (2개 이상) */
  periods: PlanPeriod[];
  sources: 'all' | 'official' | 'direct';
  goal: Goal;
  /** 실제 발언에 근거한 AI 해석이 필요한가 */
  analysis: boolean;
}

/** OpenAI 구조화 출력용 JSON 스키마 (strict) */
export const PLAN_JSON_SCHEMA = {
  type: 'object',
  properties: {
    operation: { type: 'string', enum: [...OPERATIONS] },
    topic: { type: 'string' },
    focus: { type: 'string' },
    entities: { type: 'array', items: { type: 'string' } },
    granularity: { type: 'string', enum: ['total', 'monthly'] },
    from: { type: 'string' },
    to: { type: 'string' },
    periods: {
      type: 'array',
      items: {
        type: 'object',
        properties: { label: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' } },
        required: ['label', 'from', 'to'],
        additionalProperties: false,
      },
    },
    sources: { type: 'string', enum: ['all', 'official', 'direct'] },
    goal: { type: 'string', enum: [...GOALS] },
    analysis: { type: 'boolean' },
  },
  required: ['operation', 'topic', 'focus', 'entities', 'granularity', 'from', 'to', 'periods', 'sources', 'goal', 'analysis'],
  additionalProperties: false,
} as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

function clampDate(d: string, min: string, max: string): string {
  if (!DATE.test(d) || Number.isNaN(Date.parse(d))) return '';
  if (d < min) return min;
  if (d > max) return max;
  return d;
}

/** AI가 만든 계획을 검증·보정한다. 실행할 수 없는 계획이면 null */
export function validatePlan(raw: unknown, minDate: string, maxDate: string): AnalysisPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const x = raw as Record<string, unknown>;
  const operation = OPERATIONS.includes(x.operation as Operation) ? (x.operation as Operation) : null;
  if (!operation) return null;
  const entities = Array.isArray(x.entities)
    ? [...new Set(x.entities.map((e) => str(e, 30)).filter(Boolean))].slice(0, 8)
    : [];
  let from = clampDate(str(x.from, 10), minDate, maxDate);
  let to = clampDate(str(x.to, 10), minDate, maxDate);
  if (from && to && from > to) [from, to] = [to, from];
  const periods = (Array.isArray(x.periods) ? x.periods : [])
    .map((p) => {
      const o = (p || {}) as Record<string, unknown>;
      let a = clampDate(str(o.from, 10), minDate, maxDate);
      let b = clampDate(str(o.to, 10), minDate, maxDate);
      if (a && b && a > b) [a, b] = [b, a];
      return { label: str(o.label, 20) || '기간', from: a, to: b };
    })
    .filter((p) => p.from && p.to)
    .slice(0, 4);
  const plan: AnalysisPlan = {
    operation,
    topic: str(x.topic, 60),
    focus: str(x.focus, 40),
    entities,
    granularity: x.granularity === 'monthly' ? 'monthly' : 'total',
    from,
    to,
    periods,
    sources: x.sources === 'official' || x.sources === 'direct' ? x.sources : 'all',
    goal: GOALS.includes(x.goal as Goal) ? (x.goal as Goal) : 'show',
    analysis: x.analysis === true,
  };
  // focus는 정책 세부 주제 자리다. '핵심 발언'·'원문' 같은 요청 형식이 들어오면 비운다
  if (/^(?:핵심|주요|대표|실제|관련|직접)?\s*(?:발언|원문|내용|언급|자료|인용)(?:들)?$/.test(plan.focus.replace(/\s+/g, ' ').trim())) plan.focus = '';
  // 의미·변화·함의를 묻는 계획은 해석이 필요하다
  if (plan.goal !== 'show') plan.analysis = true;
  // 실행 조건이 빠진 계획 보정
  if (operation === 'compare_entities' && plan.entities.length < 1) return null;
  if ((operation === 'search' || operation === 'trend') && !plan.topic && !plan.focus) return null;
  return plan;
}

/** 직전 분석 상태: 다음 계획 수립 때 AI에게 그대로 전달한다 (수치는 프로그램이 계산한 값) */
export interface AnalysisState {
  plan: AnalysisPlan;
  /** 프로그램이 계산한 요약 사실 (AI는 숫자를 만들지 않고 이 값을 참조만 한다) */
  facts: Record<string, unknown>;
}
