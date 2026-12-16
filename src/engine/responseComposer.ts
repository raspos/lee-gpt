/**
 * 자연어 답변 구성
 *
 * 검증된 근거(SelectedEvidence)만으로 답변 블록을 만든다.
 * - 서비스가 쓰는 문장(템플릿)과 대통령의 발언(인용 블록)을 분리한다.
 * - 직접 인용이 허용되지 않은 근거는 'report' 블록(따옴표 없음)으로만 보인다.
 * - 질문 유형에 따라 필요한 요소만 고른다.
 */
import { CONCEPTS, Concept } from './conceptLexicon';
import type { MatchBounds, SelectedEvidence } from './evidenceFilter';
import { formatDateKo, formatPeriodKo, formatStatValue, josa } from './normalize';
import { displayNewestFirst, type QueryPlan } from './queryIntent';
import { TemplateCtx, TemplatePicker } from './responseTemplates';
import { ATTRIBUTION_LABEL, KIND_LABEL } from './speakerValidator';
import type { AnswerBlock, CitationRef, InlineSegment } from './types';
import type { OfficialStatIndicator, TrackedPolicy } from '../types';

export interface ComposeInput {
  bounds?: MatchBounds;
  recordCount?: number;
  plan: QueryPlan;
  selected: SelectedEvidence[];
  maxDate: string;
  trackers: TrackedPolicy[];
  stats: OfficialStatIndicator[];
  overviewRows?: { label: string; count: number; latest: string; conceptId: string }[];
}

export interface ComposeOutput {
  blocks: AnswerBlock[];
  citations: CitationRef[];
  topicLabel: string;
  exactMissing: boolean;
  noEvidence: boolean;
}

function topicOf(plan: QueryPlan): string {
  if (plan.subject) return plan.subject;
  if (plan.concepts.length) return plan.concepts.map((c) => c.label).join('·');
  if (plan.residualTerms.length) return plan.residualTerms.slice(0, 3).join(' ');
  if (plan.orgs.length) return plan.orgs.map((o) => o.org).join('·');
  if (plan.events.length) return plan.events[0].label;
  return '질문하신 주제';
}

