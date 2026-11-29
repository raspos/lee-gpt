/**
 * 자연어 답변 구성
 *
 * 검증된 근거(SelectedEvidence)만으로 답변 블록을 만든다.
 * - 서비스가 쓰는 문장(템플릿)과 대통령의 발언(인용 블록)을 분리한다.
 * - 직접 인용이 허용되지 않은 근거는 'report' 블록(따옴표 없음)으로만 보인다.
 * - 질문 유형에 따라 필요한 요소만 고른다.
 */
import { CONCEPTS, Concept } from './conceptLexicon';
import type { SelectedEvidence } from './evidenceFilter';
import { formatDateKo, formatPeriodKo, formatStatValue, josa } from './normalize';
import type { QueryPlan } from './queryIntent';
import { TemplateCtx, TemplatePicker } from './responseTemplates';
import { daysAgo, RECENT_WINDOW_DAYS } from './freshness';
import { ATTRIBUTION_LABEL, KIND_LABEL } from './speakerValidator';
import type { AnswerBlock, CitationRef, InlineSegment } from './types';
import type { OfficialStatIndicator, TrackedPolicy } from '../types';

export interface ComposeInput {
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

/** 인용 아래 출처 표시: 날짜는 도입 문장에 이미 있으므로 반복하지 않는다 */
function metaOf(e: SelectedEvidence): string {
  const parts = [KIND_LABEL[e.ev.kind]];
  if (e.ev.kind === 'speech' || e.ev.kind === 'briefing') parts.push(e.ev.venue);
  return parts.join(' · ');
}

function stageGroup(stage: string): string {
  if (/공개 지시|지시/.test(stage)) return '대통령 지시';
  if (/검토/.test(stage)) return '부처 검토';
  if (/정책 발표/.test(stage)) return '정책 발표';
  if (/입법|예산/.test(stage)) return '입법·예산';
  if (/시행/.test(stage)) return '시행';
  if (/후속 결과|성과/.test(stage)) return '성과 확인';
  return stage;
}

const STATUS_KO: Record<string, string> = { completed: '확인', in_progress: '진행 중', pending: '미확인' };

export function composeAnswer(input: ComposeInput): ComposeOutput {
  const { plan, selected, maxDate } = input;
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
    para(picker.pick('none', { topic }));
    if (plan.concepts.length && trackers.length) {
      para(picker.pick('trans_impl', {}));
      pushTracker(blocks, trackers[0]);
    }
    para(picker.pick('none_hint', {}));
    return { blocks, citations, topicLabel: topic, exactMissing: false, noEvidence: true };
  }

