/**
 * 이재명GPT 3.0 주제별 데이터저널리즘 분석 엔진
 *
 * 기존 검증 엔진(speakerValidator, eventBuilder, conceptLexicon, tracker.json)을 그대로 재사용해
 * 특정 주제에 대한 정확한 통계, 월별 빈도, 대표 발언 타임라인, 5대 심층 분석(말의 변화·일관성·온도차·사라진 말·말과 행동)을 구성한다.
 *
 * 원칙:
 * - 모든 숫자·날짜·비중은 프로그램이 검증된 중복 제거 발언에서 직접 계산한다.
 * - 모든 직접/간접 인용문은 원문 그대로이며, AI나 템플릿이 발언을 생성하지 않는다.
 * - 정치적 평가 점수나 예단을 만들지 않으며, 근거가 부족한 항목은 솔직하게 부족함을 명시한다.
 */
import type { TrackedPolicy } from '../types';
import type { SegmentRecord } from './eventBuilder';
import type { TermSpec } from './conceptLexicon';
import { formatDateKo, hasTerm } from './normalize';
import { ATTRIBUTION_LABEL, KIND_LABEL } from './speakerValidator';
import type { ValidatedEvidence } from './types';
import type { SubtopicFacet, TopicDefinition } from './topicCatalog';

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
  changeType: '입장 전환' | '정책 보완' | '강조점 이동' | '환경 변화 대응' | '변화 미확인' | '자료 부족';
  headline: string;
  summary: string;
  dimensions: { label: string; before: string; after: string }[];
  earlyQuotes: TopicEvidenceQuote[];
  recentQuotes: TopicEvidenceQuote[];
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
  principles: {
    principle: string;
    spanLabel: string;
    periodCount: number;
    description: string;
    quotes: TopicEvidenceQuote[];
  }[];
  caveat?: string;
}

export interface MessageContextAnalysis {
  axis: 'message_context';
  code: '03';
  title: '말의 온도차';
  subtitle: 'MESSAGE CONTEXT';
  status: 'confirmed' | 'insufficient';
  headline: string;
  summary: string;
  contexts: {
    contextName: string;
    count: number;
    focusLabel: string;
    description: string;
    quote: TopicEvidenceQuote;
  }[];
  caveat?: string;
}

