/**
 * 이재명GPT 응답 엔진 진입점
 *
 * 질문 → 의도 분석 → 개념 추출 → 검색·재평가 → 발언자 검증된 근거 → 중복 병합 → 답변 블록 → 후속 질문
 * 외부 생성형 AI를 쓰지 않으며, 모든 대통령 발언 문장은 원문에서 그대로 가져온다.
 */
import type { OfficialStatIndicator, SearchParagraph, TrackedPolicy } from '../types';
import { CONCEPTS } from './conceptLexicon';
import { selectEvidence, pickDisplaySentences } from './evidenceFilter';
import { candidateFollowUps } from './followUpEngine';
import { planQuery, QueryPlan } from './queryIntent';
import { composeAnswer, statsFor, trackersFor } from './responseComposer';
import { buildIndex, EngineIndex, scoreEvidence } from './resultReranker';
import { validateCorpus } from './speakerValidator';
import type { ComposedAnswer, ConversationContextState, ValidatedEvidence } from './types';
import { containment } from './normalize';
import { createAdvanced, expandNaturalQuery } from './advancedAnswer';
import { collectAnalysis, analysisScope } from './analysisEvidence';
import { createTools, toolAnswer } from './tools';
import { validatePlan, type AnalysisPlan } from './analysisPlan';
import { buildSegments, type SegmentRecord } from './eventBuilder';
import { isShortKeyword, resolveTopicDefinition } from './topicCatalog';
import { buildTopicAnalysisReport, isPolicySubstantive, isThirdPartyClaimOnly, type TopicAnalysisReport } from './topicAnalysis';

export interface EngineData {
  officialOnly?: boolean;
  paragraphs: SearchParagraph[];
  trackers: TrackedPolicy[];
  stats: OfficialStatIndicator[];
}

export interface Engine {
  index: EngineIndex;
  validationStats: Record<string, number>;
  answer: (query: string, prev?: ConversationContextState | null) => ComposedAnswer;
  hasEvidence: (query: string) => boolean;
  analyze: (question:string,query:string,prev:ConversationContextState|null)=>ComposedAnswer;
  /** AI ON: 검증된 분석 계획을 도구로 실행 (계획이 유효하지 않으면 null) */
  execute: (question: string, plan: unknown, prev: ConversationContextState | null) => ComposedAnswer | null;
  /** 3.0 주제별 데이터저널리즘 분석 리포트 생성 (자유 입력 주제 및 동적 분석) */
  topicReport: (slugOrQuery: string) => TopicAnalysisReport;
}

