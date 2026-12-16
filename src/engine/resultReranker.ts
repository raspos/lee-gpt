/**
 * 검색 결과 재평가
 *
 * 관련성(relevance)과 출처 신뢰도(trust)를 따로 계산한다.
 * - 관련성: 개념의 핵심 표현 일치(필수 관문) + BM25식 가중 + 구절 일치 + 의도 적합성
 * - 신뢰도: 발언자 검증 결과(직접 발언 > SNS 본문 > 브리핑 인용 > 보도 인용 > 간접 화법)
 * 최종 순위는 관련성을 우선하고 신뢰도는 작은 폭으로만 반영한다.
 * (무관한 공식 자료가 직접 관련된 보도보다 앞서지 않게 하기 위함)
 */
import { withinSource } from './naturalSearch';
import type { Concept, TermSpec } from './conceptLexicon';
import { countTerm, hasTerm } from './normalize';
import { prefersLatest, type QueryPlan } from './queryIntent';
import type { ValidatedEvidence } from './types';

export interface EngineIndex {
  evidence: ValidatedEvidence[];
  maxDate: string;
  minDate: string;
  df: Map<string, number>;
  postings: Map<string, Set<ValidatedEvidence>>;
  byDoc: Map<string, ValidatedEvidence[]>;
}

export interface ScoredEvidence {
  ev: ValidatedEvidence;
  relevance: number;
  final: number;
  matchedTerms: string[];
  matchedConcepts: string[];
  exactHit: boolean;
  facet?: string;
}

export function buildIndex(evidence: ValidatedEvidence[]): EngineIndex {
  let maxDate = '0000-00-00';
  let minDate = '9999-99-99';
  const byDoc = new Map<string, ValidatedEvidence[]>();
  for (const e of evidence) {
    if (e.date > maxDate) maxDate = e.date;
    if (e.date < minDate) minDate = e.date;
    const arr = byDoc.get(e.docId);
    if (arr) arr.push(e);
    else byDoc.set(e.docId, [e]);
  }
  return { evidence, maxDate, minDate, df: new Map(), postings: new Map(), byDoc };
}

function specKey(spec: TermSpec): string {
  return Array.isArray(spec) ? spec.join('+') : spec;
}

function textOf(ev: ValidatedEvidence): string {
  return ev.searchText;
}

function stripExcluded(text: string, exclude?: string[]): string {
  if (!exclude || exclude.length === 0) return text;
  let t = text;
  for (const x of exclude) t = t.split(x).join(' ');
  return t;
}

function specMatches(text: string, spec: TermSpec): boolean {
  return Array.isArray(spec) ? spec.every((s) => hasTerm(text, s)) : hasTerm(text, spec);
}

function specTf(text: string, spec: TermSpec): number {
  if (Array.isArray(spec)) return Math.min(...spec.map((s) => countTerm(text, s)));
  return countTerm(text, spec);
}

export function idf(index: EngineIndex, spec: TermSpec): number {
  const key = specKey(spec);
  let df = index.df.get(key);
  if (df === undefined) {
    const matches = new Set<ValidatedEvidence>();
    for (const e of index.evidence) if (specMatches(textOf(e), spec)) matches.add(e);
    df = matches.size;
    index.df.set(key, df);
    index.postings.set(key, matches);
  }
  const N = index.evidence.length || 1;
  return Math.log(1 + (N - df + 0.5) / (df + 0.5));
}

function idfDf(index: EngineIndex, term: string): number {
  idf(index, term);
  return index.df.get(term) || 0;
}

function sat(tf: number): number {
  // BM25 포화 함수 (k1 = 1.2, 길이 보정은 품질 계수에서 처리)
  return (tf * 2.2) / (tf + 1.2);
}

function daysBetween(a: string, b: string): number {
  return Math.abs((Date.parse(a) - Date.parse(b)) / 86400000);
}

function qualityFactor(ev: ValidatedEvidence): number {
  const t = textOf(ev);
  const len = t.length;
  let f = 1;
  if (len < 25) f *= 0.55;
  else if (len < 40) f *= 0.8;
  else if (len > 650) f *= 0.88;
  const hangul = (t.match(/[가-힣]/g) || []).length;
  if (hangul / Math.max(len, 1) < 0.3) f *= 0.35; // 영문 게시물
  return f;
}

export function eventMatches(ev: ValidatedEvidence, plan: QueryPlan): boolean {
  if (plan.events.length === 0) return true;
  return plan.events.some((e) => e.match(ev.p.title || '', ev.p.type || ''));
}

