/**
 * 이재명GPT 3.0 주제별 데이터저널리즘 분석 엔진
 *
 * - 기존 검색 엔진(`scoreEvidence`, `pickDisplaySentences`, `buildSegments`)과 동일한 집계 기준을 사용하여
 *   질문형 검색과 주제별 분석 페이지 간의 발언 수·월별 빈도 불일치를 없앤다.
 * - 타인의 주장(반론 없는 일각의 주장), 외교 공동발표문 등 비정책/외부 맥락 오탐을 배제한다.
 * - 단순 키워드 반복이 아닌 정책 대상·수단·방향성(`StanceProposition`) 기준으로 일관성을 검증한다.
 */
import type { TrackedPolicy } from '../types';
import { CONCEPTS, type TermSpec } from './conceptLexicon';
import { hasPolicyTerm } from './policyTerms';
import type { SegmentRecord } from './eventBuilder';
import { pickDisplaySentences } from './evidenceFilter';
import { formatDateKo, hasTerm } from './normalize';
import type { QueryPlan } from './queryIntent';
import { scoreEvidence, type EngineIndex } from './resultReranker';
import { KIND_LABEL } from './speakerValidator';
import { sourceLabel } from './sourceLabels';
import type { ValidatedEvidence } from './types';
import type { SubtopicFacet, TopicDefinition } from './topicCatalog';
import type { FullTopicRemarkRecord } from './analysisValidator';

export type ContextBucket =
  | '국무회의'
  | '수석보좌관회의'
  | '공식 연설'
  | '기자회견'
  | '현장 방문'
  | '경제계 간담회'
  | '국제회의'
  | '공식 SNS'
  | '브리핑·보도';

export interface TopicStatsSummary {
  remarkCount: number;
  documentCount: number;
  sourceCount: number;
  directiveCount: number;
  firstDate: string;
  latestDate: string;
  periodLabel: string;
  updatedAt: string;
  directCount: number;
  indirectCount: number;
}

export interface TopicMonthlyPoint {
  month: string;
  count: number;
  directiveCount: number;
  totalAllTopics: number;
  sharePct: number;
}

export interface TopicTimelineItem {
  official?: boolean;
  id: string;
  docId: string;
  date: string;
  text: string;
  quotable: boolean;
  attributionLabel: string;
  subtopic: string;
  venue: string;
  contextCategory: ContextBucket;
  kindLabel: string;
  sourceOrg: string;
  title: string;
  url: string;
  isDirective: boolean;
  isFeatured: boolean;
  alsoInCount: number;
}

export interface TopicEvidenceQuote {
  id: string;
  docId: string;
  date: string;
  text: string;
  quotable: boolean;
  attributionLabel: string;
  venue: string;
  sourceOrg: string;
  title: string;
  url: string;
  label?: string;
}

export interface PolicyShiftAnalysis {
  axis: 'policy_shift';
  code: '01';
  title: '말의 변화';
  subtitle: 'POLICY SHIFT';
  status: 'confirmed' | 'no_shift' | 'insufficient';
  changeType:
    | '기존 입장과 상충'
    | '명시적 입장 변경'
    | '정책 수단 추가'
    | '강조점 이동'
    | '상황 변화 대응'
    | '기존 입장 재확인'
    | '입장 전환'
    | '정책 보완'
    | '환경 변화 대응'
    | '변화 미확인'
    | '자료 부족';
  firstShiftDate?: string;
  /** The compared remarks can be a subset of the timeline. Dates include both endpoints. */
  periods?: Record<'early' | 'recent', {
    start: string;
    end: string;
    count: number;
    focus: string;
    focusCount: number;
    directives: number;
  }>;
  headline: string;
  summary: string;
  detailAnalysis?: string;
  dimensions: { label: string; before: string; after: string }[];
  earlyQuotes: TopicEvidenceQuote[];
  recentQuotes: TopicEvidenceQuote[];
  counterQuotes?: TopicEvidenceQuote[];
  counterNote?: string;
  caveat?: string;
}

export interface ConsistencyAnalysis {
  axis: 'consistency';
  code: '02';
  title: '말의 일관성';
  subtitle: 'CONSISTENCY';
  status: 'confirmed' | 'insufficient';
  headline: string;
  summary: string;
  detailAnalysis?: string;
  principles: {
    principle: string;
    spanLabel: string;
    periodCount: number;
    description: string;
    quotes: TopicEvidenceQuote[];
  }[];
  counterQuotes?: TopicEvidenceQuote[];
  counterNote?: string;
  caveat?: string;
}

export interface MessageContextAnalysis {
  axis: 'message_context';
  code: '03';
  title: '말의 온도차';
  subtitle: 'MESSAGE CONTEXT';
  status: 'confirmed' | 'insufficient';
  sameIssue?: string;
  headline: string;
  summary: string;
  detailAnalysis?: string;
  contexts: {
    contextName: string;
    count: number;
    focusLabel: string;
    focusCount?: number;
    directiveCount?: number;
    hasRepresentative?: boolean;
    description: string;
    quote: TopicEvidenceQuote;
  }[];
  caveat?: string;
}

export interface TopicFrequencyPeriod {
  /** Inclusive dates in the corpus, not the first and last mention of this topic. */
  start: string;
  end: string;
  days: number;
  /** Distinct timeline remarks in the topic, and all deduplicated remarks in the corpus. */
  count: number;
  total: number;
  per30d: number;
  sharePct: number;
}

export interface TopicFrequencyComparison {
  scope: 'all';
  early: TopicFrequencyPeriod;
  recent: TopicFrequencyPeriod;
}

export interface FadeOutAnalysis {
  axis: 'fade_out';
  code: '04';
  title: '언급 빈도 변화';
  periodNote?: string;
  comparison?: TopicFrequencyComparison;
  subtitle: 'MENTION FREQUENCY';
  status: 'confirmed' | 'no_fadeout' | 'insufficient';
  headline: string;
  summary: string;
  detailAnalysis?: string;
  items: {
    subtopic: string;
    earlyCount: number;
    recentCount: number;
    earlyPer30d: number;
    recentPer30d: number;
    earlySharePct: number;
    recentSharePct: number;
    lastDate: string;
    reappearedRecently: boolean;
    implementationNote?: string;
    sampleQuote?: TopicEvidenceQuote;
  }[];
  caveat: string;
}

export interface WordsAndActionsAnalysis {
  axis: 'words_and_actions';
  code: '05';
  title: '말과 행동';
  subtitle: 'WORDS & ACTIONS';
  status: 'confirmed' | 'partial' | 'unverified';
  headline: string;
  summary: string;
  detailAnalysis?: string;
  items: {
    policyId?: string;
    title: string;
    statusStage: '방향 제시' | '검토 지시' | '정책 발표' | '제도화' | '시행 확인' | '후속 자료 미확인';
    ministries: string[];
    firstRemarkDate: string;
    directiveDate?: string;
    announcedDate?: string;
    steps: {
      stage: string;
      date: string;
      detail: string;
      status: 'completed' | 'in_progress' | 'pending';
    }[];
    unverifiedNote: string;
    sourceQuote?: TopicEvidenceQuote;
  }[];
  caveat?: string;
}

export interface TopicAnalysisMeta {
  mode: string;
  primaryModel: string;
  deepModel?: string;
  verifyModel?: string;
  analyzedRemarkCount: number;
  chunkCount: number;
  generatedAt: string;
  /** Latest complete deterministic scan; generatedAt retains the AI generation date. */
  refreshedAt?: string;
  totalCostUsd?: number;
  totalCostKrw?: number;
}

export interface TopicAnalysisReport {
  slug: string;
  title: string;
  shortLabel: string;
  category: string;
  description: string;
  scopeNote: string;
  isCustom: boolean;
  conceptIds: string[];
  timelineSlug?: string;
  contentHash: string;
  generatedAt: string;
  aiEnriched: boolean;
  pipelineVersion?: string;
  analysisMeta?: TopicAnalysisMeta;
  cardHeadline: string;
  stats: TopicStatsSummary;
  monthly: TopicMonthlyPoint[];
  timeline: TopicTimelineItem[];
  analyses: {
    policyShift: PolicyShiftAnalysis;
    consistency: ConsistencyAnalysis;
    messageContext: MessageContextAnalysis;
    fadeOut: FadeOutAnalysis;
    wordsAndActions: WordsAndActionsAnalysis;
  };
  suggestedFollowUps: string[];
}

export interface TopicReportIndex {
  schema: number;
  generatedAt: string;
  updatedAt: string;
  topics: Record<string, TopicAnalysisReport>;
}