export interface FadeOutAnalysis {
  axis: 'fade_out';
  code: '04';
  title: '사라진 말';
  subtitle: 'FADE OUT';
  status: 'confirmed' | 'no_fadeout' | 'insufficient';
  headline: string;
  summary: string;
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
  /** 메인 카드·요약용 1줄 핵심 발견 */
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

const DIRECTIVE_RE = /지시|주문|당부|요구|요청|검토하|마련하|챙겨|점검하|속도를 내|추진하|확대하|강화하|엄단|차단|대비해야|준비해야/;
const VACUOUS_RE = /(?:이같이|이렇게|이처럼)\s*(?:말|밝|언급|적|강조|설명|전)/;
const OFF_TOPIC_ASIDE_RE = /(?:질문|답변|답하다|답하던|설명하다).{0,100}(?:바라보|웃음|농담|신발|등산화|밑창|박수)/;
const CULTURAL_NOISE_RE = /토니상|어쩌면 해피엔딩|등산화|신발\(밑창\)/;

function termHit(text: string, term: string): boolean {
  if (hasTerm(text, term)) return true;
  if (term.length >= 4 && /^[가-힣\s]+$/.test(term)) {
    const compact = term.replace(/\s/g, '');
    if (text.replace(/\s/g, '').includes(compact)) return true;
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

function isPolicySubstantive(text: string, quotable: boolean): boolean {
  if (text.length < 18) return false;
  if (CULTURAL_NOISE_RE.test(text)) return false;
  if (!quotable && VACUOUS_RE.test(text) && !/[“"]/.test(text)) return false;
  if (!quotable && OFF_TOPIC_ASIDE_RE.test(text) && !/(공급|규제|세제|지원|대책|시행|발표|지시|매입|정책|법률|금리|예산|관세|협상)/.test(text)) {
    return false;
  }
  return true;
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
  quotable: boolean;
  subtopics: string[];
  primarySubtopic: string;
  contextCategory: ContextBucket;
  isDirective: boolean;
  substantiveScore: number;
  alsoInCount: number;
  sourceDocIds: string[];
}

function toQuote(m: MatchedRemark, label?: string): TopicEvidenceQuote {
  return {
    id: m.segId,
    docId: m.e.docId,
    date: m.e.date,
    text: m.text,
    quotable: m.quotable,
    attributionLabel: ATTRIBUTION_LABEL[m.e.attribution],
    venue: m.e.venue,
    sourceOrg: m.e.p.src,
    title: m.e.p.title,
    url: m.e.p.url,
    label,
  };
}

function matchSubtopics(text: string, facets: SubtopicFacet[]): string[] {
  const matched: string[] = [];
  for (const f of facets) {
    if (f.terms.some((spec) => specHit(text, spec))) matched.push(f.label);
  }
  return matched;
}

function computeSubstantiveScore(text: string, quotable: boolean, isDirective: boolean, trust: number, subtopicHits: number): number {
  let score = trust * 20;
  if (quotable) score += 12;
  if (isDirective) score += 6;
  score += Math.min(subtopicHits, 3) * 5;
  if (text.length >= 45 && text.length <= 260) score += 8;
  else if (text.length > 260 && text.length <= 420) score += 4;
  if (/\d/.test(text)) score += 3;
  if (/(목표|원칙|수단|대책|계획|공급|규제|투자|개혁|지원|전환|확대|강화|예방|정상화|안정)/.test(text)) score += 6;
  return score;
}

/**
 * 전체 기간에 걸쳐 균형 잡힌 대표 발언 6~12개를 선정한다.
 */
function pickFeaturedRemarks(chrono: MatchedRemark[], minCount = 6, maxCount = 12): Set<string> {
  const selected = new Set<string>();
  if (chrono.length === 0) return selected;
  if (chrono.length <= maxCount) {
    for (const r of chrono) selected.add(r.segId);
    return selected;
  }

  const target = Math.min(maxCount, Math.max(minCount, Math.min(10, Math.ceil(chrono.length / 4))));
  const firstMs = Date.parse(chrono[0].e.date);
  const lastMs = Date.parse(chrono[chrono.length - 1].e.date);
  const span = Math.max(1, lastMs - firstMs);
  const buckets = Math.min(target, 8);
  const usedDocs = new Set<string>();

  // 1) 시간 구간별로 가장 충실한 대표 발언을 1건씩 뽑아 전체 기간 균형을 맞춘다
  for (let b = 0; b < buckets; b++) {
    const startMs = firstMs + (span * b) / buckets;
    const endMs = b === buckets - 1 ? lastMs + 1 : firstMs + (span * (b + 1)) / buckets;
    const cands = chrono
      .filter((r) => {
        const t = Date.parse(r.e.date);
        return t >= startMs && t < endMs && !selected.has(r.segId);
      })
      .sort((a, b2) => {
        const docPenA = usedDocs.has(a.e.docId) ? -15 : 0;
        const docPenB = usedDocs.has(b2.e.docId) ? -15 : 0;
        return b2.substantiveScore + docPenB - (a.substantiveScore + docPenA);
      });
    if (cands[0]) {
      selected.add(cands[0].segId);
      usedDocs.add(cands[0].e.docId);
    }
  }

  // 2) 남은 자리는 전체에서 점수가 높고 문서가 겹치지 않는 발언으로 채운다
  const rest = [...chrono]
    .filter((r) => !selected.has(r.segId))
    .sort((a, b) => b.substantiveScore - a.substantiveScore);
  for (const r of rest) {
    if (selected.size >= target) break;
    if (usedDocs.has(r.e.docId) && rest.length > target * 2) continue;
    selected.add(r.segId);
    usedDocs.add(r.e.docId);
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

/**
 * 주제 분석 리포트 생성 (데이터 엔진 기반, 완전 결정론적·근거 검증 완료)
 */
export function buildTopicAnalysisReport(
  topic: TopicDefinition,
  evidence: ValidatedEvidence[],
  segments: SegmentRecord[],
  trackers: TrackedPolicy[],
  updatedAt: string
): TopicAnalysisReport {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const corpusMinDate = evidence.reduce((m, e) => (e.date < m ? e.date : m), '2025-06-04');
  const corpusMaxDate = evidence.reduce((m, e) => (e.date > m ? e.date : m), updatedAt || '2026-11-30');

  // 전체 발언 월별 집계 (비중 보정용)
  const totalByMonth = new Map<string, number>();
  for (const seg of segments) {
    const ym = seg.date.slice(0, 7);
    totalByMonth.set(ym, (totalByMonth.get(ym) || 0) + 1);
  }

  const matched: MatchedRemark[] = [];
  for (const seg of segments) {
    const members = seg.members
      .map((id) => byId.get(id))
      .filter((e): e is ValidatedEvidence => !!e)
      .sort((a, b) => b.trust - a.trust);
    if (!members.length) continue;

    let best: { e: ValidatedEvidence; text: string; quotable: boolean; hitCount: number; subtopics: string[] } | undefined;

    for (const e of members) {
      const pools: [string[], boolean][] = [
        [e.quoteSentences, true],
        [e.reportSentences, false],
      ];
      for (const [pool, quotable] of pools) {
        for (const rawSentence of pool) {
          if (!isPolicySubstantive(rawSentence, quotable)) continue;
          const aside = !quotable ? rawSentence.match(/질문에\s*답하다(?:가)?\s+(.+)/) : null;
          const targetText = stripExcluded(aside ? aside[1] : rawSentence, topic.exclude);
          const hitCount = topic.terms.filter((spec) => specHit(targetText, spec)).length;
          if (hitCount === 0) continue;
          const subs = matchSubtopics(targetText, topic.subtopics);
          const better =
            !best ||
            (quotable && !best.quotable && e.trust >= best.e.trust - 0.1) ||
            (quotable === best.quotable && (e.trust > best.e.trust || (e.trust === best.e.trust && hitCount > best.hitCount)));
          if (better) {
            best = { e, text: rawSentence.trim(), quotable, hitCount, subtopics: subs };
          }
        }
      }
    }

    if (!best) continue;
    const isDir = best.e.p.dir || DIRECTIVE_RE.test(best.text);
    const contextCategory = classifyContextBucket(best.e);
    const sourceDocIds = [...new Set(members.map((m) => m.docId))];
    matched.push({
      segId: seg.id,
      e: best.e,
      text: best.text,
      quotable: best.quotable,
      subtopics: best.subtopics,
      primarySubtopic: best.subtopics[0] || topic.shortLabel,
      contextCategory,
      isDirective: isDir,
      substantiveScore: computeSubstantiveScore(best.text, best.quotable, isDir, best.e.trust, best.subtopics.length),
      alsoInCount: Math.max(0, sourceDocIds.length - 1),
      sourceDocIds,
    });
  }

  // 시간순(오래된 것 -> 최신) 정렬
  matched.sort((a, b) => a.e.date.localeCompare(b.e.date) || b.substantiveScore - a.substantiveScore);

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
    periodLabel: firstDate && latestDate ? `${firstDate.replace(/-/g, '.')} ~ ${latestDate.replace(/-/g, '.')}` : `${corpusMinDate.replace(/-/g, '.')} ~ ${corpusMaxDate.replace(/-/g, '.')}`,
    updatedAt: updatedAt || corpusMaxDate,
    directCount,
    indirectCount: matched.length - directCount,
  };

  // 월별 빈도 (총합 === remarkCount 엄격 보장)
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

  // 대표 발언 선정
  const featuredIds = pickFeaturedRemarks(matched, 6, 12);
  const timeline: TopicTimelineItem[] = matched.map((m) => ({
    id: m.segId,
    docId: m.e.docId,
    date: m.e.date,
    text: m.text,
    quotable: m.quotable,
    attributionLabel: ATTRIBUTION_LABEL[m.e.attribution],
    subtopic: m.primarySubtopic,
    venue: m.e.venue,
    contextCategory: m.contextCategory,
    kindLabel: KIND_LABEL[m.e.kind],
    sourceOrg: m.e.p.src,
    title: m.e.p.title,
    url: m.e.p.url,
    isDirective: m.isDirective,
    isFeatured: featuredIds.has(m.segId),
    alsoInCount: m.alsoInCount,
  }));

  // 중복 인용 최소화를 위해 각 분석에서 사용한 segment ID 기록
  const usedInAnalyses = new Set<string>();
  const pickDistinct = (pool: MatchedRemark[], n: number, preferUnused = true): MatchedRemark[] => {
    const sorted = [...pool].sort((a, b) => {
      const uA = preferUnused && usedInAnalyses.has(a.segId) ? -12 : 0;
      const uB = preferUnused && usedInAnalyses.has(b.segId) ? -12 : 0;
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

  // ── 01. 말의 변화 (POLICY SHIFT)
  const policyShift = buildPolicyShift(topic, matched, corpusMaxDate, pickDistinct);

  // ── 02. 말의 일관성 (CONSISTENCY)
  const consistency = buildConsistency(topic, matched, pickDistinct);

  // ── 03. 말의 온도차 (MESSAGE CONTEXT)
  const messageContext = buildMessageContext(topic, matched, pickDistinct);

  // ── 04. 사라진 말 (FADE OUT)
  const fadeOut = buildFadeOut(topic, matched, segments, corpusMinDate, corpusMaxDate, trackers, pickDistinct);

  // ── 05. 말과 행동 (WORDS & ACTIONS)
  const wordsAndActions = buildWordsAndActions(topic, matched, trackers, pickDistinct);

  // 메인 카드용 1줄 핵심 발견
  const cardHeadline =
    policyShift.status === 'confirmed'
      ? policyShift.headline
      : consistency.status === 'confirmed'
      ? consistency.headline
      : matched.length > 0
      ? `${topic.title} 관련 검증 발언 ${matched.length}건 확인`
      : `${topic.title} 관련 공개 발언 자료 부족`;

  // 주제 연계 후속 질문
  const suggestedFollowUps = buildTopicFollowUps(topic, policyShift, wordsAndActions);

  // 변경 감지 해시 (발언 ID·날짜 + 연결된 이행 과제 상태 기준)
  const linkedTrackers = trackers.filter((t) => topic.trackerIds.includes(t.policy_id));
  const hashSeed = JSON.stringify({
    slug: topic.slug,
    ids: matched.map((m) => `${m.segId}:${m.e.date}`),
    trackers: linkedTrackers.map((t) => `${t.policy_id}:${t.current_stage}:${t.stages.length}`),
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
      headline: `${topic.shortLabel} 관련 시기 비교 가능 발언이 부족합니다`,
      summary: `현재 확보된 ${topic.title} 관련 검증 발언은 ${matched.length}건으로, 과거와 최근의 정책 입장 변화를 비교하기에는 자료가 충분하지 않습니다.`,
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
      headline: `발언이 ${formatDateKo(firstDate)}~${formatDateKo(lastDate)} 단기간에 집중돼 있습니다`,
      summary: `${topic.title} 관련 발언 ${matched.length}건이 약 ${spanDays}일 이내에 모여 있어, 시기별 정책 변화나 강조점 이동을 구분하기에는 비교 기간이 짧습니다.`,
      dimensions: [],
      earlyQuotes: pickDistinct(matched.slice(0, 2), 1).map((m) => toQuote(m, '초기 발언')),
      recentQuotes: pickDistinct(matched.slice(-2), 1).map((m) => toQuote(m, '최근 발언')),
      caveat: '충분한 시차를 둔 후속 발언이 누적되면 시기별 변화 분석이 가능합니다.',
    };
  }

  // 최근 90일 vs 그 이전 (단, 어느 한쪽이 비면 전체 발언을 시점 기준 앞 절반/뒤 절반으로 분할)
  const cutoff90 = shiftDate(corpusMaxDate, -89);
  let early = matched.filter((m) => m.e.date < cutoff90);
  let recent = matched.filter((m) => m.e.date >= cutoff90);
  if (early.length === 0 || recent.length === 0) {
    const mid = Math.floor(matched.length / 2);
    early = matched.slice(0, mid);
    recent = matched.slice(mid);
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
  const newInRecent = recentSubs.filter(([label, cnt]) => cnt >= 1 && !earlySubs.some(([el]) => el === label)).map(([label]) => label);
  const earlyTopQuote = pickDistinct(
    topEarly ? early.filter((m) => m.subtopics.includes(topEarly)) : early,
    2
  );
  const recentTopQuote = pickDistinct(
    newInRecent[0]
      ? recent.filter((m) => m.subtopics.includes(newInRecent[0]))
      : topRecent
      ? recent.filter((m) => m.subtopics.includes(topRecent))
      : recent,
    2
  );

  const earlyRange = `${early[0].e.date.slice(0, 7).replace('-', '.')}~${early[early.length - 1].e.date.slice(0, 7).replace('-', '.')}`;
  const recentRange = `${recent[0].e.date.slice(0, 7).replace('-', '.')}~${recent[recent.length - 1].e.date.slice(0, 7).replace('-', '.')}`;

  if (newInRecent.length > 0 && topEarly && topEarly !== newInRecent[0]) {
    const emergent = newInRecent[0];
    return {
      ...base,
      status: 'confirmed',
      changeType: '환경 변화 대응',
      headline: `${topEarly} 중심에서 ‘${emergent}’ 대응까지 의제 확장`,
      summary: `초기(${earlyRange}, ${early.length}건)에는 ‘${topEarly}’ 관련 발언 비중이 높았으나, 최근(${recentRange}, ${recent.length}건)에는 초기 발언에서 확인되지 않던 ‘${emergent}’ 논의가 새롭게 등장했습니다. 기존 기조를 전면 번복했다기보다 시장·정책 환경 변화에 맞춰 대응 수단을 보완·확장한 양상으로 확인됩니다.`,
      dimensions: [
        { label: '주요 강조 의제', before: `${topEarly} 중심 (${earlySubs[0][1]}건)`, after: `${topRecent || emergent} 및 ${emergent} 부상` },
        { label: '신규 등장 쟁점', before: `${emergent} 관련 직접 언급 미확인`, after: `${recentRange} 기간 내 신규 확인` },
        { label: '정책 지시 비중', before: `${Math.round((early.filter((m) => m.isDirective).length / early.length) * 100)}%`, after: `${Math.round((recent.filter((m) => m.isDirective).length / recent.length) * 100)}%` },
      ],
      earlyQuotes: earlyTopQuote.map((m) => toQuote(m, `초기 발언 · ${m.primarySubtopic}`)),
      recentQuotes: recentTopQuote.map((m) => toQuote(m, `최근 발언 · ${m.primarySubtopic}`)),
      caveat: '새 세부 의제의 등장은 기존 입장의 철회가 아니라 정책 환경 변화에 따른 대응 확대일 수 있으므로 원문 맥락을 함께 확인해야 합니다.',
    };
  }

  if (topEarly && topRecent && topEarly !== topRecent) {
    return {
      ...base,
      status: 'confirmed',
      changeType: '강조점 이동',
      headline: `초기 ‘${topEarly}’에서 최근 ‘${topRecent}’로 무게중심 이동`,
      summary: `${earlyRange} 기간(${early.length}건)에는 ‘${topEarly}’(${earlySubs[0][1]}건)가 가장 많이 언급됐으나, ${recentRange} 기간(${recent.length}건)에는 ‘${topRecent}’(${recentSubs[0][1]}건)가 핵심 의제로 올라섰습니다. 기본 방향 자체의 번복보다는 국정 단계에 따라 강조하는 정책 수단과 우선순위가 이동한 것으로 나타납니다.`,
      dimensions: [
        { label: '최다 언급 세부 의제', before: `${topEarly} (${earlySubs[0][1]}건)`, after: `${topRecent} (${recentSubs[0][1]}건)` },
        { label: '지시형 발언 비율', before: `${early.filter((m) => m.isDirective).length}/${early.length}건`, after: `${recent.filter((m) => m.isDirective).length}/${recent.length}건` },
      ],
      earlyQuotes: earlyTopQuote.map((m) => toQuote(m, `초기 발언 · ${m.primarySubtopic}`)),
      recentQuotes: recentTopQuote.map((m) => toQuote(m, `최근 발언 · ${m.primarySubtopic}`)),
      caveat: '강조점 이동은 현안 발생 시점과 맞물려 나타날 수 있으며, 이전 의제의 포기를 의미하지 않습니다.',
    };
  }

  // 뚜렷한 세부 축 전환이 없는 경우: 변화 미확인 또는 정책 보완으로 정직하게 기술
  const focusLabel = topRecent || topEarly || topic.shortLabel;
  return {
    ...base,
    status: 'no_shift',
    changeType: '변화 미확인',
    headline: `초기부터 최근까지 ‘${focusLabel}’ 기조에 뚜렷한 입장 번복은 확인되지 않음`,
    summary: `${earlyRange}(${early.length}건)과 ${recentRange}(${recent.length}건)의 실제 발언을 대조한 결과, 두 시기 모두 ‘${focusLabel}’ 중심의 문제의식이 이어지고 있으며 기존 입장과 정면으로 양립하기 어려운 입장 번복은 확인되지 않습니다.`,
    dimensions: [
      { label: '핵심 의제 비교', before: `${focusLabel} 중심 (${early.length}건)`, after: `${focusLabel} 유지 (${recent.length}건)` },
      { label: '비교 기간', before: earlyRange, after: recentRange },
    ],
    earlyQuotes: earlyTopQuote.map((m) => toQuote(m, '초기 발언')),
    recentQuotes: recentTopQuote.map((m) => toQuote(m, '최근 발언')),
    caveat: '확인된 공개 발언 범위 내 분석이며, 비공개 회의나 미수집 자료의 논의까지 포괄하지는 않습니다.',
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
      headline: `여러 시기에 걸친 ${topic.shortLabel} 일관성 비교 자료가 부족합니다`,
      summary: `현재 확인된 발언이 ${matched.length}건뿐이어서 서로 다른 시기에 유지되는 정책 원칙을 검증하기 어렵습니다.`,
      principles: [],
      caveat: '최소 2개 이상의 서로 다른 시기 발언이 확보돼야 일관성 검증이 가능합니다.',
    };
  }

  // 세부 주제별로 서로 다른 분기/시기에 걸쳐 반복 유지되는 원칙 탐색
  const principles: ConsistencyAnalysis['principles'] = [];
  const candidateLabels = topic.subtopics.length
    ? topic.subtopics.map((s) => s.label)
    : [topic.title];

  for (const label of candidateLabels) {
    const subRows = topic.subtopics.length
      ? matched.filter((m) => m.subtopics.includes(label))
      : matched;
    if (subRows.length < 2) continue;
    const quarters = [...new Set(subRows.map((m) => quarterOf(m.e.date)))];
    const span = daysBetween(subRows[0].e.date, subRows[subRows.length - 1].e.date);
    if (quarters.length < 2 && span < 45) continue;

    // 서로 다른 시점(초기 + 최근)에서 대표 발언 2~3건 추출
    const earliest = pickDistinct(subRows.slice(0, Math.ceil(subRows.length / 2)), 1);
    const latest = pickDistinct(subRows.slice(Math.floor(subRows.length / 2)), 1);
    const quotes = [...earliest, ...latest]
      .filter((item, idx, arr) => arr.findIndex((x) => x.segId === item.segId) === idx)
      .sort((a, b) => a.e.date.localeCompare(b.e.date))
      .map((m, idx) => toQuote(m, idx === 0 ? '초기 확인' : '후속 확인'));

    if (quotes.length < 2) continue;
    principles.push({
      principle: label,
      spanLabel: `${subRows[0].e.date.slice(0, 7).replace('-', '.')} ~ ${subRows[subRows.length - 1].e.date.slice(0, 7).replace('-', '.')} (${subRows.length}건 · ${quarters.length}개 분기)`,
      periodCount: quarters.length,
      description: `${formatDateKo(subRows[0].e.date)}부터 ${formatDateKo(subRows[subRows.length - 1].e.date)}까지 ${quarters.length}개 분기에 걸쳐 ‘${label}’ 관련 입장이 ${subRows.length}차례 일관되게 확인됩니다.`,
      quotes,
    });
  }

  principles.sort((a, b) => b.periodCount - a.periodCount || b.quotes.length - a.quotes.length);
  const topPrinciples = principles.slice(0, 3);

  if (topPrinciples.length === 0) {
    return {
      ...base,
      status: 'insufficient',
      headline: `서로 다른 시기에 반복 유지된 ${topic.shortLabel} 공통 원칙을 특정하기 어렵습니다`,
      summary: `발언 시기가 한 분기에 몰려 있거나 세부 쟁점이 분산돼 있어, 장기간 일관되게 유지된 핵심 원칙으로 단정하기 어렵습니다.`,
      principles: [],
      caveat: '단순 키워드 반복과 실질적 정책 원칙 유지는 구분해 판정합니다.',
    };
  }

  const leadNames = topPrinciples.slice(0, 2).map((p) => p.principle).join('·');
  return {
    ...base,
    status: 'confirmed',
    headline: `${topPrinciples[0].periodCount}개 분기 이상 유지된 핵심 축: ‘${leadNames}’`,
    summary: `시기와 회의 성격이 달라져도 ‘${leadNames}’에 대한 문제의식과 정책 방향은 ${formatDateKo(matched[0].e.date)} 이후 최근까지 여러 차례 반복 확인됩니다. 임의의 일관성 점수를 매기지 않고 서로 다른 시기의 원문을 나란히 제시합니다.`,
    principles: topPrinciples,
    caveat: '동일 기조의 반복 발언이 실제 정책 이행이나 성과로 이어졌는지는 ‘05. 말과 행동’에서 별도로 확인해야 합니다.',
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

  // 공식 맥락(브리핑·보도 외 구체적 자리 우선) 정렬
  const rankedContexts = [...byContext.entries()]
    .filter(([, arr]) => arr.length >= 1)
    .sort((a, b) => {
      const aGen = a[0] === '브리핑·보도' ? 1 : 0;
      const bGen = b[0] === '브리핑·보도' ? 1 : 0;
      return aGen - bGen || b[1].length - a[1].length;
    });

  if (rankedContexts.length < 2) {
    return {
      ...base,
      status: 'insufficient',
      headline: `서로 다른 발언 자리(맥락)를 비교할 ${topic.shortLabel} 자료가 부족합니다`,
      summary: `확인된 발언이 대부분 단일 유형(${rankedContexts[0]?.[0] || '미분류'})에 집중돼 있어 청중이나 자리에 따른 강조점 차이를 비교하기 어렵습니다.`,
      contexts: [],
      caveat: '최소 두 종류 이상의 회의·연설·SNS 맥락이 확보돼야 온도차 분석이 가능합니다.',
    };
  }

  const chosen = rankedContexts.slice(0, 4).map(([ctxName, arr]) => {
    const subCounts = new Map<string, number>();
    for (const m of arr) subCounts.set(m.primarySubtopic, (subCounts.get(m.primarySubtopic) || 0) + 1);
    const topSub = [...subCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || topic.shortLabel;
    const dirRate = Math.round((arr.filter((m) => m.isDirective).length / arr.length) * 100);
    const rep = pickDistinct(arr, 1)[0] || arr[0];
    const toneDesc =
      ctxName === '국무회의' || ctxName === '수석보좌관회의'
        ? `행정 부처 실행과 점검을 주문하는 지시성 발언 비중(${dirRate}%)이 높으며 ‘${topSub}’이 중심입니다.`
        : ctxName === '공식 SNS'
        ? `국민·언론을 향해 직접 문제의식을 제기하거나 정책 취지를 설명하는 문체로 ‘${topSub}’을 강조했습니다.`
        : ctxName === '공식 연설'
        ? `중장기 국정 비전과 원칙을 제시하는 어조로 ‘${topSub}’ 방향을 밝혔습니다.`
        : ctxName === '기자회견'
        ? `언론 질의에 답하며 현안의 실행 조건이나 한계를 구체적으로 설명하는 맥락에서 ‘${topSub}’을 언급했습니다.`
        : ctxName === '현장 방문'
        ? `현장 관계자·시민과 소통하며 체감 과제와 ‘${topSub}’ 보완 필요성을 언급했습니다.`
        : ctxName === '국제회의'
        ? `해외 정상·국제사회 앞에서 협력과 국익 관점의 ‘${topSub}’ 메시지를 전했습니다.`
        : `해당 맥락에서 ‘${topSub}’ 관련 발언 ${arr.length}건이 확인됩니다.`;

    return {
      contextName: ctxName,
      count: arr.length,
      focusLabel: topSub,
      description: toneDesc,
      quote: toQuote(rep, ctxName),
    };
  });

  const c1 = chosen[0];
  const c2 = chosen[1];
  const diffFocus = c1.focusLabel !== c2.focusLabel;
  const headline = diffFocus
    ? `${c1.contextName}에서는 ‘${c1.focusLabel}’, ${c2.contextName}에서는 ‘${c2.focusLabel}’ 강조`
    : `${c1.contextName}와 ${c2.contextName}에서 같은 의제를 다른 화법으로 전달`;

  return {
    ...base,
    status: 'confirmed',
    headline,
    summary: `${topic.title} 발언은 ${chosen.map((c) => `${c.contextName}(${c.count}건)`).join(', ')} 등 서로 다른 자리에서 확인됩니다. ${
      diffFocus
        ? `${c1.contextName}에서는 ‘${c1.focusLabel}’에 무게를 둔 반면, ${c2.contextName}에서는 ‘${c2.focusLabel}’ 설명 비중이 높게 나타납니다.`
        : `청중과 회의 성격에 따라 표현 수위와 구체성에 차이가 나타나지만, 단순 어조 차이를 정책 모순으로 단정할 수는 없습니다.`
    }`,
    contexts: chosen,
    caveat: '청중·자리에 따른 설명 방식과 강조점 차이는 실제 정책 입장 전환과 구분해 해석해야 합니다.',
  };
}

function buildFadeOut(
  topic: TopicDefinition,
  matched: MatchedRemark[],
  allSegments: SegmentRecord[],
  corpusMinDate: string,
  corpusMaxDate: string,
  trackers: TrackedPolicy[],
  pickDistinct: (pool: MatchedRemark[], n: number) => MatchedRemark[]
): FadeOutAnalysis {
  const base = { axis: 'fade_out' as const, code: '04' as const, title: '사라진 말' as const, subtitle: 'FADE OUT' as const };
  const defaultCaveat = '서로 길이가 다른 기간은 30일당 발언 밀도와 전체 발언 대비 비중으로 보정했습니다. 최근 언급 감소는 정책 포기나 약속 폐기를 뜻하지 않으며, 이미 시행 단계로 넘어가거나 다른 현안이 부상한 결과일 수 있습니다.';

  if (matched.length < 4 || topic.subtopics.length < 2) {
    return {
      ...base,
      status: 'insufficient',
      headline: `${topic.shortLabel} 세부 의제의 언급 감소 여부를 판정할 표본이 부족합니다`,
      summary: `세부 정책별 기간 보정 밀도를 비교하기에는 확인된 발언 수(${matched.length}건)나 세부 분류가 충분하지 않습니다.`,
      items: [],
      caveat: defaultCaveat,
    };
  }

  const recentStart = shiftDate(corpusMaxDate, -89);
  const earlyEnd = shiftDate(recentStart, -1);
  const earlyDays = daysBetween(corpusMinDate, earlyEnd);
  const recentDays = daysBetween(recentStart, corpusMaxDate);
  const totalEarlyAll = Math.max(1, allSegments.filter((s) => s.date <= earlyEnd).length);
  const totalRecentAll = Math.max(1, allSegments.filter((s) => s.date >= recentStart).length);

  const linkedTracker = trackers.find((t) => topic.trackerIds.includes(t.policy_id));
  const fadeItems: FadeOutAnalysis['items'] = [];

  for (const facet of topic.subtopics) {
    const subAll = matched.filter((m) => m.subtopics.includes(facet.label));
    if (subAll.length === 0) continue;
    const earlyRows = subAll.filter((m) => m.e.date <= earlyEnd);
    const recentRows = subAll.filter((m) => m.e.date >= recentStart);
    if (earlyRows.length < 2) continue;

    const earlyPer30d = Math.round((earlyRows.length / (earlyDays / 30)) * 100) / 100;
    const recentPer30d = Math.round((recentRows.length / (recentDays / 30)) * 100) / 100;
    const earlySharePct = Math.round((earlyRows.length / totalEarlyAll) * 10000) / 100;
    const recentSharePct = Math.round((recentRows.length / totalRecentAll) * 10000) / 100;

    // 30일당 밀도가 50% 이상 줄었거나 최근 90일 언급이 0건인 세부 의제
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
        ? `연계 과제 ‘${linkedTracker.title}’는 이행 추적 기준 ‘${linkedTracker.current_stage}’ 상태로 확인됩니다.`
        : '발언 빈도 감소와 별개로 부처 차원의 후속 추진 여부는 추가 확인이 필요합니다.',
      sampleQuote: sample ? toQuote(sample, `이전 주요 언급 (${sample.e.date})`) : undefined,
    });
  }

  fadeItems.sort((a, b) => a.recentPer30d - b.recentPer30d || b.earlyPer30d - a.earlyPer30d);

  if (fadeItems.length === 0) {
    return {
      ...base,
      status: 'no_fadeout',
      headline: `최근 90일간 뚜렷하게 사라진 ${topic.shortLabel} 세부 의제는 확인되지 않음`,
      summary: `기간 길이와 전체 발언량 변화를 보정한 결과(${earlyDays}일 vs 최근 ${recentDays}일), 과거에 비중 있게 다뤄진 세부 의제들이 최근 90일에도 비교적 꾸준히 이어지고 있습니다.`,
      items: [],
      caveat: defaultCaveat,
    };
  }

  const top = fadeItems[0];
  const headline =
    top.recentCount === 0
      ? `‘${top.subtopic}’ 언급, ${formatDateKo(top.lastDate)} 이후 최근 90일간 미확인`
      : `‘${top.subtopic}’ 발언 밀도, 이전 대비 30일당 ${top.earlyPer30d}건 → ${top.recentPer30d}건으로 감소`;

  return {
    ...base,
    status: 'confirmed',
    headline,
    summary: `기간 길이를 30일 단위로 보정해 비교하면, 과거(${corpusMinDate.slice(0, 7)}~${earlyEnd.slice(0, 7)})에 반복 언급됐던 ‘${fadeItems.map((i) => i.subtopic).join('·')}’의 최근 90일 발언 밀도가 눈에 띄게 줄었습니다. 다만 언급 감소가 곧 정책 폐기를 뜻하지는 않으며 실제 이행 단계와 구분해 보아야 합니다.`,
    items: fadeItems.slice(0, 3),
    caveat: defaultCaveat,
  };
}

function buildWordsAndActions(
  topic: TopicDefinition,
  matched: MatchedRemark[],
  trackers: TrackedPolicy[],
  pickDistinct: (pool: MatchedRemark[], n: number) => MatchedRemark[]
): WordsAndActionsAnalysis {
  const base = { axis: 'words_and_actions' as const, code: '05' as const, title: '말과 행동' as const, subtitle: 'WORDS & ACTIONS' as const };
  const linked = trackers.filter((t) => topic.trackerIds.includes(t.policy_id));

  if (linked.length > 0) {
    const items: WordsAndActionsAnalysis['items'] = linked.map((t) => {
      const stages = [...t.stages].sort((a, b) => a.date.localeCompare(b.date));
      const statusStage = mapTrackerStage(t.current_stage);
      const pendingStages = stages.filter((s) => s.status !== 'completed');
      const unverifiedNote =
        pendingStages.length > 0
          ? `후속 단계(${pendingStages.map((p) => p.stage).join('·')})는 현재 진행 중이거나 공식 완료 자료가 아직 확인되지 않았습니다.`
          : `확인된 부처 발표·시행 자료까지 연결됐으나, 장기 정책 효과와 세부 집행 실적은 지속적인 추적 대상입니다.`;
      const dirQuote = pickDistinct(matched.filter((m) => m.isDirective), 1)[0] || matched[0];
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
        sourceQuote: dirQuote ? toQuote(dirQuote, '관련 대통령 발언·지시') : undefined,
      };
    });

    const lead = items[0];
    return {
      ...base,
      status: lead.statusStage === '시행 확인' || lead.statusStage === '제도화' ? 'confirmed' : 'partial',
      headline: `‘${cleanSnippet(lead.title, 34)}’ — 현재 ‘${lead.statusStage}’ 단계`,
      summary: `${topic.title} 발언과 연계된 정책 이행 추적 과제 ${items.length}건이 확인됩니다. ${lead.ministries.join('·')} 소관으로 ${formatDateKo(lead.firstRemarkDate)} 최초 지시 이후 ${lead.steps.length}개 단계의 공식 후속 기록이 연결돼 있습니다.`,
      items,
      caveat: '기존 정책 이행 추적 데이터베이스에 수록된 공식 문서만 연결하며, 자료 미확인 영역을 임의로 미이행으로 단정하지 않습니다.',
    };
  }

  // 연결된 추적 과제가 없는 주제: 실제 발언 내 지시 존재 여부를 정직하게 표시
  const directives = matched.filter((m) => m.isDirective);
  const rep = pickDistinct(directives.length ? directives : matched, 1)[0];
  if (directives.length > 0 && rep) {
    return {
      ...base,
      status: 'unverified',
      headline: `정책 지시 발언 ${directives.length}건 확인, 부처 후속 추적 자료는 미연결`,
      summary: `${topic.title}과 관련해 대통령의 공개 지시·당부 성격 발언은 ${directives.length}건 확인되지만, 현재 구축된 20대 정책 이행 추적 데이터베이스에 직접 연결된 부처 후속 문서는 아직 등록되지 않았습니다.`,
      items: [
        {
          title: `${topic.title} 관련 공개 지시·방향 발언`,
          statusStage: '후속 자료 미확인',
          ministries: [...new Set(directives.flatMap((d) => d.e.p.orgs))].slice(0, 4),
          firstRemarkDate: directives[0].e.date,
          directiveDate: directives[directives.length - 1].e.date,
          steps: [
            {
              stage: '대통령 공개 발언·지시',
              date: directives[0].e.date,
              detail: cleanSnippet(directives[0].text, 90),
              status: 'completed',
            },
            {
              stage: '관계 부처 후속 조치 연결',
              date: '',
              detail: '현재 정책 이행 추적 DB에 직접 연결된 후속 법령·예산·발표 자료가 확인되지 않습니다.',
              status: 'pending',
            },
          ],
          unverifiedNote: '후속 자료 미확인은 ‘미이행’을 의미하지 않으며, 현재 수집된 정책 이행 추적 범위 밖이거나 부처 후속 문서가 아직 연결되지 않은 상태입니다.',
          sourceQuote: toQuote(rep, '확인된 지시·방향 발언'),
        },
      ],
      caveat: '자료가 없다는 이유로 미이행이라고 단정하지 않습니다.',
    };
  }

  return {
    ...base,
    status: 'unverified',
    headline: `방향 제시 발언은 확인되나 직접 연결된 정부 후속 조치는 미확인`,
    summary: `${topic.title} 관련 발언은 주로 정책 방향이나 문제의식을 제시하는 성격이며, 현재 데이터에서 직접 연결되는 부처 후속 발표나 제도화 기록은 확인되지 않습니다.`,
    items: rep
      ? [
          {
            title: `${topic.title} 방향 제시 발언`,
            statusStage: '방향 제시',
            ministries: [],
            firstRemarkDate: matched[0].e.date,
            steps: [
              {
                stage: '방향 제시',
                date: matched[0].e.date,
                detail: cleanSnippet(matched[0].text, 90),
                status: 'completed',
              },
              {
                stage: '후속 자료 확인',
                date: '',
                detail: '연결된 부처 후속 조치·법령 자료 미확인',
                status: 'pending',
              },
            ],
            unverifiedNote: '발언과 정부 조치 사이의 직접 연결 자료가 현재 데이터베이스에 없습니다.',
            sourceQuote: toQuote(rep, '확인된 발언'),
          },
        ]
      : [],
    caveat: '후속 자료가 확인되지 않은 경우 미이행으로 단정하지 않습니다.',
  };
}

function buildTopicFollowUps(
  topic: TopicDefinition,
  shift: PolicyShiftAnalysis,
  actions: WordsAndActionsAnalysis
): string[] {
  const list: string[] = [];
  if (topic.subtopics[0]) list.push(`${topic.subtopics[0].label.split('·')[0]}으로 좁히면?`);
  list.push('이전 발언과 정확히 뭐가 달라졌어?');
  if (actions.items[0]?.policyId) list.push('실제로 시행된 것은?');
  else list.push('가장 최근 발언은?');
  list.push('최근 3개월만 보면?');
  if (shift.status === 'confirmed') list.push('반대되는 발언도 있었어?');
  return [...new Set(list)].slice(0, 5);
}