function orgMatches(ev: ValidatedEvidence, plan: QueryPlan): boolean {
  // 주제(개념)가 있는 질문에서 기관명은 가산점만 준다 (예: '한국은행 기준금리')
  if (plan.orgs.length === 0 || plan.concepts.length > 0) return true;
  const t = textOf(ev);
  return plan.orgs.some((o) => o.aliases.some((a) => hasTerm(t, a)) || ev.p.orgs.includes(o.org));
}

function conceptScore(
  index: EngineIndex,
  text: string,
  c: Concept
): { score: number; matched: string[]; exact: boolean; facet?: string } {
  const t = stripExcluded(text, c.exclude);
  let score = 0;
  const matched: string[] = [];
  let exact = false;
  for (const spec of c.core) {
    if (!specMatches(t, spec)) continue;
    const key = specKey(spec);
    const isExact = !Array.isArray(spec) && !!c.exact?.includes(spec);
    if (isExact) exact = true;
    score += idf(index, spec) * sat(specTf(t, spec)) * (isExact ? 3 : 2);
    matched.push(key);
  }
  if (matched.length === 0) return { score: 0, matched, exact: false };
  // 핵심 표현이 여러 개 겹칠수록 직접 관련성이 높다
  score *= 1 + Math.min(matched.length - 1, 3) * 0.15;
  for (const s of c.support || []) {
    if (hasTerm(t, s)) score += idf(index, s) * 0.45;
  }
  if (c.exact) for (const ex of c.exact) if (hasTerm(t, ex)) exact = true;
  let facet: string | undefined;
  let best = 0;
  for (const f of c.facets || []) {
    const n = f.terms.filter((term) => specMatches(t, term)).length;
    if (n > best) {
      best = n;
      facet = f.label;
    }
  }
  return { score, matched, exact, facet };
}

/**
 * 근거 후보 채점. 관문을 통과하지 못한 자료는 아예 후보에 넣지 않는다.
 */