const VACUOUS_RE = /(?:이같이|이렇게|이처럼)\s*(?:말|밝|언급|적|강조|설명|전|답)(?:했다|했습니다|하며|하고)?\.?$/;
const OFF_TOPIC_ASIDE_RE = /(?:질문|답변|답하다|답하던|설명하다).{0,100}(?:바라보|웃음|농담|신발|등산화|밑창|박수)/;
const CULTURAL_NOISE_RE = /토니상|어쩌면 해피엔딩|등산화|신발\(밑창\)/;

const THIRD_PARTY_LEAD_RE =
  /^(?:일각에서|일각에서는|일부에서|일부에서는|어떤\s*분들은|어떤\s*사람들은|야당에서는|일부\s*언론은|세간에서는|누군가는|한편에서는|시중에는|반대하는\s*쪽에서는)/;
const THIRD_PARTY_END_RE =
  /(?:라고\s*주장합니다|라는\s*주장이\s*있습니다|라고들\s*합니다|라는\s*의견도\s*있습니다|라는\s*비판이\s*있습니다|라고\s*비판합니다|라고\s*우려합니다)\.?$/;
const REBUTTAL_MARK_RE =
  /(?:그러나|하지만|그렇지만|반면|오히려|저는|제가|정부는|분명합니다|아닙니다|틀렸|더\s*중요|생각한다|보아야|해야\s*합니다)/;

/** 대통령이 반론·평가 없이 타인의 주장만 소개한 문장인지 판별 */
export function isThirdPartyClaimOnly(text: string): boolean {
  const s = text.trim();
  if (!s) return true;
  if ((THIRD_PARTY_LEAD_RE.test(s) || THIRD_PARTY_END_RE.test(s)) && !REBUTTAL_MARK_RE.test(s)) {
    return true;
  }
  return false;
}

function termHit(text: string, term: string): boolean {
  if (hasTerm(text, term)) return true;
  if (term.length >= 4 && /^[가-힣\s]+$/.test(term)) {
    const compact = term.replace(/\s/g, '');
    if (hasPolicyTerm(text.replace(/\s/g, ''), compact)) return true;
  }
  return false;
}

function specHit(text: string, spec: TermSpec): boolean {
  return Array.isArray(spec) ? spec.every((part) => termHit(text, part)) : termHit(text, spec);
}

function stripExcluded(text: string, exclude?: string[]): string {
  if (!exclude?.length) return text;
  let out = text;
  for (const x of exclude) out = out.split(x).join(' ');
  return out;
}

export function isPolicySubstantive(text: string, quotable: boolean): boolean {
  const s = text.trim();
  if (s.length < 18) return false;
  if (CULTURAL_NOISE_RE.test(s)) return false;
  if (!quotable && VACUOUS_RE.test(s) && !/[“"]/.test(s)) return false;
  if (!quotable && OFF_TOPIC_ASIDE_RE.test(s) && !/(공급|규제|세제|지원|대책|시행|발표|지시|매입|정책|법률|금리|예산|관세|협상)/.test(s)) {
    return false;
  }
  return true;
}

/** 100~150자 내외의 간결한 기사형 분석 요약으로 정돈한다 */
export function trimConciseSummary(text: string, maxLen = 148): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  // 마침표 기준으로 최대 길이 이내 완결 문장을 우선 유지
  const sentences = clean.split(/(?<=[.?!다요])\s+/).filter(Boolean);
  let acc = '';
  for (const s of sentences) {
    const candidate = acc ? `${acc} ${s}` : s;
    if (candidate.length <= maxLen) acc = candidate;
    else break;
  }
  if (acc.length >= 55) return acc;
  return clean.slice(0, maxLen - 1).replace(/\s+\S*$/, '') + '…';
}

export function classifyContextBucket(e: ValidatedEvidence): ContextBucket {
  const title = `${e.p.title || ''} ${e.venue || ''} ${e.p.type || ''}`;
  if (e.kind === 'sns') return '공식 SNS';
  if (/국무회의/.test(title)) return '국무회의';
  if (/수석보좌관|수보회의|대수보/.test(title)) return '수석보좌관회의';
  if (/APEC|G7|G20|아세안|ASEAN|정상회담|정상회의|유엔|UN|다자|순방|국빈/.test(title)) return '국제회의';
  if (/경제계|재계|기업인|상공인|금융권|자본시장|경제단체|투자자|간담회.*경제|경제.*간담회/.test(title)) return '경제계 간담회';
  if (/기자회견|기자간담회|질의응답|기자단/.test(title)) return '기자회견';
  if (/현장|방문|시장|타운홀|간담회|토론회|점검/.test(title)) return '현장 방문';
  if (e.kind === 'speech' || /취임사|신년사|시정연설|경축사|기념사|연설|담화/.test(title)) return '공식 연설';
  return '브리핑·보도';
}

function listMonths(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const end = to.slice(0, 7);
  for (let guard = 0; guard < 120; guard++) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (k > end) break;
    out.push(k);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

function daysBetween(from: string, to: string): number {
  return Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1);
}

function shiftDate(date: string, deltaDays: number): string {
  return new Date(Date.parse(date) + deltaDays * 86400000).toISOString().slice(0, 10);
}

function quarterOf(date: string): string {
  const y = date.slice(0, 4);
  const m = Number(date.slice(5, 7));
  return `${y}Q${Math.ceil(m / 3)}`;
}

function fastHash(str: string): string {
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

interface MatchedRemark {
  segId: string;
  e: ValidatedEvidence;
  text: string;
  fullText: string;
  quotable: boolean;
  subtopics: string[];
  primarySubtopic: string;
  contextCategory: ContextBucket;
  isDirective: boolean;
  substantiveScore: number;
  eligibleForFeature: boolean;
  alsoInCount: number;
  sourceDocIds: string[];
}

function buildValidatedFullText(ev: ValidatedEvidence, fallbackText: string, topicExclude?: string[]): string {
  const candidates = [fallbackText, ...ev.quoteSentences, ...ev.reportSentences];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidates) {
    const s = String(raw || '').trim();
    if (!s || seen.has(s)) continue;
    if (out.length > 0 && isThirdPartyClaimOnly(s)) continue;
    if (out.length > 0 && CULTURAL_NOISE_RE.test(s)) continue;
    if (topicExclude?.some((ex) => s.includes(ex))) continue;
    seen.add(s);
    out.push(s);
    if (out.join(' ').length >= 800) break;
  }
  return (out.join(' ').trim() || fallbackText).slice(0, 900);
}

function toQuote(m: MatchedRemark, label?: string): TopicEvidenceQuote {
  return {
    id: m.segId,
    docId: m.e.docId,
    date: m.e.date,
    text: m.text,
    quotable: m.quotable,
    attributionLabel: sourceLabel(m.e.kind, m.e.attribution),
    venue: m.e.venue,
    sourceOrg: m.e.p.src,
    title: m.e.p.title,
    url: m.e.p.url,
    label,
  };
}

function matchSubtopics(text: string, facets: SubtopicFacet[], quotable = false): string[] {
  if (!isPolicySubstantive(text, quotable) || isThirdPartyClaimOnly(text)) return [];
  const scored: { label: string; count: number; idx: number }[] = [];
  facets.forEach((f, idx) => {
    const count = f.terms.filter((spec) => specHit(text, spec)).length;
    if (count > 0) scored.push({ label: f.label, count, idx });
  });
  // PF·건설경기 등 명시적 특수 분류는 우선하고, 그 외에는 일치 표현 수가 많은 세부 의제를 주 의제로 고른다
  scored.sort((a, b) => {
    const aPf = a.label.includes('PF') ? 1 : 0;
    const bPf = b.label.includes('PF') ? 1 : 0;
    return bPf - aPf || b.count - a.count || a.idx - b.idx;
  });
  return scored.map((s) => s.label);
}

function computeSubstantiveScore(text: string, quotable: boolean, isDirective: boolean, trust: number, subtopicHits: number): number {
  let score = trust * 20;
  if (quotable) score += 14;
  if (isDirective) score += 7;
  score += Math.min(subtopicHits, 3) * 5;
  if (text.length >= 40 && text.length <= 220) score += 9;
  else if (text.length > 220 && text.length <= 360) score += 4;
  if (/\d/.test(text)) score += 3;
  if (/(목표|원칙|수단|대책|계획|공급|규제|투자|개혁|지원|전환|확대|강화|예방|정상화|안정|폭락|매입|전월세)/.test(text)) score += 7;
  if (isThirdPartyClaimOnly(text)) score -= 50;
  if (VACUOUS_RE.test(text) && !quotable) score -= 50;
  if (CULTURAL_NOISE_RE.test(text)) score -= 60;
  return score;
}

/**
 * 전체 기간에 걸쳐 균형 잡힌 핵심 실제 발언 4~5건을 선정하며,
 * 가장 최근 주요 발언(14일 이내)을 반드시 포함한다.
 */
function pickFeaturedRemarks(chrono: MatchedRemark[], minCount = 4, maxCount = 5): Set<string> {
  const selected = new Set<string>();
  const eligible = chrono.filter((r) => r.eligibleForFeature);
  const pool = eligible.length >= minCount ? eligible : chrono;
  if (pool.length === 0) return selected;
  if (pool.length <= maxCount) {
    for (const r of pool) selected.add(r.segId);
    return selected;
  }

  const target = Math.min(maxCount, Math.max(minCount, pool.length));
  const usedDocs = new Set<string>();

  const pickFrom = (cands: MatchedRemark[]) => {
    const sorted = [...cands]
      .filter((r) => !selected.has(r.segId))
      .sort((a, b) => {
        const penA = usedDocs.has(a.e.docId) ? -18 : 0;
        const penB = usedDocs.has(b.e.docId) ? -18 : 0;
        return b.substantiveScore + penB - (a.substantiveScore + penA);
      });
    if (sorted[0]) {
      selected.add(sorted[0].segId);
      usedDocs.add(sorted[0].e.docId);
      return true;
    }
    return false;
  };

  // 1) 가장 최근 날짜대(최신일 기준 2일 이내) 대표 발언 1건 반드시 확보
  const latestDate = pool[pool.length - 1].e.date;
  const latestCut = shiftDate(latestDate, -2);
  const latestPool = pool.filter((r) => r.e.date >= latestCut);
  pickFrom(latestPool.length ? latestPool : pool.slice(-2));

  // 2) 초기 주요 발언 1건 확보 (전체 기간 상위 25%)
  const earlySlice = pool.slice(0, Math.max(2, Math.ceil(pool.length * 0.25)));
  pickFrom(earlySlice);

  // 3) 중간 전환점 발언 균형 배치
  const remainingSlots = target - selected.size;
  if (remainingSlots > 0) {
    const firstMs = Date.parse(pool[0].e.date);
    const lastMs = Date.parse(latestDate);
    const span = Math.max(1, lastMs - firstMs);
    for (let b = 1; b <= remainingSlots; b++) {
      const lo = firstMs + (span * b) / (remainingSlots + 1.2);
      const hi = firstMs + (span * (b + 0.9)) / (remainingSlots + 1.2);
      const midCands = pool.filter((r) => {
        const t = Date.parse(r.e.date);
        return t >= lo && t <= hi && !selected.has(r.segId);
      });
      if (!pickFrom(midCands)) pickFrom(pool);
    }
  }

  return selected;
}

function mapTrackerStage(stage: string): WordsAndActionsAnalysis['items'][number]['statusStage'] {
  if (/시행|후속 결과|성과/.test(stage)) return '시행 확인';
  if (/입법|예산|법령|제도/.test(stage)) return '제도화';
  if (/정책 발표|발표/.test(stage)) return '정책 발표';
  if (/검토/.test(stage)) return '검토 지시';
  if (/공개 지시|지시/.test(stage)) return '검토 지시';
  if (/미확인/.test(stage)) return '후속 자료 미확인';
  return '방향 제시';
}

function cleanSnippet(text: string, maxLen = 78): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= maxLen) return oneLine;
  return oneLine.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
}