  if (plan.usedContext) para(picker.pick('intro_context', { topic }));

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
          directives.forEach((s, i) => pushEvidence(s, directives[i - 1]));
        }
        blocks.push({ type: 'link_row', links: [{ label: '정책 이행 추적에서 자세히 보기', view: 'TRACKER', param: t.policy_id }] });
      } else {
        para(picker.pick('intro_impl_none', commonVars));
        selected.slice(0, 3).forEach((s, i, arr) => pushEvidence(s, arr[i - 1]));
        para(picker.pick('notice_impl', {}));
      }
      break;
    }
    case 'change': {
      const chrono = [...selected].sort((a, b) => a.ev.date.localeCompare(b.ev.date));
      para(picker.pick('intro_change', { ...commonVars, first: formatDateKo(chrono[0].ev.date), last: formatDateKo(chrono[chrono.length - 1].ev.date) }));
      let lastPeriod = '';
      chrono.forEach((s, i) => {
        const period = periodLabel(s.ev.date);
        if (chrono.length >= 3 && period !== lastPeriod) {
          blocks.push({ type: 'heading', text: period });
          lastPeriod = period;
        }
        pushEvidence(s, chrono[i - 1]);
      });
      para(picker.pick('notice_change', {}));
      const slug = plan.concepts[0]?.timelineSlug;
      if (slug) blocks.push({ type: 'link_row', links: [{ label: '발언 타임라인에서 흐름 보기', view: 'TIMELINE', param: slug }] });
      break;
    }
    case 'recent': {
      const byDate = [...selected].sort((a, b) => b.ev.date.localeCompare(a.ev.date));
      para(picker.pick('intro_recent', { ...commonVars, date: formatDateKo(byDate[0].ev.date) }));
      byDate.forEach((s, i) => {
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
      // 직접 발언 · 정책 입장 · 지시 · 일반 주제
      // 선정(검색 순위)과 출력 순서를 분리: 같은 문서는 붙여 두고, 문서 묶음은 최신 발언부터 보여준다
      const groups = groupByDocLatestFirst(selected);
      const ordered = groups.flat();
      const nowMs = plan.nowMs ?? Date.now();
      const latestDate = ordered[0].ev.date;
      const facetText = facetsInEvidence.length >= 2 ? joinKo(facetsInEvidence) : '';
      // 첫 문단: 몇 건이 확인되는지와 가장 최근 발언 시점, (있으면) 주된 내용 갈래
      if (ordered.length === 1) {
        para(picker.pick(plan.intent === 'directive' ? 'intro_directive' : 'intro_single', commonVars));
      } else {
        para(
          picker.pick(facetText ? 'intro_summary_facets' : 'intro_summary', {
            topic,
            count: groups.length,
            date: formatDateKo(latestDate),
            facets: facetText,
          })
        );
      }
      const policyTopic = plan.concepts.length > 0;
      const latestIsFresh = daysAgo(latestDate, nowMs) <= RECENT_WINDOW_DAYS;
      let headingDone = false;
      groups.forEach((g, gi) => {
        // 최신 발언 뒤에 한참 앞선 발언이 이어지면 '기존 정책 방향' 소제목으로 구분
        if (
          !headingDone &&
          gi > 0 &&
          policyTopic &&
          latestIsFresh &&
          plan.intent !== 'directive' &&
          daysAgo(g[0].ev.date, nowMs) - daysAgo(latestDate, nowMs) > RECENT_WINDOW_DAYS
        ) {
          blocks.push({ type: 'heading', text: '기존 정책 방향과 비교' });
          headingDone = true;
        }
        g.forEach((s2, i) => pushEvidence(s2, g[i - 1]));
      });
      if (trackers.length && policyTopic) {
        const t = trackers[0];
        if (plan.intent !== 'directive') {
          blocks.push({ type: 'heading', text: '정책 이행 상황' });
          para(`${t.title} 과제는 이행 추적 자료 기준으로 현재 ‘${t.current_stage}’ 단계입니다.`);
        }
        blocks.push({ type: 'link_row', links: [{ label: '정책 이행 추적에서 자세히 보기', view: 'TRACKER', param: t.policy_id }] });
      }
      break;
    }
  }

  if (exactMissing && phrase) para(picker.pick('notice_exact_missing', { phrase }));
  if (useCloseSummary(plan, facetsInEvidence, exactMissing)) {
    para(picker.pick('close_summary', { topic, facets: joinKo(facetsInEvidence) }));
  }

  return { blocks, citations, topicLabel: topic, exactMissing, noEvidence: false };
}

/** 같은 문서의 근거는 붙여 두고, 문서 묶음을 최신 발언 순으로 정렬 */
function groupByDocLatestFirst(items: SelectedEvidence[]): SelectedEvidence[][] {
  const map = new Map<string, SelectedEvidence[]>();
  for (const it of items) {
    const g = map.get(it.ev.docId);
    if (g) g.push(it);
    else map.set(it.ev.docId, [it]);
  }
  return Array.from(map.values())
    .map((g) => g.sort((a, b) => paraIdx(a.ev.id) - paraIdx(b.ev.id)))
    .sort((a, b) => b[0].ev.date.localeCompare(a[0].ev.date));
}

function paraIdx(id: string): number {
  const m = id.match(/-P(\d+)$/);
  return m ? Number(m[1]) : 0;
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
  const stages = [...t.stages].sort((a, b) => a.date.localeCompare(b.date));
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
  return all.filter((t) => ids.has(t.policy_id));
}

export function statsFor(plan: QueryPlan, all: OfficialStatIndicator[]): OfficialStatIndicator[] {
  if (plan.intent !== 'numeric') return [];
  const ids = new Set(plan.concepts.flatMap((c) => c.stats || []));
  return all.filter((s) => ids.has(s.stat_id) && s.official_series.length > 0);
}

export { CONCEPTS };
export type { InlineSegment };