export function scoreEvidence(index: EngineIndex, plan: QueryPlan): ScoredEvidence[] {
  const out: ScoredEvidence[] = [];
  const residual = plan.residualTerms;
  // 일반 핵심어 관문: 가장 드문 단어는 반드시, 전체의 절반 이상 포함
  const residualAll = residual.map((r) => ({ r, w: idf(index, r) }));
  // 자료에 한 번도 나오지 않는 핵심어(예: '비트코인')도 개수에는 포함한다 → 나머지 흔한 낱말만으로 답을 만들지 않는다
  const residualSorted = residualAll.filter((x) => index.df.get(x.r)! > 0).sort((a, b) => b.w - a.w);
  const needResidual = plan.concepts.length === 0 && residualAll.length > 0;
  // 핵심어가 둘 이하면 모두, 셋 이상이면 3분의 2 이상 포함해야 한다
  const minResidual = residualAll.length <= 2 ? residualAll.length : Math.ceil(residualAll.length * 0.67);
  // 질문이 콕 집은 표현: 자료에 있으면 필수, 없으면 '직접 표현 없음' 안내용으로 남긴다
  const focusOk = new Map<string, string>();
  plan.focusMissing = [];
  for (const [cid, term] of Object.entries(plan.focusTerms || {})) {
    // A broad topic label is not a demand for its literal spelling: aliases such as
    // 주택시장 may be the most recent answer to 부동산 정책. Keep exact/narrow focus strict.
    const concept = plan.concepts.find((c) => c.id === cid);
    const compact = (s: string) => s.replace(/\s/g, '');
    const broadLabel = concept && compact(concept.label.replace(/\s*정책$/, '')) === compact(term)
      && !(concept.exact || []).some((e) => compact(e) === compact(term));
    if (broadLabel && (prefersLatest(plan) || plan.intent === 'change' || plan.intent === 'specific_time')) continue;
    if (idfDf(index, term) > 0 || idfDf(index, term.replace(/\s/g, '')) > 0) focusOk.set(cid, term);
    else plan.focusMissing.push(term);
  }

  // A concept must match at least one core expression. Unioning postings is
  // a lossless prefilter; exclusions and exact scoring still run below.
  const candidates = new Set<ValidatedEvidence>();
  // Removing excluded terms may create a word boundary, so use the original
  // complete scan for those concepts to preserve matching semantics.
  const usePostings = plan.concepts.length > 0 && !plan.concepts.some(c => c.exclude?.length);
  for (const c of usePostings ? plan.concepts : []) {
    for (const spec of c.core) {
      idf(index, spec);
      for (const e of index.postings.get(specKey(spec)) || []) candidates.add(e);
    }
  }
  for (const ev of index.evidence) {
    if (usePostings && !candidates.has(ev)) continue;
    if (plan.dateFrom && ev.date < plan.dateFrom) continue;
    if (plan.dateTo && ev.date > plan.dateTo) continue;
    if (!withinSource(ev, plan.searchSource)) continue;
    if (!eventMatches(ev, plan)) continue;
    if (!orgMatches(ev, plan)) continue;
    const text = textOf(ev);

    let relevance = 0;
    const matchedTerms: string[] = [];
    const matchedConcepts: string[] = [];
    let exactHit = false;
    let facet: string | undefined;

    for (const c of plan.concepts) {
      const focus = focusOk.get(c.id);
      if (focus && !hasTerm(text, focus) && !hasTerm(text, focus.replace(/\s/g, ''))) continue;
      const r = conceptScore(index, text, c);
      if (r.matched.length === 0) continue;
      relevance += r.score;
      matchedTerms.push(...r.matched);
      matchedConcepts.push(c.id);
      if (r.exact) exactHit = true;
      if (!facet && r.facet) facet = r.facet;
    }
    if (plan.concepts.length > 0 && matchedConcepts.length === 0) continue;
    if (plan.concepts.length >= 2 && matchedConcepts.length >= 2) relevance *= 1.25;

    let residualHits = 0;
    let rarestHit = residualSorted.length === 0;
    residualSorted.forEach(({ r, w }, i) => {
      const tf = countTerm(text, r);
      if (tf > 0) {
        residualHits++;
        relevance += w * sat(tf) * (plan.concepts.length ? 0.9 : 2);
        matchedTerms.push(r);
        if (i === 0) rarestHit = true;
      }
    });
    if (needResidual && (!rarestHit || residualHits < minResidual)) continue;
    if (plan.constraints?.length) {
      const alternatives = plan.constraints;
      const relevant = [...ev.quoteSentences, ...ev.reportSentences].some(s =>
        alternatives.every(group => group.some(term => s.includes(term))));
      if (!relevant) continue;
      matchedTerms.splice(0, matchedTerms.length, ...alternatives.reduce(
        (acc, terms) => acc.flatMap(prefix => terms.map(t => prefix ? prefix + '+' + t : t)), ['']));
    }

    for (const ph of plan.phrases) {
      if (text.includes(ph)) {
        relevance += 6;
        exactHit = true;
      }
    }

    // 개념·핵심어 없이 회의·기관·날짜만 지정한 질문: 지시·구체성 위주로 순위를 매긴다
    if (plan.concepts.length === 0 && residualSorted.length === 0) {
      relevance = 1 + (ev.p.dir ? 1.2 : 0) + Math.min(ev.p.orgs.length, 3) * 0.2 + Math.min(ev.p.cat.length, 2) * 0.1;
      if (plan.orgs.length) relevance += 1;
    }
    if (relevance <= 0) continue;

    // 의도 적합성
    const directiveText = /지시|주문|당부|요구|요청|하라|해 달라|해달라|검토하|마련하/.test(text);
    switch (plan.intent) {
      case 'directive':
      case 'implementation':
        if (ev.p.dir || directiveText) relevance *= 1.35;
        break;
      case 'numeric':
        if (ev.p.nums.length > 0 || /\d/.test(text)) relevance *= 1.25;
        break;
      case 'recent':
        break;
      case 'specific_time':
        if (ev.p.dir || directiveText) relevance *= 1.15;
        break;
      default:
        break;
    }
    if (plan.orgs.length && plan.intent !== 'directive' && directiveText) relevance *= 1.15;
    if (plan.orgs.length && plan.concepts.length && plan.orgs.some((o) => o.aliases.some((a) => hasTerm(text, a)))) relevance *= 1.2;
    relevance *= qualityFactor(ev);
    // Freshness changes ranking, never the topical relevance gate. Anchor to the searchable corpus.
    const age = daysBetween(index.maxDate, ev.date);
    const strength = plan.wantsRecent || plan.intent === 'recent' ? 0.9 : prefersLatest(plan) ? 0.5 : 0;
    const freshness = 1 + strength * Math.exp(-age / 30);
    const final = relevance * (0.78 + 0.22 * ev.trust) * freshness;
    out.push({ ev, relevance, final, matchedTerms, matchedConcepts, exactHit, facet });
  }
  out.sort((a, b) => b.final - a.final || b.ev.date.localeCompare(a.ev.date));
  return out;
}