function collectMatchedRemarks(
  topic: TopicDefinition,
  index: EngineIndex,
  segmentsData: { segments: SegmentRecord[]; segmentOf: Map<string, string> },
  corpusMinDate: string,
  corpusMaxDate: string
): MatchedRemark[] {
  const byId = new Map(index.evidence.map((e) => [e.id, e]));
  const segById = new Map(segmentsData.segments.map((s) => [s.id, s]));
  const matched: MatchedRemark[] = [];
  const countConcepts = topic.countConceptIds?.length
    ? CONCEPTS.filter((c) => topic.countConceptIds!.includes(c.id))
    : [];

  if (countConcepts.length > 0) {
    // 기존 검색·월별 빈도 엔진(advancedAnswer / tools)과 동일한 정식 집계 파이프라인
    const plan: QueryPlan = {
      raw: topic.title,
      resolved: topic.title,
      intent: 'direct_quote',
      usedContext: false,
      concepts: countConcepts,
      orgs: [],
      events: [],
      dateFrom: corpusMinDate,
      dateTo: corpusMaxDate,
      residualTerms: [],
      phrases: [],
      wantsOriginal: false,
      wantsRecent: false,
      wantsPast: false,
      needsTopic: false,
      focusTerms: {},
    };
    const seenSeg = new Set<string>();
    for (const s of scoreEvidence(index, plan)) {
      const d = pickDisplaySentences(s.ev, s.matchedTerms);
      if (!d.sentences.length) continue;
      const sid = segmentsData.segmentOf.get(s.ev.id) || s.ev.id;
      if (seenSeg.has(sid)) continue;
      seenSeg.add(sid);

      // 같은 세그먼트의 멤버 중 가장 실질적이고 타인의 주장만 옮기지 않은 문장을 표시문으로 고른다
      const segRecord = segById.get(sid);
      const members = (segRecord ? segRecord.members.map((id) => byId.get(id)).filter((x): x is ValidatedEvidence => !!x) : [s.ev]).sort(
        (a, b) => b.trust - a.trust
      );

      let chosenText = d.sentences[0];
      let chosenEv = s.ev;
      let chosenQuotable = d.quotable;
      let foundClean = false;

      for (const mEv of members) {
        const md = pickDisplaySentences(mEv, s.matchedTerms);
        const pools: [string[], boolean][] = md.sentences.length
          ? [[md.sentences, md.quotable], [mEv.quoteSentences, true], [mEv.reportSentences, false]]
          : [[mEv.quoteSentences, true], [mEv.reportSentences, false]];
        for (const [pool, q] of pools) {
          for (const sent of pool) {
            if (!isPolicySubstantive(sent, q) || isThirdPartyClaimOnly(sent)) continue;
            if (topic.exclude?.some((ex) => mEv.p.title.includes(ex) || sent.includes(ex))) continue;
            if (!s.matchedTerms.some((t) => t.split('+').every((p) => termHit(sent, p)))) continue;
            chosenText = sent.trim();
            chosenEv = mEv;
            chosenQuotable = q;
            foundClean = true;
            break;
          }
          if (foundClean) break;
        }
        if (foundClean) break;
      }

      const excludedForeign = topic.exclude?.some((ex) => chosenEv.p.title.includes(ex) || chosenText.includes(ex)) ?? false;
      const eligible =
        foundClean &&
        !excludedForeign &&
        isPolicySubstantive(chosenText, chosenQuotable) &&
        !isThirdPartyClaimOnly(chosenText);

      const isDir = chosenEv.p.dir;
      const subs = matchSubtopics(chosenText, topic.subtopics, chosenQuotable);
      const sourceDocIds = [...new Set(members.map((m) => m.docId))];
      matched.push({
        segId: sid,
        e: chosenEv,
        text: chosenText,
        fullText: eligible ? buildValidatedFullText(chosenEv, chosenText, topic.exclude) : chosenText,
        quotable: chosenQuotable,
        subtopics: subs,
        primarySubtopic: subs[0] || topic.shortLabel,
        contextCategory: classifyContextBucket(chosenEv),
        isDirective: isDir,
        substantiveScore: computeSubstantiveScore(chosenText, chosenQuotable, isDir, chosenEv.trust, subs.length),
        eligibleForFeature: eligible,
        alsoInCount: Math.max(0, sourceDocIds.length - 1),
        sourceDocIds,
      });
    }
  } else {
    // 세분화 주제(예: 기본소득) 또는 자유 입력 주제: 엄격 문장 일치 기반
    for (const seg of segmentsData.segments) {
      const members = seg.members
        .map((id) => byId.get(id))
        .filter((e): e is ValidatedEvidence => !!e)
        .sort((a, b) => b.trust - a.trust);
      if (!members.length) continue;

      let best: { e: ValidatedEvidence; text: string; quotable: boolean; hitCount: number; subtopics: string[] } | undefined;
      for (const e of members) {
        if (topic.exclude?.some((ex) => e.p.title.includes(ex))) continue;
        for (const [pool, quotable] of [[e.quoteSentences, true], [e.reportSentences, false]] as const) {
          for (const rawSentence of pool) {
            if (!isPolicySubstantive(rawSentence, quotable) || isThirdPartyClaimOnly(rawSentence)) continue;
            const aside = !quotable ? rawSentence.match(/질문에\s*답하다(?:가)?\s+(.+)/) : null;
            const targetText = stripExcluded(aside ? aside[1] : rawSentence, topic.exclude);
            if (topic.exclude?.some((ex) => rawSentence.includes(ex))) continue;
            const hitCount = topic.terms.filter((spec) => specHit(targetText, spec)).length;
            if (hitCount === 0) continue;
            const subs = matchSubtopics(targetText, topic.subtopics, quotable);
            const better =
              !best ||
              (quotable && !best.quotable && e.trust >= best.e.trust - 0.1) ||
              (quotable === best.quotable && (e.trust > best.e.trust || (e.trust === best.e.trust && hitCount > best.hitCount)));
            if (better) best = { e, text: rawSentence.trim(), quotable, hitCount, subtopics: subs };
          }
        }
      }
      if (!best) continue;
      const isDir = best.e.p.dir;
      const sourceDocIds = [...new Set(members.map((m) => m.docId))];
      matched.push({
        segId: seg.id,
        e: best.e,
        text: best.text,
        fullText: buildValidatedFullText(best.e, best.text, topic.exclude),
        quotable: best.quotable,
        subtopics: best.subtopics,
        primarySubtopic: best.subtopics[0] || topic.shortLabel,
        contextCategory: classifyContextBucket(best.e),
        isDirective: isDir,
        substantiveScore: computeSubstantiveScore(best.text, best.quotable, isDir, best.e.trust, best.subtopics.length),
        eligibleForFeature: true,
        alsoInCount: Math.max(0, sourceDocIds.length - 1),
        sourceDocIds,
      });
    }
  }

  matched.sort((a, b) => a.e.date.localeCompare(b.e.date) || b.substantiveScore - a.substantiveScore);
  return matched;
}

