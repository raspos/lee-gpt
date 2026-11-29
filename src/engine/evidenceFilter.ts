/**
 * 근거 선택: 관련성 하한 · 같은 발언 중복 병합(공식 원문을 대표 출처로) · 문서당 개수 제한 · 표시 문장 고르기
 */
import { containment, countTerm } from './normalize';
import type { QueryPlan } from './queryIntent';
import type { ScoredEvidence } from './resultReranker';
import type { ValidatedEvidence } from './types';
import { daysAgo, RECENT_WINDOW_DAYS } from './freshness';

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

/**
 * 질문과 관련된 문장만 골라 완결 문장 단위로 돌려준다.
 * 문단 전체가 관련 있어도 출력할 문장 하나하나를 다시 검증한다.
 * - 직접 인용 문장에 질문어가 없으면, 질문어가 든 간접 보고 문장을 쓴다
 * - 둘 다 없으면 빈 배열(이 자료는 쓰지 않음). 앞 문장을 대신 내보내지 않는다
 * - 검색어가 전혀 없는 질문(회의·날짜만 지정)만 앞 문장을 쓴다
 */
export function pickDisplaySentences(ev: ValidatedEvidence, terms: string[]): { sentences: string[]; quotable: boolean } {
  const specs = terms.filter(Boolean).map((t) => t.split('+'));
  const relevantScore = (sentence: string) => specs.reduce((acc, parts) => acc + (parts.every((p) => countTerm(sentence, p) > 0) ? 1 : 0), 0);
  // 보도 속 아주 짧은 인용은 문맥이 잘리므로 보도 문장 전체를 간접 인용으로 보여준다
  const shortQuotes = ev.attribution === 'reported_quote' && ev.quoteSentences.join('').length < 28 && ev.reportSentences.length > 0;

  const choose = (pool: string[]): string[] => {
    if (pool.length === 0) return [];
    if (specs.length === 0) return pool.slice(0, Math.min(2, pool.length));
    const scores = pool.map(relevantScore);
    let best = -1;
    scores.forEach((sc, i) => {
      if (sc > 0 && (best < 0 || sc > scores[best])) best = i;
    });
    if (best < 0) return [];
    const picked = [best];
    if (pool[best].length < 45) {
      // 아주 짧은 문장은 바로 뒤(없으면 앞) 문장을 붙여 문맥을 보존
      if (best + 1 < pool.length) picked.push(best + 1);
      else if (best - 1 >= 0) picked.unshift(best - 1);
    } else if (best + 1 < pool.length && scores[best + 1] > 0 && pool[best].length + pool[best + 1].length < 300) {
      picked.push(best + 1);
    }
    return picked.map((i) => pool[i]);
  };

  if (ev.quoteSentences.length > 0 && !shortQuotes) {
    const q = choose(ev.quoteSentences);
    if (q.length) return { sentences: q, quotable: true };
  }
  const r = choose(ev.reportSentences);
  if (r.length) return { sentences: r, quotable: false };
  return { sentences: [], quotable: false };
}

function sameRemark(a: string, b: string): boolean {
  if (!a || !b) return false;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  return containment(short, long) >= 0.6;
}

export function selectEvidence(scored: ScoredEvidence[], plan: QueryPlan): { selected: SelectedEvidence[]; candidates: number } {
  if (scored.length === 0) return { selected: [], candidates: 0 };
  // ── 이중 검색: (A) 전체 기간 종합 순위 상위 + (B) 최근 30일 발언 중 관련성 상위
  // 최신 발언이 전체 기간 상위 후보에 들지 못했다는 이유만으로 영구히 빠지지 않게 한다.
  const nowMs = plan.nowMs ?? Date.now();
  const poolA = scored.slice(0, 80);
  const useRecent = plan.rankMode !== 'specific' && plan.rankMode !== 'history';
  const poolB = useRecent
    ? scored
        .filter((x) => daysAgo(x.ev.date, nowMs) <= RECENT_WINDOW_DAYS)
        .sort((x, y) => y.relN - x.relN)
        .slice(0, 12)
    : [];
  const seen = new Set<string>();
  let pool = [...poolA, ...poolB].filter((x) => (seen.has(x.ev.id) ? false : (seen.add(x.ev.id), true)));
  pool.sort((x, y) => y.final - x.final);
  const top = scored[0].relevance;
  // 지시 질문: 지시 표현이 있는 근거가 충분하면 그것만 쓴다
  if (plan.intent === 'directive' || plan.intent === 'implementation') {
    const dirRe = /지시|주문|당부|요구|요청|하라|해 달라|해달라|해야 한다|검토하|마련하|챙겨|점검하|속도를 내/;
    const dirPool = pool.filter((s) => s.ev.p.dir || dirRe.test(s.ev.searchText));
    if (dirPool.length >= 2) pool = dirPool;
  }
  // 현재 입장·일반 질문: 최근 30일 안에 직접 관련 발언(관련성 60 이상)이 있으면 가장 최근 것을 맨 앞에 둔다
  if (useRecent) {
    const recentStrong = pool
      .filter((x) => { const d = daysAgo(x.ev.date, nowMs); return (d <= 7 && x.relN >= 35) || (d <= RECENT_WINDOW_DAYS && x.relN >= 45); })
      .sort((x, y) => y.ev.date.localeCompare(x.ev.date) || y.relN - x.relN)[0];
    if (recentStrong) pool = [recentStrong, ...pool.filter((x) => x !== recentStrong)];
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