function joinKo(items: string[]): string {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${josa(items[0], '과/와')} ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, ${items[items.length - 1]}`;
}

/** 질문 속 핵심 표현 (exact) 가운데 질문에 실제로 들어 있는 것 */
function questionPhrase(plan: QueryPlan): string | undefined {
  if (plan.phrases.length) return plan.phrases[0];
  if (plan.focusMissing && plan.focusMissing.length) return plan.focusMissing[0];
  for (const c of plan.concepts) {
    for (const ex of c.exact || []) {
      if (plan.raw.replace(/\s/g, '').includes(ex.replace(/\s/g, ''))) return ex.replace(/\s+/g, ' ');
    }
  }
  return undefined;
}

function leadSlot(e: SelectedEvidence) {
  const { kind } = e.ev;
  if (kind === 'speech') return e.quotable ? 'lead_speech' : 'lead_briefing_indirect';
  if (kind === 'sns') return 'lead_sns';
  if (kind === 'briefing') return e.quotable ? 'lead_briefing_quote' : 'lead_briefing_indirect';
  return e.quotable ? 'lead_news_quote' : 'lead_news_indirect';
}

function metaOf(e: SelectedEvidence): string {
  const parts = [formatDateKo(e.ev.date), KIND_LABEL[e.ev.kind]];
  if (e.ev.kind === 'speech' || e.ev.kind === 'briefing') parts.push(e.ev.venue);
  return parts.join(' · ');
}

function stageGroup(stage: string): string {
  if (/공개 지시|지시/.test(stage)) return '대통령 지시';
  if (/검토/.test(stage)) return '부처 검토';
  if (/정책 발표/.test(stage)) return '정책 발표';
  if (stage === '예산 반영') return stage;
  if (/입법|예산/.test(stage)) return '입법·예산';
  if (/시행/.test(stage)) return '시행';
  if (/후속 결과|성과/.test(stage)) return '성과 확인';
  return stage;
}

const STATUS_KO: Record<string, string> = { completed: '확인', in_progress: '진행 중', pending: '미확인' };

export function composeAnswer(input: ComposeInput): ComposeOutput {
  const { plan, maxDate } = input;
  const selected = displayNewestFirst(plan) ? [...input.selected].sort((a, b) => b.ev.date.localeCompare(a.ev.date) || b.final - a.final) : input.selected;
  const topic = topicOf(plan);
  const citations: CitationRef[] = [];
  const blocks: AnswerBlock[] = [];

  const phrase = questionPhrase(plan);
  const focusAbsent = !!plan.focusMissing && plan.focusMissing.includes(phrase || '');
  const exactMissing = !!phrase && selected.length > 0 && (focusAbsent || !selected.some((s) => s.exactHit));

  const trackers = input.trackers;
  const facetsInEvidence: string[] = [];
  for (const s of selected) if (s.facet && !facetsInEvidence.includes(s.facet)) facetsInEvidence.push(s.facet);

  const ctx: TemplateCtx = {
    intent: plan.intent,
    count: selected.length,
    facetCount: facetsInEvidence.length,
    exactMissing,
    allReported: selected.length > 0 && selected.every((s) => s.ev.attribution === 'reported_indirect' || s.ev.attribution === 'reported_quote'),
    hasDirect: selected.some((s) => s.ev.attribution === 'direct' || s.ev.attribution === 'sns_own'),
    spanDays: selected.length ? (Date.parse(selected[0].ev.date) - Date.parse(selected[selected.length - 1].ev.date)) / 86400000 : 0,
    hasTracker: trackers.length > 0,
    hasStats: input.stats.length > 0,
    usedContext: plan.usedContext,
  };
  const picker = new TemplatePicker(plan.resolved, ctx);
  const para = (text: string | null) => {
    if (text) blocks.push({ type: 'paragraph', segments: [{ t: 'text', text }] });
  };

  const cite = (s: SelectedEvidence): number => {
    const existing = citations.find((c) => c.evidenceId === s.ev.id);
    if (existing) return existing.n;
    const n = citations.length + 1;
    citations.push({
      n,
      evidenceId: s.ev.id,
      docId: s.ev.docId,
      date: s.ev.date,
      kindLabel: KIND_LABEL[s.ev.kind],
      attributionLabel: ATTRIBUTION_LABEL[s.ev.attribution],
      venue: s.ev.venue,
      title: s.ev.p.title,
      url: s.ev.p.url,
      sourceOrg: s.ev.p.src,
      excerpt: s.display.join(' '),
      alsoIn: s.alsoIn.map((a) => ({ date: a.date, kindLabel: KIND_LABEL[a.kind], url: a.p.url, title: a.p.title, docId: a.docId })),
    });
    return n;
  };

  const pushEvidence = (s: SelectedEvidence, prev?: SelectedEvidence) => {
    const sameDoc = prev && prev.ev.docId === s.ev.docId;
    const lead = sameDoc
      ? picker.pick('lead_same_doc', {})
      : picker.pick(leadSlot(s), { date: formatDateKo(s.ev.date), venue: s.ev.venue });
    para(lead);
    const n = cite(s);
    if (s.quotable) {
      blocks.push({ type: 'quotation', text: s.display.join('\n'), cite: n, meta: metaOf(s) });
    } else {
      blocks.push({ type: 'report', text: s.display.join(' '), cite: n, meta: metaOf(s) });
    }
  };

  // ───────── 근거 없음
  if (selected.length === 0) {
    if (plan.dateError) {
      para(plan.dateError);
      return { blocks, citations, topicLabel: topic, exactMissing: false, noEvidence: true };
    }
    if (plan.needsTopic && !plan.wantsPast) {
      para('어떤 주제의 발언을 찾으시나요? 예를 들어 “작년 11월에 수능에 대해 뭐라고 했어?”처럼 물어보세요.');
      return { blocks, citations, topicLabel: topic, exactMissing: false, noEvidence: true };
    }
    if (plan.needsTopic) {
      para('어떤 주제의 과거 발언을 찾아볼까요? 주제나 날짜를 알려주세요. 예를 들어 부동산 관련 2025년 발언을 검색할 수 있습니다.');
      return { blocks, citations, topicLabel: topic, exactMissing: false, noEvidence: true };
    }
    para(plan.wantsPast && plan.dateTo ? `${formatDateKo(plan.dateTo)}까지의 자료에서 추가로 확인되는 ${topic} 관련 발언을 찾지 못했습니다.` : picker.pick('none', { topic }));
    if (!plan.searchSource && !plan.dateFrom && !plan.constraints?.length && plan.concepts.length && trackers.length) {
      para(picker.pick('trans_impl', {}));
      pushTracker(blocks, trackers[0]);
    }
    para(picker.pick('none_hint', {}));
    return { blocks, citations, topicLabel: topic, exactMissing: false, noEvidence: true };
  }

  if (plan.record) {
    const when = formatDateKo(selected[0].ev.date);
    const dates = input.bounds;
    if (plan.record === 'count') {
      para(`검색 범위에서 확인된 ${topic} 관련 발언은 ${input.recordCount?.toLocaleString('ko-KR')}건입니다.`);
      para('같은 발언을 여러 출처에서 전한 경우 한 건으로 묶었습니다. 아래는 대표 발언입니다.');
      if (dates && dates.first !== dates.latest) para(`가장 이른 기록은 ${formatDateKo(dates.first)}, 가장 최근 기록은 ${formatDateKo(dates.latest)}입니다.`);
    } else {
      para(`검색 범위에서 ${topic} 관련 발언이 ${plan.record === 'first' ? '처음' : '가장 최근에'} 확인되는 날은 ${when}입니다.`);
    }
    selected.forEach((s, i) => pushEvidence(s, selected[i - 1]));
    return { blocks, citations, topicLabel: topic, exactMissing, noEvidence: false };
  }

  if (plan.usedContext && !plan.wantsPast) para(picker.pick('intro_context', { topic }));
  if (plan.wantsPast && plan.dateTo) {
    para(`${topic} 관련 과거 발언을 ${formatDateKo(plan.dateTo)}까지의 공개 자료에서 찾아봤습니다.`);
    if (selected.some(s => plan.excludeEvidenceIds?.includes(s.ev.id))) {
      para('이 기간에 확인된 발언은 직전 답변에도 포함되어 있어 다시 보여드립니다.');
    }
  }

  const dateLabel = formatDateKo(selected[0].ev.date);
  const kinds = Array.from(new Set(selected.map((s) => KIND_LABEL[s.ev.kind])));
  const commonVars = {
    topic,
    count: selected.length,
    date: dateLabel,
    maxDate: formatDateKo(maxDate),
    kinds: joinKo(kinds),
    org: plan.orgs[0]?.org,
    orgJosa: plan.orgs[0] ? (/[가-힣]$/.test(plan.orgs[0].org) && (plan.orgs[0].org.charCodeAt(plan.orgs[0].org.length - 1) - 0xac00) % 28 !== 0 ? '과' : '와') : undefined,
    time: plan.timeLabel,
    event: plan.events[0]?.label,
  };

  switch (plan.intent) {
    case 'implementation': {
      const t = trackers[0];
      if (t) {
        para(picker.pick('intro_impl', { ...commonVars, policy: t.title, stage: t.current_stage }));
        pushTracker(blocks, t);
        para(picker.pick('notice_impl', {}));
        const directives = selected.slice(0, 2);
        if (directives.length) {
          para(picker.pick('trans_more', {}));
          directives.forEach((s, i) => pushEvidence(s, directives[i - 1]));
        }
        blocks.push({ type: 'link_row', links: [{ label: '정책 이행 추적에서 자세히 보기', view: 'TRACKER', param: t.policy_id }] });
      } else {
        para(picker.pick('intro_impl_none', commonVars));
        const dates = selected.map(s => s.ev.date).filter(Boolean).sort();
        blocks.push({
          type: 'table',
          caption: topic + ' 이행 근거 확인 범위',
          columns: ['확인 항목', '결과'],
          rows: [
            ['관련 발언', dates.length ? formatDateKo(dates[0]) +
              (dates[0] !== dates[dates.length - 1] ? ' ~ ' + formatDateKo(dates[dates.length - 1]) : '') : '날짜 미확인'],
            ['추적 과제', '질문과 직접 연결된 과제를 찾지 못했습니다.'],
            ['정책 시행·성과', '관련 발언만으로 판단할 수 없습니다.'],
          ],
          note: '발언 날짜는 이번 답변에서 선택한 근거 기준입니다. 직접 연결 미확인은 미이행을 뜻하지 않습니다.',
        });
        selected.slice(0, 3).forEach((s, i, arr) => pushEvidence(s, arr[i - 1]));
        para(picker.pick('notice_impl', {}));
      }
      break;
    }
    case 'change': {
      const chrono = [...selected].sort((a, b) => a.ev.date.localeCompare(b.ev.date));
      const first = input.bounds?.first ?? chrono[0].ev.date;
      const latest = input.bounds?.latest ?? chrono[chrono.length - 1].ev.date;
      para(first === latest
        ? `검색 범위에서 ${topic} 관련 발언은 ${formatDateKo(first)} 하루만 확인됩니다.`
        : `검색 범위에서 ${topic} 관련 발언의 최초 기록은 ${formatDateKo(first)}, 최근 기록은 ${formatDateKo(latest)}입니다.`);
      let lastPeriod = '';
      chrono.forEach((s, i) => {
        const period = periodLabel(s.ev.date);
        if (chrono.length >= 3 && period !== lastPeriod) {
          blocks.push({ type: 'heading', text: period });
          lastPeriod = period;
        } else if (i > 0) para(picker.pick('trans_later', {}));
        pushEvidence(s, chrono[i - 1]);
      });
      para(picker.pick('notice_change', {}));
      const slug = plan.concepts[0]?.timelineSlug;
      if (slug) blocks.push({ type: 'link_row', links: [{ label: '발언 타임라인에서 흐름 보기', view: 'TIMELINE', param: slug }] });
      break;
    }
    case 'recent': {
      const byDate = [...selected].sort((a, b) => b.ev.date.localeCompare(a.ev.date));
      para(picker.pick('intro_recent', { ...commonVars, date: formatDateKo(input.bounds?.latest ?? byDate[0].ev.date) }));
      byDate.forEach((s, i) => {
        if (i > 0 && byDate[i - 1].ev.docId !== s.ev.docId) para(i === 1 ? picker.pick('trans_earlier', {}) : null);
        pushEvidence(s, byDate[i - 1]);
      });
      break;
    }
    case 'numeric': {
      para(picker.pick('intro_numeric', commonVars));
      if (input.stats.length) pushStats(blocks, input.stats.slice(0, 2), picker);
      const withNums = selected.filter((s) => /\d/.test(s.display.join(' ')));
      (withNums.length ? withNums : selected).slice(0, 3).forEach((s, i, arr) => pushEvidence(s, arr[i - 1]));
      if (input.stats.length) para(picker.pick('notice_stats', {}));
      break;
    }
    case 'specific_time': {
      const chrono = [...selected].sort((a, b) => b.ev.date.localeCompare(a.ev.date));
      para(picker.pick('intro_time', { ...commonVars, time: plan.timeLabel || formatDateKo(chrono[0].ev.date), event: plan.events[0]?.label || '공개 발언' }));
      chrono.forEach((s, i) => pushEvidence(s, chrono[i - 1]));
      break;
    }
    case 'overview': {
      const rows = input.overviewRows || [];
      const scope = plan.overviewGroup ? GROUP_LABEL[plan.overviewGroup] : '주요 정책';
      if (rows.length) {
        para(picker.pick('intro_overview', { scope, first: rows[0].label }));
        blocks.push({
          type: 'table',
          caption: `${scope} 주제별 발언 수`,
          columns: ['주제', '발언 수', '가장 최근 발언'],
          rows: rows.slice(0, 6).map((r) => [r.label, `${r.count}건`, formatDateKo(r.latest)]),
          note: '같은 발언을 여러 출처가 전한 경우 한 건으로 셌습니다.',
        });
      }
      selected.slice(0, 3).forEach((s, i, arr) => {
        const label = rows.find((r) => s.matchedConcepts.includes(r.conceptId))?.label;
        if (label) blocks.push({ type: 'heading', text: label });
        pushEvidence(s, arr[i - 1]);
      });
      para(picker.pick('notice_overview', {}));
      break;
    }
    case 'compare': {
      para(picker.pick('intro_compare', commonVars));
      const usedIds = new Set<string>();
      for (const c of plan.concepts) {
        const items = selected.filter((s) => s.matchedConcepts.includes(c.id) && !usedIds.has(s.ev.id)).slice(0, 2);
        items.forEach((s) => usedIds.add(s.ev.id));
        if (!items.length) continue;
        blocks.push({ type: 'heading', text: c.label });
        items.forEach((s, i) => pushEvidence(s, items[i - 1]));
      }
      break;
    }
    default: {
      // 직접 발언 · 정책 입장 · 지시
      const useFacets = !displayNewestFirst(plan) && facetsInEvidence.length >= 2 && selected.length >= 2 && plan.intent !== 'directive';
      if (useFacets) {
        const facetText = joinKo(facetsInEvidence);
        para(
          picker.pick('intro_facets', {
            topic,
            facets: facetText,
            facetJosa: endsWithBatchim(facetText) ? '이라는' : '라는',
            facetCount: facetsInEvidence.length,
          })
        );
        for (const f of facetsInEvidence) {
          blocks.push({ type: 'heading', text: f });
          const items = selected.filter((s) => s.facet === f);
          items.forEach((s, i) => pushEvidence(s, items[i - 1]));
        }
        const rest = selected.filter((s) => !s.facet);
        if (rest.length) {
          para(picker.pick('trans_more', {}));
          rest.forEach((s, i) => pushEvidence(s, rest[i - 1]));
        }
      } else {
        const slot =
          plan.intent === 'directive' ? 'intro_directive' : selected.length === 1 ? 'intro_single' : plan.intent === 'stance' ? 'intro_stance' : 'intro_direct';
        para(picker.pick(slot, commonVars) || picker.pick('intro_direct', commonVars));
        selected.forEach((s, i) => {
          if (i > 0 && !displayNewestFirst(plan) && selected[i - 1].ev.docId !== s.ev.docId) para(picker.pick('trans_more', {}));
          pushEvidence(s, selected[i - 1]);
        });
      }
      if (plan.intent === 'directive' && trackers.length) {
        para(picker.pick('trans_impl', {}));
        blocks.push({ type: 'link_row', links: [{ label: `이행 추적: ${trackers[0].title}`, view: 'TRACKER', param: trackers[0].policy_id }] });
      }
      break;
    }
  }

  if (exactMissing && phrase) para(picker.pick('notice_exact_missing', { phrase }));
  const reportedShown = selected.some((s) => !s.quotable);
  if (reportedShown && plan.intent !== 'implementation') para(picker.pick('notice_reported', {}));
  if (useCloseSummary(plan, facetsInEvidence, exactMissing)) {
    para(picker.pick('close_summary', { topic, facets: joinKo(facetsInEvidence) }));
  }

  return { blocks, citations, topicLabel: topic, exactMissing, noEvidence: false };
}

function useCloseSummary(plan: QueryPlan, facets: string[], exactMissing: boolean) {
  return facets.length >= 2 && !exactMissing && (plan.intent === 'stance' || plan.intent === 'direct_quote');
}

function endsWithBatchim(s: string) {
  const code = s.trim().slice(-1).charCodeAt(0);
  return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
}

const GROUP_LABEL: Record<string, string> = {
  economy: '경제 정책',
  society: '사회 정책',
  diplomacy: '외교·안보 정책',
  governance: '국정 운영',
  industry: '산업 정책',
};

function periodLabel(date: string): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return `${y}년 ${m <= 6 ? '상반기' : '하반기'}`;
}

function pushTracker(blocks: AnswerBlock[], t: TrackedPolicy) {
  const stages = [...t.stages].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  blocks.push({
    type: 'table',
    caption: t.title,
    columns: ['단계', '날짜', '상태', '내용'],
    rows: stages.map((s) => [stageGroup(s.stage), s.date ? formatDateKo(s.date) : '—', STATUS_KO[s.status] || s.status, s.detail]),
    note: `정책 이행 추적 자료 기준 (최종 확인 ${formatDateKo(t.last_verified_date)})`,
  });
}

function pushStats(blocks: AnswerBlock[], stats: OfficialStatIndicator[], picker: TemplatePicker) {
  const text = picker.pick('trans_stats', {});
  if (text) blocks.push({ type: 'paragraph', segments: [{ t: 'text', text }] });
  for (const st of stats) {
    const series = cleanSeries(st);
    if (series.length === 0) continue;
    const last = series[series.length - 1];
    blocks.push({
      type: 'paragraph',
      segments: [
        {
          t: 'text',
          text: `${st.indicator_name.replace(/\s*\(.*\)$/, '')}: ${formatPeriodKo(last.period)} 기준 ${formatStatValue(last.value, last.unit || st.unit)} (${st.source_org.split(' ')[0]})`,
        },
      ],
    });
    const numeric = series.map((p) => ({ label: formatPeriodKo(p.period), value: Number(p.value), display: formatStatValue(p.value, p.unit || st.unit) })).filter((p) => !Number.isNaN(p.value));
    if (numeric.length >= 3) {
      blocks.push({ type: 'chart', caption: `${st.indicator_name.replace(/\s*\(.*\)$/, '')} 추이`, unit: st.unit, points: numeric.slice(-8), note: `출처: ${st.source_org}` });
    }
  }
}

/** 같은 시점에 항목이 섞인 통계 계열은 첫 항목만 남긴다 */
function cleanSeries(st: OfficialStatIndicator) {
  const first = st.official_series[0]?.item_name;
  const series = st.official_series.filter((p) => !first || p.item_name === first);
  const seen = new Set<string>();
  return series.filter((p) => (seen.has(p.period) ? false : (seen.add(p.period), true)));
}

export function trackersFor(concepts: Concept[], all: TrackedPolicy[]): TrackedPolicy[] {
  const ids = new Set(concepts.flatMap((c) => c.tracker || []));
  return all.filter((t) => t.task_status === 'confirmed' && ids.has(t.policy_id));
}

export function statsFor(plan: QueryPlan, all: OfficialStatIndicator[]): OfficialStatIndicator[] {
  if (plan.intent !== 'numeric') return [];
  const ids = new Set(plan.concepts.flatMap((c) => c.stats || []));
  return all.filter((s) => ids.has(s.stat_id) && s.official_series.length > 0);
}

export { CONCEPTS };
export type { InlineSegment };