/** 주제별 전체 검증 발언 원문 레코드 추출 (AI 전수 분석 파이프라인용) */
export function extractTopicFullRemarks(
  topic: TopicDefinition,
  index: EngineIndex,
  segmentsData: { segments: SegmentRecord[]; segmentOf: Map<string, string> }
): FullTopicRemarkRecord[] {
  const corpusMinDate = index.minDate || '2025-06-04';
  const corpusMaxDate = index.maxDate || '2026-12-31';
  const matched = collectMatchedRemarks(topic, index, segmentsData, corpusMinDate, corpusMaxDate);
  return matched.map((m, idx) => ({
    rid: `R${String(idx + 1).padStart(3, '0')}`,
    id: m.segId,
    docId: m.e.docId,
    date: m.e.date,
    displayText: m.text,
    fullText: m.fullText,
    quotable: m.quotable,
    attributionLabel: sourceLabel(m.e.kind, m.e.attribution),
    venue: m.e.venue,
    contextCategory: m.contextCategory,
    sourceOrg: m.e.p.src,
    title: m.e.p.title,
    url: m.e.p.url,
    subtopics: m.subtopics,
    primarySubtopic: m.primarySubtopic,
    isDirective: m.isDirective,
    policySubstantive: m.eligibleForFeature && isPolicySubstantive(m.text, m.quotable),
    isThirdPartyOnly: isThirdPartyClaimOnly(m.text),
  }));
}

/**
 * 주제 분석 리포트 생성 (기존 검색 엔진과 동일한 집계 기준 + 6대 품질 보완)
 */
export function buildTopicAnalysisReport(
  topic: TopicDefinition,
  index: EngineIndex,
  segmentsData: { segments: SegmentRecord[]; segmentOf: Map<string, string> },
  trackers: TrackedPolicy[],
  updatedAt: string
): TopicAnalysisReport {
  const corpusMinDate = index.minDate || '2025-06-04';
  const corpusMaxDate = index.maxDate || updatedAt || '2026-11-30';

  const totalByMonth = new Map<string, number>();
  for (const seg of segmentsData.segments) {
    const ym = seg.date.slice(0, 7);
    totalByMonth.set(ym, (totalByMonth.get(ym) || 0) + 1);
  }

  const matched = collectMatchedRemarks(topic, index, segmentsData, corpusMinDate, corpusMaxDate);

  const uniqueDocs = new Set(matched.map((m) => m.e.docId));
  const uniqueSources = new Set(matched.flatMap((m) => m.sourceDocIds));
  const firstDate = matched[0]?.e.date || '';
  const latestDate = matched[matched.length - 1]?.e.date || '';
  const directiveCount = matched.filter((m) => m.isDirective).length;
  const directCount = matched.filter((m) => m.quotable).length;

  const stats: TopicStatsSummary = {
    remarkCount: matched.length,
    documentCount: uniqueDocs.size,
    sourceCount: uniqueSources.size,
    directiveCount,
    firstDate,
    latestDate,
    periodLabel:
      firstDate && latestDate
        ? `${firstDate.replace(/-/g, '.')} ~ ${latestDate.replace(/-/g, '.')}`
        : `${corpusMinDate.replace(/-/g, '.')} ~ ${corpusMaxDate.replace(/-/g, '.')}`,
    updatedAt: updatedAt || corpusMaxDate,
    directCount,
    indirectCount: matched.length - directCount,
  };

  const allMonths = listMonths(corpusMinDate, corpusMaxDate);
  const monthly: TopicMonthlyPoint[] = allMonths.map((month) => {
    const inMonth = matched.filter((m) => m.e.date.startsWith(month));
    const totalAll = totalByMonth.get(month) || 0;
    return {
      month,
      count: inMonth.length,
      directiveCount: inMonth.filter((m) => m.isDirective).length,
      totalAllTopics: totalAll,
      sharePct: totalAll > 0 ? Math.round((inMonth.length / totalAll) * 1000) / 10 : 0,
    };
  });

  const featuredIds = pickFeaturedRemarks(matched, 4, 5);
  const timeline: TopicTimelineItem[] = matched.map((m) => ({
    id: m.segId,
    docId: m.e.docId,
    date: m.e.date,
    text: m.text,
    quotable: m.quotable,
    attributionLabel: sourceLabel(m.e.kind, m.e.attribution),
    subtopic: m.primarySubtopic,
    venue: m.e.venue,
    contextCategory: m.contextCategory,
    kindLabel: KIND_LABEL[m.e.kind],
    sourceOrg: m.e.p.src,
    title: m.e.p.title,
    url: m.e.p.url,
    isDirective: m.isDirective,
    official: m.e.kind !== 'news',
    isFeatured: featuredIds.has(m.segId),
    alsoInCount: m.alsoInCount,
  }));

  const eligibleMatched = matched.filter((m) => m.eligibleForFeature);
  const quotePool = eligibleMatched.length ? eligibleMatched : matched;

  const usedInAnalyses = new Set<string>();
  const pickDistinct = (pool: MatchedRemark[], n: number): MatchedRemark[] => {
    const filtered = pool.filter((m) => m.eligibleForFeature);
    const activePool = filtered.length ? filtered : pool;
    const sorted = [...activePool].sort((a, b) => {
      const uA = usedInAnalyses.has(a.segId) ? -14 : 0;
      const uB = usedInAnalyses.has(b.segId) ? -14 : 0;
      return b.substantiveScore + uB - (a.substantiveScore + uA);
    });
    const out: MatchedRemark[] = [];
    const seenDocs = new Set<string>();
    for (const item of sorted) {
      if (out.length >= n) break;
      if (seenDocs.has(item.e.docId) && sorted.length > n * 2) continue;
      out.push(item);
      seenDocs.add(item.e.docId);
      usedInAnalyses.add(item.segId);
    }
    return out;
  };

  const policyShift = buildPolicyShift(topic, quotePool, corpusMaxDate, pickDistinct);
  const consistency = buildConsistency(topic, quotePool, pickDistinct);
  const messageContext = buildMessageContext(topic, matched, pickDistinct);
  // Frequency counts must include every match, including those unsuitable as lead quotations.
  const comparison = buildTopicFrequency(timeline, segmentsData.segments, corpusMinDate, corpusMaxDate);
  const fadeOut = buildFadeOut(topic, matched, comparison, trackers, pickDistinct);
  const wordsAndActions = buildWordsAndActions(topic, quotePool, trackers, index.evidence, pickDistinct);

  const cardHeadline =
    policyShift.status === 'confirmed'
      ? policyShift.headline
      : consistency.status === 'confirmed'
      ? consistency.headline
      : `${topic.title} 관련 발언 ${matched.length}건 확인`;

  const suggestedFollowUps = buildTopicFollowUps(topic, policyShift, wordsAndActions);

  const linkedTrackers = trackers.filter((t) => t.task_status === 'confirmed' && topic.trackerIds.includes(t.policy_id));
  const hashSeed = JSON.stringify({
    rulesVersion: 6,
    coverage: [corpusMinDate, corpusMaxDate, segmentsData.segments.length],
    slug: topic.slug,
    count: matched.length,
    ids: matched.map(m => [m.segId, m.e.date, m.primarySubtopic, m.isDirective, m.e.kind, m.e.p.url, m.text]),
    stances: topic.stances?.map((s) => s.id) || [],
    trackers: linkedTrackers.map(t => [t.policy_id, t.current_stage, t.stages, t.confirmed_speech_ids]),
  });

  return {
    slug: topic.slug,
    title: topic.title,
    shortLabel: topic.shortLabel,
    category: topic.category,
    description: topic.description,
    scopeNote: topic.scopeNote,
    isCustom: !!topic.isCustom,
    conceptIds: topic.conceptIds,
    timelineSlug: topic.timelineSlug,
    contentHash: fastHash(hashSeed),
    generatedAt: new Date().toISOString(),
    aiEnriched: false,
    cardHeadline,
    stats,
    monthly,
    timeline,
    analyses: {
      policyShift,
      consistency,
      messageContext,
      fadeOut,
      wordsAndActions,
    },
    suggestedFollowUps,
  };
}