export function createEngine(data: EngineData): Engine {
  const { evidence: validated, stats } = validateCorpus(data.paragraphs);
  const evidence = data.officialOnly ? validated.filter(e => e.kind !== 'news') : validated;
  const index = buildIndex(evidence);
  const overviewCache = new Map<string, { label: string; count: number; latest: string; conceptId: string }[]>();

  const overviewRows = (group: NonNullable<QueryPlan['overviewGroup']>) => {
    const cached = overviewCache.get(group);
    if (cached) return cached;
    const rows: { label: string; count: number; latest: string; conceptId: string }[] = [];
    for (const c of CONCEPTS.filter((x) => x.group === group)) {
      // 해당 개념만으로 검색해 같은 발언(교차 출처)을 묶은 뒤 센다
      const plan: QueryPlan = basePlan(c.label, index.maxDate);
      plan.concepts = [c];
      const scored = scoreEvidence(index, plan);
      const clusters = countDistinctRemarks(scored.map((s) => s.ev));
      if (clusters.count > 0) rows.push({ label: c.label, count: clusters.count, latest: clusters.latest, conceptId: c.id });
    }
    rows.sort((a, b) => b.count - a.count);
    overviewCache.set(group, rows);
    return rows;
  };

  const run = (query: string, prev?: ConversationContextState | null, withFollowUps = true, allowMulti = true): ComposedAnswer => {
    const literal = isShortKeyword(query) && resolveTopicDefinition(query).isCustom;
    const rewritten = literal || /[“"'‘]/.test(query) ? query : expandNaturalQuery(query);
    const plan = planQuery(rewritten, index.maxDate, literal ? null : prev);
    const advanced = !literal && !plan.dateError && advancedAnswer(query, prev, allowMulti);
    if (advanced) return advanced;
    if (literal) {
      plan.concepts = [];
      plan.focusTerms = {};
      plan.residualTerms = [query.trim()];
    }
    let scored = plan.needsTopic || plan.dateError ? [] : scoreEvidence(index, plan);
    let recordCount = 0;
    if (plan.record && scored.length) {
      // Use the entire eligible period before relevance cutoffs, per-document limits or excerpts.
      const seen = new Set<string>();
      const { segmentOf } = getSegments();
      const literalTopic = plan.subject || plan.residualTerms[0];
      const custom = !plan.events.length && !plan.orgs.length && !!literalTopic &&
        isShortKeyword(literalTopic) && resolveTopicDefinition(literalTopic).isCustom;
      scored = scored.filter(s => {
        const d = pickDisplaySentences(s.ev, s.matchedTerms);
        if (!d.sentences.some(t => !custom || (isPolicySubstantive(t, d.quotable) && !isThirdPartyClaimOnly(t)))) return false;
        seen.add(segmentOf.get(s.ev.id) || s.ev.id);
        return true;
      });
      recordCount = seen.size;
      if (scored.length && plan.record !== 'count') {
        // Count and date the same distinct remarks. A later article may repeat
        // an earlier statement, but must not move its date. Never reintroduce
        // an item excluded by the user's source, period or phrase filters.
        if (scored.length > recordCount) {
          const representatives = new Map<string, (typeof scored)[number]>();
          const preferred = new Set(getSegments().segments.map(seg => seg.rep));
          for (const row of scored) {
            const id = segmentOf.get(row.ev.id) || row.ev.id;
            const current = representatives.get(id);
            if (!current || preferred.has(row.ev.id) ||
                (!preferred.has(current.ev.id) && (row.ev.trust > current.ev.trust ||
                  (row.ev.trust === current.ev.trust && row.ev.date < current.ev.date)))) {
              representatives.set(id, row);
            }
          }
          scored = [...representatives.values()];
        }
        const dates = scored.map(s => s.ev.date).sort();
        const endpoint = plan.record === 'first' ? dates[0] : dates[dates.length - 1];
        scored = scored.filter(s => s.ev.date === endpoint);
      }
    }
    const periodMatches = scored;
    if (plan.excludeEvidenceIds?.length) {
      const seen = new Set(plan.excludeEvidenceIds);
      scored = scored.filter(s => !seen.has(s.ev.id));
    }
    let rows: ReturnType<typeof overviewRows> | undefined;
    if (!plan.dateError && !plan.searchSource && !plan.dateFrom && plan.intent === 'overview' && plan.overviewGroup && plan.concepts.length === 0) {
      rows = overviewRows(plan.overviewGroup).slice(0, 6);
      // 상위 주제의 대표 발언을 근거로 쓴다
      const topConcepts = rows.slice(0, 3).map((r) => CONCEPTS.find((c) => c.id === r.conceptId)!).filter(Boolean);
      const merged: ReturnType<typeof scoreEvidence> = [];
      for (const c of topConcepts) {
        const p2 = { ...plan, concepts: [c], residualTerms: [] };
        const sc = scoreEvidence(index, { ...p2, intent: 'stance' }).filter((s) => s.ev.quoteSentences.length > 0);
        if (sc[0]) merged.push({ ...sc[0], matchedConcepts: [c.id] });
      }
      scored = merged;
    }
    let selection = selectEvidence(scored, plan);
    // The first request for older remarks can overlap the first answer on
    // sparse topics. Never widen the dates or sources to fill that gap.
    if (!selection.selected.length && plan.wantsPast && !prev?.historicalCutoff &&
        periodMatches.length > scored.length && !/제외|빼고|말고|다른|추가/.test(query)) {
      selection = selectEvidence(periodMatches, plan);
    }
    const { selected, candidates, bounds } = selection;
    const trackers = trackersFor(plan.concepts, data.trackers);
    const stats = statsFor(plan, data.stats);
    const composed = composeAnswer({ plan, selected, bounds, maxDate: index.maxDate, trackers, stats, overviewRows: rows, recordCount });

    const spanDays = selected.length
      ? (Math.max(...selected.map((s) => Date.parse(s.ev.date))) - Math.min(...selected.map((s) => Date.parse(s.ev.date)))) / 86400000
      : 0;
    let followUps: string[] = [];
    if (withFollowUps && plan.intent === 'overview' && rows) {
      for (const r of rows.slice(0, 3)) followUps.push(`${r.label}에 대해 어떤 발언을 했나요?`);
    } else if (withFollowUps && !plan.dateError && !plan.needsTopic) {
      const ctxForCheck = contextOf(plan, composed.topicLabel, selected.map((s) => s.ev.id), selected.map(s => s.ev.date));
      for (const f of candidateFollowUps(plan, trackers, Math.max(spanDays, 120))) {
        if (followUps.length >= 3) break;
        const r = run(f, ctxForCheck, false);
        const ok = r.intent === 'implementation' ? !r.noEvidence || trackersFor(CONCEPTS.filter((c) => r.context.conceptIds.includes(c.id)), data.trackers).length > 0 : !r.noEvidence;
        if (ok) followUps.push(f);
      }
    }

    const result: ComposedAnswer = {
      scope: {
        asOf: index.maxDate, from: plan.dateFrom || index.minDate, to: plan.dateTo || index.maxDate,
        sources: plan.searchSource || (data.officialOnly ? 'official' : 'all'),
        ...(plan.intent === 'change' ? bounds : {}),
      },
      query,
      resolvedQuery: plan.resolved,
      intent: plan.intent,
      usedContext: plan.usedContext,
      topicLabel: composed.topicLabel,
      blocks: composed.blocks,
      citations: composed.citations,
      followUps,
      noEvidence: composed.noEvidence,
      exactMissing: composed.exactMissing,
      context: contextOf(plan, composed.topicLabel, selected.map((s) => s.ev.id), selected.map(s => s.ev.date)),
      debug: {
        conceptIds: plan.concepts.map((c) => c.id),
        terms: plan.residualTerms,
        candidates,
        selected: selected.map((s) => ({ id: s.ev.id, score: Math.round(s.relevance * 10) / 10, attribution: s.ev.attribution, date: s.ev.date })),
      },
    };
    result.context.lastAnswer = { blocks: result.blocks, citations: result.citations };
    return result;
  };
  const advancedAnswer = createAdvanced(index, (q, prev) => run(q, prev, false, false));

  const tools = createTools(index);
  let cachedSegments: { segments: SegmentRecord[]; segmentOf: Map<string, string> } | undefined;
  const getSegments = () => (cachedSegments ??= buildSegments(index.evidence));
  const scoped = (a: ComposedAnswer): ComposedAnswer => {
    if (a.scope) return a;
    const ctx = a.context;
    const plan = ctx.analysisState?.plan;
    const sources = ctx.searchSource || (plan?.sources === 'direct' ? 'direct' : data.officialOnly ? 'official' : plan?.sources || 'all');
    return { ...a, scope: {
      asOf: index.maxDate, sources,
      from: ctx.periodComparison?.earlyFrom || a.analysisPeriod?.from || ctx.dateFrom || index.minDate,
      to: ctx.periodComparison?.recentTo || a.analysisPeriod?.to || ctx.dateTo || index.maxDate,
    }};
  };
  return {
    index,
    validationStats: stats,
    execute: (question, rawPlan, prev) => {
      const plan: AnalysisPlan | null = validatePlan(rawPlan, index.minDate, index.maxDate);
      if (!plan) return null;
      if (data.officialOnly && plan.sources === 'all') plan.sources = 'official';
      return scoped(toolAnswer(question, plan, tools.execute(plan, prev?.analysisState), prev));
    },
    answer: (q, prev) => scoped(run(q, prev, true)),
    hasEvidence: (q) => !run(q, null, false).noEvidence,
    analyze:(question,query,prev)=>{const s=analysisScope(question,query,prev);return scoped(collectAnalysis(index,question,s.query,s.context,run(s.query,s.context,false)));},
    topicReport: (slugOrQuery) => {
      const def = resolveTopicDefinition(slugOrQuery);
      return buildTopicAnalysisReport(def, index, getSegments(), data.trackers, index.maxDate);
    },
  };
}

function contextOf(plan: QueryPlan, topicLabel: string, evidenceIds: string[], evidenceDates: string[] = []): ConversationContextState {
  return {
    conceptIds: plan.concepts.map((c) => c.id),
    topicLabel,
    terms: plan.residualTerms,
    searchSource: plan.searchSource,
    focusTerms: plan.focusTerms,
    phrases: plan.phrases,
    eventLabels: plan.events.map(e => e.label),
    orgs: plan.orgs.map((o) => o.org),
    dateFrom: plan.dateFrom,
    dateTo: plan.dateTo,
    intent: plan.intent,
    resolvedQuery: plan.resolved,
    evidenceIds,
    oldestEvidenceDate: [...evidenceDates].sort()[0],
    historicalCutoff: plan.wantsPast ? plan.dateTo : undefined,
  };
}

function basePlan(raw: string, _maxDate: string): QueryPlan {
  return {
    raw,
    resolved: raw,
    intent: 'stance',
    usedContext: false,
    concepts: [],
    orgs: [],
    events: [],
    residualTerms: [],
    phrases: [],
    wantsOriginal: false,
    wantsRecent: false,
    focusTerms: {},
  };
}

/** 교차 출처로 중복된 발언을 하나로 묶어 센다 (날짜 ±2일, 문장 포함도 0.6 이상) */

export function countDistinctRemarks(evs: ValidatedEvidence[]): { count: number; latest: string } {
  const sorted = [...evs].sort((a, b) => a.date.localeCompare(b.date));
  const reps: ValidatedEvidence[] = [];
  let latest = '';
  let count = 0;
  for (const e of sorted) {
    if (e.date > latest) latest = e.date;
    const t = (e.quoteSentences.length ? e.quoteSentences : e.reportSentences).join(' ');
    const dup = reps.some((r) => {
      if (Math.abs(Date.parse(r.date) - Date.parse(e.date)) > 2 * 86400000) return false;
      if (r.docId === e.docId) return false;
      const rt = (r.quoteSentences.length ? r.quoteSentences : r.reportSentences).join(' ');
      const short = t.length < rt.length ? t : rt;
      const long = t.length < rt.length ? rt : t;
      return containment(short, long) >= 0.6;
    });
    if (!dup) {
      reps.push(e);
      count++;
    }
    // 비교 범위를 최근 대표 발언으로 제한해 계산량을 줄인다
    if (reps.length > 400) reps.splice(0, reps.length - 400);
  }
  return { count, latest };
}

export type { ComposedAnswer, ConversationContextState } from './types';
export { TEMPLATE_COUNT } from './responseTemplates';
