/**
 * 근거 선택: 관련성 하한 · 같은 발언 중복 병합(공식 원문을 대표 출처로) · 문서당 개수 제한 · 표시 문장 고르기
 */
import { containment, countTerm } from './normalize';
import type { QueryPlan } from './queryIntent';
import type { ScoredEvidence } from './resultReranker';
import type { ValidatedEvidence } from './types';

export interface SelectedEvidence extends ScoredEvidence {
  /** 화면에 보일 문장 (자르지 않은 완결 문장) */
  display: string[];
  /** 직접 인용으로 보일 수 있는지 */
  quotable: boolean;
  /** 같은 발언을 전한 다른 출처 */
  alsoIn: ValidatedEvidence[];
}

const LIMITS: Record<string, number> = {
  direct_quote: 4,
  stance: 4,
  directive: 4,
  change: 4,
  recent: 3,
  specific_time: 4,
  implementation: 3,
  numeric: 3,
  overview: 4,
  compare: 4,
  followup: 3,
};

/** 질문과 관련된 문장만 골라 완결 문장 단위로 돌려준다 */
export function pickDisplaySentences(ev: ValidatedEvidence, terms: string[]): { sentences: string[]; quotable: boolean } {
  // 보도 속 아주 짧은 인용(예: '재계 편들기이자 월권행위')은 문맥이 잘리므로, 보도 문장 전체를 간접 인용으로 보여준다
  const shortQuotes = ev.attribution === 'reported_quote' && ev.quoteSentences.join('').length < 28 && ev.reportSentences.length > 0;
  const quotable = ev.quoteSentences.length > 0 && !shortQuotes;
  const pool = quotable ? ev.quoteSentences : ev.reportSentences;
  if (pool.length === 0) return { sentences: [], quotable };
  const flatTerms = terms.flatMap((t) => t.split('+'));
  const scores = pool.map((s) => flatTerms.reduce((acc, t) => acc + (countTerm(s, t) > 0 ? 1 : 0), 0));
  let best = 0;
  scores.forEach((s, i) => {
    if (s > scores[best]) best = i;
  });
  if (scores[best] === 0) {
    // 문장 하나에 모이지 않고 여러 문장에 걸쳐 일치한 경우: 앞의 두 문장
    return { sentences: pool.slice(0, Math.min(2, pool.length)), quotable };
  }
  const picked = [best];
  // 짧은 문장은 앞뒤 문장을 붙여 문맥을 보존
  if (pool[best].length < 45) {
    if (best + 1 < pool.length) picked.push(best + 1);
    else if (best - 1 >= 0) picked.unshift(best - 1);
  } else if (best + 1 < pool.length && scores[best + 1] > 0 && pool[best].length + pool[best + 1].length < 300) {
    picked.push(best + 1);
  }
  return { sentences: picked.map((i) => pool[i]), quotable };
}

function sameRemark(a: string, b: string): boolean {
  if (!a || !b) return false;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  return containment(short, long) >= 0.6;
}

export function selectEvidence(scored: ScoredEvidence[], plan: QueryPlan): { selected: SelectedEvidence[]; candidates: number } {
  if (scored.length === 0) return { selected: [], candidates: 0 };
  const top = scored[0].relevance;
  // 상위 근거 대비 관련성이 크게 떨어지는 자료는 개수를 채우려고 넣지 않는다
  const floorRatio = plan.concepts.length || plan.residualTerms.length ? 0.38 : 0.2;
  let pool = scored.filter((s) => s.relevance >= top * floorRatio).slice(0, 80);
  // 지시 질문: 지시 표현이 있는 근거가 충분하면 그것만 쓴다
  if (plan.intent === 'directive' || plan.intent === 'implementation') {
    const dirRe = /지시|주문|당부|요구|요청|하라|해 달라|해달라|해야 한다|검토하|마련하|챙겨|점검하|속도를 내/;
    const dirPool = pool.filter((s) => s.ev.p.dir || dirRe.test(s.ev.searchText));
    if (dirPool.length >= 2) pool = dirPool;
  }
  if (plan.wantsRecent || plan.intent === 'recent') {
    // 같은 관련성 구간에서는 최신 발언을 앞으로
    pool = [...pool].sort((a, b) => b.final * (b.ev.date >= a.ev.date ? 1.05 : 1) - a.final * (a.ev.date >= b.ev.date ? 1.05 : 1));
  }
  const limit = LIMITS[plan.intent] ?? 4;
  const perDoc = plan.events.length || plan.dateFrom ? 3 : 2;

  const selected: SelectedEvidence[] = [];
  const docCount = new Map<string, number>();

  for (const s of pool) {
    const { sentences, quotable } = pickDisplaySentences(s.ev, s.matchedTerms);
    if (sentences.length === 0) continue;
    const joined = sentences.join(' ');
    // 같은 발언이 이미 선택됐는가 (브리핑·SNS·보도가 같은 말을 전한 경우)
    const dupIdx = selected.findIndex(
      (x) => x.ev.date.slice(0, 7) === s.ev.date.slice(0, 7) || Math.abs(Date.parse(x.ev.date) - Date.parse(s.ev.date)) < 4 * 86400000
        ? sameRemark(x.display.join(' '), joined) || sameRemark(x.ev.searchText, joined)
        : false
    );
    if (dupIdx >= 0) {
      const cur = selected[dupIdx];
      // 공식 원문(신뢰도 높은 쪽)을 대표 출처로, 나머지는 관련 출처로 묶는다
      if (s.ev.trust > cur.ev.trust + 0.001 && (quotable || !cur.quotable)) {
        selected[dupIdx] = { ...s, display: sentences, quotable, alsoIn: [cur.ev, ...cur.alsoIn] };
      } else if (!cur.alsoIn.some((a) => a.id === s.ev.id)) {
        cur.alsoIn.push(s.ev);
      }
      continue;
    }
    const n = docCount.get(s.ev.docId) || 0;
    if (n >= perDoc) continue;
    // 같은 문서의 두 번째 문단은 다른 세부 주제를 보탤 때만
    if (n >= 1 && !(plan.events.length || plan.dateFrom)) {
      const first = selected.find((x) => x.ev.docId === s.ev.docId);
      if (!first || !s.facet || first.facet === s.facet) continue;
    }
    if (selected.length >= limit) {
      continue;
    }
    docCount.set(s.ev.docId, n + 1);
    selected.push({ ...s, display: sentences, quotable, alsoIn: [] });
  }

  // 시기 비교 질문: 가장 이른 발언과 가장 최근 발언이 함께 들어가도록 보정
  if (plan.intent === 'change' && selected.length >= 2) {
    const strong = pool.filter((p) => p.relevance >= top * 0.5);
    const earliest = strong.reduce((a, b) => (b.ev.date < a.ev.date ? b : a), strong[0]);
    if (earliest && !selected.some((x) => x.ev.id === earliest.ev.id) && !selected.some((x) => x.ev.docId === earliest.ev.docId)) {
      const { sentences, quotable } = pickDisplaySentences(earliest.ev, earliest.matchedTerms);
      if (sentences.length) selected[selected.length - 1] = { ...earliest, display: sentences, quotable, alsoIn: [] };
    }
  }
  return { selected, candidates: scored.length };
}