function buildPolicyShift(
  topic: TopicDefinition,
  matched: MatchedRemark[],
  corpusMaxDate: string,
  pickDistinct: (pool: MatchedRemark[], n: number) => MatchedRemark[]
): PolicyShiftAnalysis {
  const base = { axis: 'policy_shift' as const, code: '01' as const, title: '말의 변화' as const, subtitle: 'POLICY SHIFT' as const };
  if (matched.length < 2) {
    return {
      ...base,
      status: 'insufficient',
      changeType: '자료 부족',
      headline: `${topic.shortLabel} 시기 비교 자료 부족`,
      summary: trimConciseSummary(`확인된 ${topic.title} 발언은 ${matched.length}건으로 초기와 최근의 입장 변화를 비교할 자료가 부족합니다.`),
      dimensions: [],
      earlyQuotes: matched.slice(0, 1).map((m) => toQuote(m, '확인된 발언')),
      recentQuotes: [],
      caveat: '단일 시점 또는 소수 발언만으로 입장 변화 여부를 판단할 수 없습니다.',
    };
  }

  const firstDate = matched[0].e.date;
  const lastDate = matched[matched.length - 1].e.date;
  const spanDays = daysBetween(firstDate, lastDate);
  if (spanDays < 45) {
    return {
      ...base,
      status: 'insufficient',
      changeType: '자료 부족',
      headline: firstDate === lastDate ? `${formatDateKo(firstDate)} 하루에만 발언 확인` : `${formatDateKo(firstDate)}~${formatDateKo(lastDate)} 단기 집중 발언`,
      summary: firstDate === lastDate
        ? `발언 ${matched.length}건이 모두 같은 날 나와 시기별 변화를 비교할 수 없습니다.`
        : `첫 발언과 마지막 발언의 간격이 ${spanDays}일로 짧아 시기별 변화를 판단하기 어렵습니다.`,
      dimensions: [],
      earlyQuotes: pickDistinct(matched.filter((m) => m.e.date === firstDate), firstDate === lastDate ? 2 : 1)
        .map((m) => toQuote(m, firstDate === lastDate ? '확인된 발언' : '이전 발언')),
      recentQuotes: firstDate === lastDate ? [] : pickDistinct(matched.filter((m) => m.e.date === lastDate), 1)
        .map((m) => toQuote(m, '최근 발언')),
      caveat: '시차를 둔 후속 발언이 누적돼야 변화 비교가 가능합니다.',
    };
  }

  const cutoff90 = shiftDate(corpusMaxDate, -89);
  let early = matched.filter((m) => m.e.date < cutoff90);
  let recent = matched.filter((m) => m.e.date >= cutoff90);
  if (early.length === 0 || recent.length === 0) {
    // When all records fall on one side of the cutoff, keep each date intact.
    const dates = [...new Set(matched.map((m) => m.e.date))];
    const boundary = dates[Math.floor(dates.length / 2)];
    early = matched.filter((m) => m.e.date < boundary);
    recent = matched.filter((m) => m.e.date >= boundary);
  }

  const countSub = (list: MatchedRemark[]) => {
    const map = new Map<string, number>();
    for (const m of list) {
      for (const s of m.subtopics) map.set(s, (map.get(s) || 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };

  const earlySubs = countSub(early);
  const recentSubs = countSub(recent);
  const topEarly = earlySubs[0]?.[0];
  const topRecent = recentSubs[0]?.[0];
  const period = (pool: MatchedRemark[], top?: [string, number]) => ({
    start: pool[0].e.date,
    end: pool[pool.length - 1].e.date,
    count: pool.length,
    focus: top?.[0] ?? '',
    focusCount: top?.[1] ?? 0,
    directives: pool.filter((m) => m.isDirective).length,
  });
  const periods = { early: period(early, earlySubs[0]), recent: period(recent, recentSubs[0]) };
  const focusText = (p: typeof periods.early) => p.focus ? `${p.focus} (${p.focusCount}건)` : '세부 의제 미분류';
  const newInRecent = recentSubs.filter(([label, cnt]) => cnt >= 1 && !earlySubs.some(([el]) => el === label)).map(([label]) => label);
  const earlyTopQuote = pickDistinct(topEarly ? early.filter((m) => m.subtopics.includes(topEarly)) : early, 2);
  const emergent = topEarly ? newInRecent[0] : undefined;
  const showBoth = emergent !== undefined && emergent !== topRecent;
  const recentTopQuote = pickDistinct(topRecent ? recent.filter((m) => m.subtopics.includes(topRecent)) : recent, showBoth ? 1 : 2);
  if (showBoth && !recentTopQuote[0].subtopics.includes(emergent)) {
    recentTopQuote.push(...pickDistinct(recent.filter((m) => m.subtopics.includes(emergent)), 1));
  }

  const earlyQuotes = earlyTopQuote.map((m) => toQuote(m, `이전 · ${topEarly || m.primarySubtopic}`));
  const recentQuotes = recentTopQuote.map((m) => toQuote(m,
    `최근 · ${emergent && m.subtopics.includes(emergent) ? emergent : topRecent || m.primarySubtopic}`));

  if (emergent) {
    return {
      ...base,
      periods,
      status: 'confirmed',
      changeType: '환경 변화 대응',
      headline: `최근에는 ‘${emergent}’도 언급했습니다`,
      summary: trimConciseSummary(
        `이전 시기에 가장 많이 언급한 의제는 ‘${topEarly}’입니다. 최근에는 이전 발언에서 찾지 못한 ‘${emergent}’도 등장합니다.`
      ),
      dimensions: [
        { label: '최다 세부 의제', before: focusText(periods.early), after: focusText(periods.recent) },
        { label: '정책 지시 비중', before: `${Math.round((early.filter((m) => m.isDirective).length / early.length) * 100)}%`, after: `${Math.round((recent.filter((m) => m.isDirective).length / recent.length) * 100)}%` },
      ],
      earlyQuotes,
      recentQuotes,
      caveat: '새 세부 의제 등장은 기존 입장의 철회가 아니라 환경 변화에 따른 대응 확대일 수 있습니다.',
    };
  }

  if (topEarly && topRecent && topEarly !== topRecent) {
    return {
      ...base,
      periods,
      status: 'confirmed',
      changeType: '강조점 이동',
      headline: `최근에는 ‘${topRecent}’ 언급이 가장 많았습니다`,
      summary: trimConciseSummary(
        `이전에는 ‘${topEarly}’ 관련 발언이 ${periods.early.focusCount}건으로 가장 많았습니다. 최근에는 ‘${topRecent}’ 관련 발언이 ${periods.recent.focusCount}건으로 가장 많습니다.`
      ),
      dimensions: [
        { label: '최다 세부 의제', before: `${topEarly} (${earlySubs[0][1]}건)`, after: `${topRecent} (${recentSubs[0][1]}건)` },
        { label: '지시 발언 비율', before: `${early.filter((m) => m.isDirective).length}/${early.length}건`, after: `${recent.filter((m) => m.isDirective).length}/${recent.length}건` },
      ],
      earlyQuotes,
      recentQuotes,
      caveat: '국정 단계와 현안 시점에 따라 강조하는 우선순위가 달라진 양상입니다.',
    };
  }

  const sharedFocus = topEarly && topEarly === topRecent ? topEarly : '';
  return {
    ...base,
    periods,
    status: 'no_shift',
    changeType: '변화 미확인',
    headline: sharedFocus ? `두 시기 모두 ‘${sharedFocus}’ 언급이 가장 많았습니다` : '시기별 강조점의 차이를 확인하기 어렵습니다',
    summary: trimConciseSummary(
      sharedFocus
        ? `‘${sharedFocus}’ 관련 발언은 이전 ${early.length}건 중 ${periods.early.focusCount}건, 최근 ${recent.length}건 중 ${periods.recent.focusCount}건입니다.`
        : `이전 발언 ${early.length}건과 최근 발언 ${recent.length}건에서 두 시기를 비교할 공통 세부 의제를 찾기 어렵습니다.`
    ),
    dimensions: [
      { label: '최다 세부 의제', before: focusText(periods.early), after: focusText(periods.recent) },
    ],
    earlyQuotes,
    recentQuotes,
    caveat: '공개 발언 범위 내 분석이며 미수집·비공개 논의까지 포함하지는 않습니다.',
  };
}

function buildConsistency(
  topic: TopicDefinition,
  matched: MatchedRemark[],
  pickDistinct: (pool: MatchedRemark[], n: number) => MatchedRemark[]
): ConsistencyAnalysis {
  const base = { axis: 'consistency' as const, code: '02' as const, title: '말의 일관성' as const, subtitle: 'CONSISTENCY' as const };
  if (matched.length < 2) {
    return {
      ...base,
      status: 'insufficient',
      headline: `여러 시기에 걸친 ${topic.shortLabel} 일관성 비교 자료 부족`,
      summary: trimConciseSummary(`확인된 발언이 ${matched.length}건뿐이어서 서로 다른 시기의 동일한 정책 목표·수단 유지를 검증하기 어렵습니다.`),
      principles: [],
      caveat: '서로 다른 시기의 실질적 정책 명제가 2건 이상 확인돼야 일관성을 검증할 수 있습니다.',
    };
  }

  const principles: ConsistencyAnalysis['principles'] = [];

  if (topic.stances && topic.stances.length > 0) {
    // 단순 키워드 반복이 아니라 대상+수단/목표+방향성(`StanceProposition`) 일치 여부로 검증
    for (const st of topic.stances) {
      const aligned = matched.filter((m) => {
        if (!m.eligibleForFeature) return false;
        if (st.forbidTerms?.some((f) => m.text.includes(f) || m.e.p.title.includes(f))) return false;
        const hasTarget = st.targetTerms.some((t) => specHit(m.text, t));
        const hasStance = st.stanceTerms.some((t) => specHit(m.text, t));
        return hasTarget && hasStance;
      });
      if (aligned.length < 2) continue;
      const quarters = [...new Set(aligned.map((m) => quarterOf(m.e.date)))];
      const span = daysBetween(aligned[0].e.date, aligned[aligned.length - 1].e.date);
      if (quarters.length < 2 && span < 60) continue;

      const earliest = pickDistinct(aligned.slice(0, Math.ceil(aligned.length / 2)), 1);
      const latest = pickDistinct(aligned.slice(Math.floor(aligned.length / 2)), 1);
      const quotes = [...earliest, ...latest]
        .filter((item, idx, arr) => arr.findIndex((x) => x.segId === item.segId) === idx)
        .sort((a, b) => a.e.date.localeCompare(b.e.date))
        .map((m, idx) => toQuote(m, idx === 0 ? '이전 확인' : '최근 확인'));

      if (quotes.length < 2) continue;
      principles.push({
        principle: st.label,
        spanLabel: `${aligned[0].e.date.slice(2, 7).replace('-', '.')}~${aligned[aligned.length - 1].e.date.slice(2, 7).replace('-', '.')} (${aligned.length}건 · ${quarters.length}개 분기)`,
        periodCount: quarters.length,
        description: `${quarters.length}개 분기에서 정책 대상·수단·방향이 일치하는 발언 ${aligned.length}건이 확인됐습니다.`,
        quotes,
      });
    }
  } else {
    // 자유 입력/미등록 주제: 동일 극성(긍정·확대 vs 규제·비판) 기준 확인
    const posRe = /확대|강화|지원|육성|투자|추진|개선|보호|안정|정상화/;
    const negRe = /근절|엄단|규제|차단|줄이|부담|경고|주의/;
    const candidateLabels = topic.subtopics.length ? topic.subtopics.map((s) => s.label) : [topic.title];
    for (const label of candidateLabels) {
      const subRows = (topic.subtopics.length ? matched.filter((m) => m.subtopics.includes(label)) : matched).filter(
        (m) => m.eligibleForFeature
      );
      if (subRows.length < 2) continue;
      const posRows = subRows.filter((m) => posRe.test(m.text));
      const negRows = subRows.filter((m) => negRe.test(m.text));
      const chosenPool = posRows.length >= negRows.length && posRows.length >= 2 ? posRows : negRows.length >= 2 ? negRows : [];
      if (chosenPool.length < 2) continue;
      const quarters = [...new Set(chosenPool.map((m) => quarterOf(m.e.date)))];
      const span = daysBetween(chosenPool[0].e.date, chosenPool[chosenPool.length - 1].e.date);
      if (quarters.length < 2 && span < 60) continue;

      const earliest = pickDistinct(chosenPool.slice(0, Math.ceil(chosenPool.length / 2)), 1);
      const latest = pickDistinct(chosenPool.slice(Math.floor(chosenPool.length / 2)), 1);
      const quotes = [...earliest, ...latest]
        .filter((item, idx, arr) => arr.findIndex((x) => x.segId === item.segId) === idx)
        .sort((a, b) => a.e.date.localeCompare(b.e.date))
        .map((m, idx) => toQuote(m, idx === 0 ? '이전 확인' : '최근 확인'));
      if (quotes.length < 2) continue;
      principles.push({
        principle: label,
        spanLabel: `${chosenPool[0].e.date.slice(2, 7).replace('-', '.')}~${chosenPool[chosenPool.length - 1].e.date.slice(2, 7).replace('-', '.')} (${chosenPool.length}건 · ${quarters.length}개 분기)`,
        periodCount: quarters.length,
        description: `${quarters.length}개 분기에서 같은 정책 방향을 지향하는 발언 ${chosenPool.length}건이 이어졌습니다.`,
        quotes,
      });
    }
  }

  principles.sort((a, b) => b.periodCount - a.periodCount || b.quotes.length - a.quotes.length);
  const topPrinciples = principles.slice(0, 3);

  if (topPrinciples.length === 0) {
    return {
      ...base,
      status: 'insufficient',
      headline: `${topic.shortLabel} 관련 장기 유지 원칙을 특정하기 어려움`,
      summary: trimConciseSummary(`단순 키워드 언급 외에 정책 목표·수단·방향이 동일하게 유지된 시계열 근거가 충분하지 않습니다.`),
      principles: [],
      caveat: '단순 키워드 반복은 실질적 입장 유지로 판정하지 않습니다.',
    };
  }

  const lead = topPrinciples[0].principle;
  const second = topPrinciples[1]?.principle;
  return {
    ...base,
    status: 'confirmed',
    headline: second ? `‘${lead}’와 ‘${second}’ 기조 일관 유지` : `‘${lead}’ 정책 기조 여러 시기 지속`,
    summary: trimConciseSummary(
      `대상과 정책 수단이 일치하는 발언 기준으로 ${topPrinciples[0].periodCount}개 분기 이상 ‘${lead}’${second ? ` 및 ‘${second}’` : ''} 입장이 일관되게 유지됩니다.`
    ),
    principles: topPrinciples,
    caveat: '단순 단어 반복과 정책 목표·수단·방향이 일치하는 입장 유지를 구분해 검증했습니다.',
  };
}

function buildMessageContext(
  topic: TopicDefinition,
  matched: MatchedRemark[],
  pickDistinct: (pool: MatchedRemark[], n: number) => MatchedRemark[]
): MessageContextAnalysis {
  const base = { axis: 'message_context' as const, code: '03' as const, title: '말의 온도차' as const, subtitle: 'MESSAGE CONTEXT' as const };
  const byContext = new Map<ContextBucket, MatchedRemark[]>();
  for (const m of matched) {
    const arr = byContext.get(m.contextCategory) || [];
    arr.push(m);
    byContext.set(m.contextCategory, arr);
  }

  const rankedContexts = [...byContext.entries()]
    .filter(([, arr]) => arr.length >= 1)
    .sort((a, b) => b[1].length - a[1].length);

  if (rankedContexts.length < 2) {
    return {
      ...base,
      status: 'insufficient',
      headline: '발언을 비교할 자료가 부족합니다',
      summary: rankedContexts.length
        ? `${topic.shortLabel} 관련 발언은 ${rankedContexts[0][0]}에서만 ${matched.length}건 확인됐습니다.`
        : `${topic.shortLabel} 관련 발언 중 비교할 수 있는 기록이 없습니다.`,
      contexts: [],
      caveat: '두 종류 이상의 회의·연설·SNS 등에서 발언이 확인되면 비교할 수 있습니다.',
    };
  }

  const chosen = rankedContexts.slice(0, 4).map(([ctxName, arr]) => {
    const subCounts = new Map<string, number>();
    for (const m of arr) {
      for (const label of new Set(m.subtopics)) {
        if (label && label !== topic.shortLabel) subCounts.set(label, (subCounts.get(label) || 0) + 1);
      }
    }
    const [focusLabel, focusCount] = [...subCounts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [topic.shortLabel, 0];
    const directiveCount = arr.filter((m) => m.isDirective).length;
    const focusPool = focusCount ? arr.filter((m) => m.subtopics.includes(focusLabel)) : arr;
    const eligible = focusPool.filter(m => m.eligibleForFeature);
    // Keep the legacy quote field for cache readers. Never present a filtered
    // snippet as a representative quote when the group has no eligible source.
    const rep = pickDistinct(eligible, 1)[0] || focusPool[0];

    return {
      contextName: ctxName,
      hasRepresentative: eligible.length > 0,
      count: arr.length,
      focusLabel,
      focusCount,
      directiveCount,
      description: focusCount
        ? `발언 ${arr.length}건 중 ${focusCount}건이 ‘${focusLabel}’ 관련 내용입니다.`
        : `관련 발언 ${arr.length}건을 세부 의제로 분류하기 어렵습니다.`,
      quote: toQuote(rep, ctxName),
    };
  });

  const c1 = chosen[0];
  const c2 = chosen[1];
  const sharedFocus = c1.focusCount && c2.focusCount && c1.focusLabel === c2.focusLabel;
  const headline = sharedFocus
    ? `${c1.contextName}·${c2.contextName}에서 공통으로 언급한 ‘${c1.focusLabel}’`
    : `${c1.contextName}·${c2.contextName}에서 다룬 주요 의제`;

  return {
    ...base,
    status: 'confirmed',
    headline,
    summary: trimConciseSummary(`${c1.contextName}에서는 ${c1.description} ${c2.contextName}에서는 ${c2.description}`),
    contexts: chosen,
    caveat: '각 자리에서 가장 자주 언급한 세부 의제를 하나씩 표시합니다. 한 발언이 여러 의제에 포함될 수 있습니다.',
  };
}

function frequencyMetrics(count: number, days: number, total: number) {
  return {
    per30d: Math.round(count * 3000 / days) / 100,
    sharePct: Math.round(count * 10000 / total) / 100,
  };
}

/** Use the same date cut for the topic and its subtopics. A zero denominator is missing data. */
export function buildTopicFrequency(
  timeline: ReadonlyArray<Pick<TopicTimelineItem, 'date'>>,
  allSegments: ReadonlyArray<Pick<SegmentRecord, 'date'>>,
  corpusMinDate: string,
  corpusMaxDate: string
): TopicFrequencyComparison | undefined {
  if (!timeline.length || !(daysBetween(corpusMinDate, corpusMaxDate) > 90)) return;
  function period(start: string, end: string): TopicFrequencyPeriod | undefined {
    const inPeriod = ({ date }: { date: string }) => date >= start && date <= end;
    const total = allSegments.filter(inPeriod).length;
    if (!total) return;
    const count = timeline.filter(inPeriod).length;
    const days = daysBetween(start, end);
    return { start, end, days, count, total, ...frequencyMetrics(count, days, total) };
  }
  const early = period(corpusMinDate, shiftDate(corpusMaxDate, -90));
  const recent = period(shiftDate(corpusMaxDate, -89), corpusMaxDate);
  if (early && recent) return { scope: 'all', early, recent };
}

function buildFadeOut(
  topic: TopicDefinition,
  matched: MatchedRemark[],
  comparison: TopicFrequencyComparison | undefined,
  trackers: TrackedPolicy[],
  pickDistinct: (pool: MatchedRemark[], n: number) => MatchedRemark[]
): FadeOutAnalysis {
  const periodNote = comparison
    ? `공식 자료와 보도 · 이전 ${comparison.early.start} ~ ${comparison.early.end} / 최근 ${comparison.recent.start} ~ ${comparison.recent.end} · 30일당 환산`
    : '공식 자료와 보도 · 최근 90일과 그 이전을 비교할 자료가 부족합니다.';
  const base = { axis: 'fade_out' as const, code: '04' as const, title: '언급 빈도 변화' as const, subtitle: 'MENTION FREQUENCY' as const, periodNote, comparison };
  const defaultCaveat = '길이가 다른 기간은 30일당 발언 밀도와 전체 발언 비중으로 보정했습니다. 언급 감소는 정책 포기가 아닌 단계 전환일 수 있습니다.';

  if (!comparison || matched.length < 4 || topic.subtopics.length < 2) {
    return {
      ...base,
      status: 'insufficient',
      headline: `세부 의제 언급 감소를 판정할 표본 부족`,
      summary: '세부 의제별로 발언 횟수가 줄었는지 판단하기에는 비교 자료가 부족합니다.',
      items: [],
      caveat: defaultCaveat,
    };
  }

  const { early, recent } = comparison;

  const linkedTracker = trackers.find((t) => t.task_status === 'confirmed' && topic.trackerIds.includes(t.policy_id));
  const fadeItems: FadeOutAnalysis['items'] = [];

  for (const facet of topic.subtopics) {
    const subAll = matched.filter((m) => m.subtopics.includes(facet.label));
    if (subAll.length === 0) continue;
    const earlyRows = subAll.filter((m) => m.e.date >= early.start && m.e.date <= early.end);
    const recentRows = subAll.filter((m) => m.e.date >= recent.start && m.e.date <= recent.end);
    if (earlyRows.length < 2) continue;

    const { per30d: earlyPer30d, sharePct: earlySharePct } = frequencyMetrics(earlyRows.length, early.days, early.total);
    const { per30d: recentPer30d, sharePct: recentSharePct } = frequencyMetrics(recentRows.length, recent.days, recent.total);

    const dropped = recentRows.length === 0 || (earlyPer30d > 0 && recentPer30d <= earlyPer30d * 0.55);
    if (!dropped) continue;

    const lastDate = subAll[subAll.length - 1].e.date;
    const sample = pickDistinct(earlyRows, 1)[0];
    fadeItems.push({
      subtopic: facet.label,
      earlyCount: earlyRows.length,
      recentCount: recentRows.length,
      earlyPer30d,
      recentPer30d,
      earlySharePct,
      recentSharePct,
      lastDate,
      reappearedRecently: recentRows.length > 0,
      implementationNote: linkedTracker
        ? `연계 과제 ‘${linkedTracker.title}’는 현재 ‘${linkedTracker.current_stage}’ 상태입니다.`
        : '언급 빈도 감소와 실제 부처 이행 여부는 구분해 확인해야 합니다.',
      sampleQuote: sample ? toQuote(sample, `이전 주요 언급 (${sample.e.date})`) : undefined,
    });
  }

  fadeItems.sort((a, b) => a.recentPer30d - b.recentPer30d || b.earlyPer30d - a.earlyPer30d);

  if (fadeItems.length === 0) {
    return {
      ...base,
      status: 'no_fadeout',
      headline: `최근 90일 뚜렷한 언급 감소 미확인`,
      summary: trimConciseSummary(
        `이전 ${early.days}일과 최근 ${recent.days}일을 비교한 결과, 수록 발언에서 감소 기준을 충족한 세부 의제가 없습니다.`
      ),
      items: [],
      caveat: defaultCaveat,
    };
  }

  const top = fadeItems[0];
  const headline =
    top.recentCount === 0
      ? `‘${top.subtopic}’, ${formatDateKo(top.lastDate)} 이후 최근 90일 미확인`
      : `‘${top.subtopic}’ 밀도, 30일당 ${top.earlyPer30d}건 → ${top.recentPer30d}건 감소`;

  return {
    ...base,
    status: 'confirmed',
    headline,
    summary: trimConciseSummary(
      `기간 보정 후 ‘${top.subtopic}’의 30일당 언급 밀도가 ${top.earlyPer30d}건에서 ${top.recentPer30d}건으로 줄었습니다. 다만 언급 감소가 곧 정책 폐기를 뜻하지는 않습니다.`
    ),
    items: fadeItems.slice(0, 3),
    caveat: defaultCaveat,
  };
}

function buildWordsAndActions(
  topic: TopicDefinition,
  matched: MatchedRemark[],
  trackers: TrackedPolicy[],
  evidence: ValidatedEvidence[],
  pickDistinct: (pool: MatchedRemark[], n: number) => MatchedRemark[]
): WordsAndActionsAnalysis {
  const base = { axis: 'words_and_actions' as const, code: '05' as const, title: '말과 행동' as const, subtitle: 'WORDS & ACTIONS' as const };
  const linked = trackers.filter((t) => t.task_status === 'confirmed' && topic.trackerIds.includes(t.policy_id));
  const evByDoc = new Map<string, ValidatedEvidence[]>();
  for (const e of evidence) {
    const arr = evByDoc.get(e.docId) || [];
    arr.push(e);
    evByDoc.set(e.docId, arr);
  }

  if (linked.length > 0) {
    const items: WordsAndActionsAnalysis['items'] = linked.map((t) => {
      const stages = [...t.stages].sort((a, b) => a.date.localeCompare(b.date));
      const statusStage = mapTrackerStage(t.current_stage);
      const pendingStages = stages.filter((s) => s.status !== 'completed');
      const unverifiedNote =
        pendingStages.length > 0
          ? `후속 단계(${pendingStages.map((p) => p.stage).join('·')})는 진행 중이거나 완료 자료가 아직 확인되지 않았습니다.`
          : `부처 발표·시행까지 확인됐으나 장기 효과와 세부 집행 실적은 추가 추적이 필요합니다.`;

      // 트래커에 직접 연결된 국내 정책 발언(`related_speeches`) 우선 사용 (외교 공동발표문 등 배제)
      let sourceQuote: TopicEvidenceQuote | undefined;
      for (const rs of t.related_speeches || []) {
        if (t.policy_major !== '외교·통상' && /정상회담|공동언론발표문|베트남|국빈/.test(rs.title)) continue;
        if (topic.exclude?.some((ex) => rs.title.includes(ex) || rs.quote.includes(ex))) continue;
        const ev = evByDoc.get(rs.doc_id)?.find(x => x.id === rs.paragraph_id);
        // A tracker link alone is not evidence: the current validated corpus must resolve it.
        if (!ev || ev.p.url !== rs.url || ev.date !== rs.speech_date) continue;
        sourceQuote = {
          id: rs.paragraph_id || rs.doc_id,
          docId: rs.doc_id,
          date: rs.speech_date,
          text: rs.quote,
          quotable: ev.attribution === 'direct' || ev.attribution === 'sns_own' || ev.quoteSentences.some((q) => q.includes(rs.quote.slice(0, 20))),
          attributionLabel: sourceLabel(ev.kind, ev.attribution),
          venue: ev.venue || rs.event_name || rs.speech_type,
          sourceOrg: rs.source_org,
          title: rs.title,
          url: rs.url,
          label: t.related_followup_docs.some(f => f.explicit_citation && f.speech_paragraph_id === rs.paragraph_id) ? '후속 조치 근거 발언' : '같은 주제 발언',
        };
        break;
      }

      if (!sourceQuote) {
        const cleanPool = matched.filter(
          (m) =>
            m.eligibleForFeature &&
            (t.policy_major === '외교·통상' || !/정상회담|공동언론발표문|베트남/.test(m.e.p.title))
        );
        const dirQuote = pickDistinct(cleanPool.filter((m) => m.isDirective), 1)[0] || pickDistinct(cleanPool, 1)[0];
        if (dirQuote) sourceQuote = toQuote(dirQuote, '관련 대통령 발언·지시');
      }

      return {
        policyId: t.policy_id,
        title: t.title,
        statusStage,
        ministries: t.ministries,
        firstRemarkDate: t.first_directive_date,
        directiveDate: t.first_directive_date,
        announcedDate: t.policy_announced_date || undefined,
        steps: stages.map((s) => ({
          stage: s.stage,
          date: s.date,
          detail: s.detail,
          status: s.status,
        })),
        unverifiedNote,
        sourceQuote,
      };
    });

    const lead = items[0];
    const housing = lead.policyId === 'TRK-2025-001';
    return {
      ...base,
      status: lead.statusStage === '시행 확인' || lead.statusStage === '제도화' ? 'confirmed' : 'partial',
      headline: housing ? '공적주택 공급 목표와 발주 계획 발표' : `‘${cleanSnippet(lead.title, 28)}’, 현재 ‘${lead.statusStage}’ 확인`,
      summary: trimConciseSummary(
        housing ? '연평균 24만 호는 공급 목표이며 건설형 50만 호는 발주 계획입니다. 은평구 72세대는 방문한 단지의 사례로 전국 착공·입주 실적과 목표 달성률은 별도 집계가 필요합니다.'
          : `이 과제의 기록상 단계는 ‘${lead.statusStage}’입니다. 지시와 후속 조치의 직접 연결 여부는 과제별 근거를 확인하세요.`
      ),
      items,
      caveat: '정책 이행 추적 데이터에 수록된 공식 문서만 연결하며 미확인 단계를 미이행으로 단정하지 않습니다.',
    };
  }

  const directives = matched.filter((m) => m.isDirective && m.eligibleForFeature);
  const rep = pickDistinct(directives.length ? directives : matched, 1)[0];
  if (directives.length > 0 && rep) {
    return {
      ...base,
      status: 'unverified',
      headline: `지시 발언 ${directives.length}건 확인, 부처 이행 추적은 미연결`,
      summary: trimConciseSummary(
        `대통령의 지시·당부 발언은 ${directives.length}건 확인되지만, 현재 구축된 정책 이행 추적 DB에 직접 연결된 부처 후속 문서는 아직 없습니다.`
      ),
      items: [
        {
          title: `${topic.title} 관련 공개 지시`,
          statusStage: '후속 자료 미확인',
          ministries: [...new Set(directives.flatMap((d) => d.e.p.orgs))].slice(0, 4),
          firstRemarkDate: directives[0].e.date,
          directiveDate: directives[directives.length - 1].e.date,
          steps: [
            { stage: '대통령 공개 발언·지시', date: directives[0].e.date, detail: cleanSnippet(directives[0].text, 90), status: 'completed' },
            { stage: '관계 부처 후속 조치', date: '', detail: '연결된 후속 법령·예산·발표 자료 미확인', status: 'pending' },
          ],
          unverifiedNote: '후속 자료 미확인은 추적 DB 범위 밖이거나 아직 공식 문서가 연결되지 않은 상태를 뜻하며 미이행을 의미하지 않습니다.',
          sourceQuote: toQuote(rep, '확인된 지시 발언'),
        },
      ],
      caveat: '후속 자료가 확인되지 않은 경우 미이행으로 단정하지 않습니다.',
    };
  }

  return {
    ...base,
    status: 'unverified',
    headline: `방향 제시는 확인되나 정부 후속 조치 연결 미확인`,
    summary: trimConciseSummary(
      `${topic.title} 발언은 정책 방향 제시 성격이며, 현재 데이터에서 직접 연결되는 부처 후속 발표나 제도화 기록은 확인되지 않습니다.`
    ),
    items: rep
      ? [
          {
            title: `${topic.title} 방향 제시 발언`,
            statusStage: '방향 제시',
            ministries: [],
            firstRemarkDate: matched[0]?.e.date || '',
            steps: [
              { stage: '방향 제시', date: matched[0]?.e.date || '', detail: cleanSnippet(matched[0]?.text || '', 90), status: 'completed' },
              { stage: '후속 자료 확인', date: '', detail: '연결된 부처 후속 조치·법령 자료 미확인', status: 'pending' },
            ],
            unverifiedNote: '발언과 정부 조치 사이의 직접 연결 자료가 현재 데이터베이스에 없습니다.',
            sourceQuote: toQuote(rep, '확인된 발언'),
          },
        ]
      : [],
    caveat: '후속 자료가 확인되지 않은 경우 미이행으로 단정하지 않습니다.',
  };
}

function buildTopicFollowUps(topic: TopicDefinition, shift: PolicyShiftAnalysis, actions: WordsAndActionsAnalysis): string[] {
  const list: string[] = [];
  if (topic.subtopics[0]) list.push(`${topic.subtopics[0].label.split('·')[0]}으로 좁히면?`);
  list.push('이전 발언과 정확히 뭐가 달라졌어?');
  if (actions.items[0]?.policyId) list.push('실제로 시행된 것은?');
  else list.push('최근 3개월만 보면?');
  if (shift.status === 'confirmed') list.push('반대되는 발언도 있었어?');
  return [...new Set(list)].slice(0, 3);
}
