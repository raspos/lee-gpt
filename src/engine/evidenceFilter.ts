/**
 * 근거 선택: 관련성 하한 · 같은 발언 중복 병합(공식 원문을 대표 출처로) · 문서당 개수 제한 · 표시 문장 고르기
 */
import { containment, countTerm } from './normalize';
import { prefersLatest, type QueryPlan } from './queryIntent';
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
  // A compound match must occur in the same displayed sentence.
  const uniqueTerms = [...new Set(terms.filter(Boolean))];
  const score = (sentence: string) => uniqueTerms.reduce((n, term) =>
    n + (term.split('+').every((part) => countTerm(sentence, part) > 0) ? 1 : 0), 0);
  const pick = (pool: string[]): string[] => {
    if (!pool.length) return [];
    // Event/date-only questions intentionally have no topical terms.
    if (!uniqueTerms.length) return pool.slice(0, 1);
    const scores = pool.map(score);
    let best = 0;
    scores.forEach((n, i) => { if (n > scores[best]) best = i; });
    if (!scores[best]) return [];
    const result = [pool[best]];
    if (best + 1 < pool.length && scores[best + 1] > 0 && pool[best].length + pool[best + 1].length < 300) {
      result.push(pool[best + 1]);
    }
    return result;
  };
  const direct = pick(ev.quoteSentences);
  const reported = pick(ev.reportSentences);
  // A short quotation may need the reporter's relevant context (e.g. a score or a one-word reply).
  if (direct.length && !(ev.attribution === 'reported_quote' && direct.join('').length < 28 && reported.length)) {
    return { sentences: direct, quotable: true };
  }
  if (reported.length) return { sentences: reported, quotable: false };
  if (direct.length) return { sentences: direct, quotable: true };
  return { sentences: [], quotable: false };
}

function sameRemark(a: string, b: string): boolean {
  if (!a || !b) return false;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  return containment(short, long) >= 0.6;
}

export interface MatchBounds { first: string; latest: string }

export function selectEvidence(scored: ScoredEvidence[], plan: QueryPlan): { selected: SelectedEvidence[]; candidates: number; bounds?: MatchBounds } {
  if (scored.length === 0) return { selected: [], candidates: 0 };
  // Filter at sentence level before calculating the relevance floor or taking a top-N.
  const eligible = scored.filter((s) => {
    if ((plan.concepts.length || plan.residualTerms.length) && !s.matchedTerms.length) return false;
    return pickDisplaySentences(s.ev, s.matchedTerms).sentences.length > 0;
  });
  if (!eligible.length) return { selected: [], candidates: scored.length };
  // Use all matches before relevance pruning, document limits and the top 80.
  const earliest = eligible.reduce((a, b) => b.ev.date < a.ev.date ? b : a);
  const latest = eligible.reduce((a, b) => b.ev.date > a.ev.date ? b : a);
  const top = Math.max(...eligible.map((s) => s.relevance));
  const floorRatio = plan.concepts.length || plan.residualTerms.length ? 0.38 : 0.2;
  let pool = eligible.filter((s) => s.relevance >= top * floorRatio);
  // 지시 질문: 지시 표현이 있는 근거가 충분하면 그것만 쓴다
  if (plan.intent === 'directive' || plan.intent === 'implementation') {
    const dirRe = /지시|주문|당부|요구|요청|하라|해 달라|해달라|해야 한다|검토하|마련하|챙겨|점검하|속도를 내/;
    const dirPool = pool.filter((s) => s.ev.p.dir || dirRe.test(s.ev.searchText));
    if (dirPool.length >= 2) pool = dirPool;
  }
  if (plan.intent === 'change') {
    const endpoints = latest === earliest ? [earliest] : [earliest, latest];
    pool = [...endpoints, ...pool.filter(s => !endpoints.includes(s))].slice(0, 80);
  } else if (prefersLatest(plan) || plan.wantsRecent || plan.intent === 'recent') {
    // The recency lane uses ALL sentence-validated topical candidates, not the relative
    // BM25 floor. A short, directly relevant new remark must not lose to a long old one.
    const newest = [...(prefersLatest(plan) || plan.intent === 'recent' ? eligible : pool)]
      .sort((a, b) => b.ev.date.localeCompare(a.ev.date) || b.final - a.final)[0];
    pool = newest ? [newest, ...pool.filter((s) => s.ev.id !== newest.ev.id).slice(0, 79)] : [];
  } else {
    pool = pool.slice(0, 80);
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
      (x) => Math.abs(Date.parse(x.ev.date) - Date.parse(s.ev.date)) <= 2 * 86400000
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

  if (prefersLatest(plan)) selected.sort((a, b) => b.ev.date.localeCompare(a.ev.date) || b.final - a.final);
  return { selected, candidates: scored.length, bounds: { first: earliest.ev.date, latest: latest.ev.date } };
}
