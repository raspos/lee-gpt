/**
 * 질문 의도 분석 · 핵심 개념 추출 · 후속 질문 문맥 확장
 */
import { CONCEPTS, Concept, EVENT_PATTERNS, ORG_ALIASES, QUERY_STOPWORDS } from './conceptLexicon';
import type { AnswerIntent, ConversationContextState } from './types';
import { isInterpretationFollowup } from './metricFollowup';
import { contentWords, recordRequest, sourceRequest, SOURCE_LABEL, type SearchSource } from './naturalSearch';
import { policyText } from './policyTerms';
import { detectDateRange, stripDateTerms } from './naturalDates';

export interface QueryPlan {
  raw: string;
  searchSource?: SearchSource;
  record?: ReturnType<typeof recordRequest>;
  dateError?: string;
  constraints?: string[][];
  subject?: string;
  /** 문맥이 반영된 질문 (후속 질문이 아니면 raw와 같다) */
  resolved: string;
  intent: AnswerIntent;
  usedContext: boolean;
  concepts: Concept[];
  orgs: { org: string; aliases: string[] }[];
  events: typeof EVENT_PATTERNS;
  dateFrom?: string;
  dateTo?: string;
  timeLabel?: string;
  /** 개념 사전으로 설명되지 않은 질문 속 핵심어 */
  residualTerms: string[];
  /** 질문에서 이 표현을 문자 그대로 찾는다 (예: '코스피 5000') */
  phrases: string[];
  overviewGroup?: 'economy' | 'society' | 'diplomacy' | 'governance' | 'industry';
  wantsOriginal: boolean;
  /** 넓은 개념 안에서 질문이 콕 집은 표현 (예: 노동 → '최저임금'). 자료에 있으면 근거가 반드시 포함해야 한다 */
  focusTerms: Record<string, string>;
  /** 채점 단계에서 채움: 자료에 한 번도 없는 콕 집은 표현 */
  focusMissing?: string[];
  /** '최근'이 들어간 질문: 의도와 별개로 최신 발언을 우선한다 */
  wantsRecent: boolean;
  wantsPast?: boolean;
  needsTopic?: boolean;
  excludeEvidenceIds?: string[];
}

const RE_PAST = /(?:과거|예전|옛날|지난날|오래전|더\s*오래된|더\s*이른|더\s*이전|더\s*과거)(?=\s|발언|말|기록|자료|에는|엔|에|은|는|도|의|[?!.]|$)|이전\s*(?:의\s*)?(?:발언|말씀|말|기록|자료|에는|엔)/;
const RE_PAST_CONTROL = /(?:(?:과거|예전|옛날|지난날|오래전|더\s*오래된|더\s*이른|더\s*이전|더\s*과거)(?=\s|발언|말|기록|자료|에는|엔|에|은|는|도|의|[?!.]|$)\s*(?:의\s*)?(?:발언|말씀|말|기록|자료|에는|엔|에|은|는|도|부터)?|이전\s*(?:의\s*)?(?:발언|말씀|말|기록|자료|에는|엔))/g;
const RE_SHOW_CONTROL = /(?:발언|말씀|말|기록|자료)?\s*(?:보여\s*(?:줘|주세요|주실래요)?|찾아\s*(?:줘|주세요)?|알려\s*(?:줘|주세요)?|뭐라고\s*(?:했나요|했어|했는지)?)/g;
const dateMinus = (date: string, days: number) => new Date(Date.parse(date) - days * 86400000).toISOString().slice(0, 10);
const RE_FOLLOWUP_START =
  /^(그래서|그럼|그러면|그건|그게|그것|그 정책|그 발언|그 지시|그 사안|이건|이게|이 정책|해당|방금|앞서|앞의|위의|그때|그 이후|그 뒤|그렇다면|그리고)/;
const RE_FOLLOWUP_ONLY =
  /^(실제로|최근에는|최근엔|요즘은|이전|예전|과거|전과|구체적인?\s*수치|수치는|원문|전문|출처|근거|더\s*자세히|자세히|시행됐|이행됐|진행\s*상황|달라진|변화는|바뀐|결과는)/;

const INTENT_CUES: { intent: AnswerIntent; re: RegExp }[] = [
  { intent: 'implementation', re: /시행(됐|되었|했|하고|중)|이행(됐|되었|했|상황|여부)|실제로\s*(시행|추진|됐|되었|이뤄|바뀌)|후속\s*(조치|정책)|추진\s*(현황|상황)|진행\s*상황|어떻게\s*됐|결과는|성과는|입법|법안|통과됐|시행일/ },
  { intent: 'change', re: /달라졌|달라진|변화(했|는|가|를)?|바뀌었|바뀐|변했|입장이\s*바|이전\s*발언|예전과|전과\s*(비교|달)|흐름|추이|변천/ },
  { intent: 'compare', re: /비교(해|하면|하여|해서|해줘|해주세요)?|차이(는|가|점)?|(와|과)\s*(어떻게\s*)?다른|vs|대비해/ },
  { intent: 'numeric', re: /얼마|몇\s*(%|퍼센트|호|명|건|조|억|개|번)|수치|통계|규모(는|가)|몇\s*퍼|성장률은|금리는\s*(얼마|몇)|지표/ },
  { intent: 'recent', re: /최근|요즘|근래|최신|이번\s*(주|달)|지난\s*(주|달)|요새/ },
  { intent: 'overview', re: /가장\s*많이|가장\s*자주|주로|전반(적)?|종합|정리해|요약|어떤\s*것들|무엇무엇|핵심\s*(국정|정책|메시지)|주요\s*(정책|발언|메시지)|반복적으로/ },
  { intent: 'directive', re: /지시|주문|당부|요구했|요청했|대책\s*마련|지시한|지시했/ },
  { intent: 'stance', re: /입장|생각|시각|방향|기조|어떻게\s*(보|평가|바라)|구상|철학|비전|문제의식|해법|원칙/ },
];

export function classifyIntent(q: string, hasEventOrDate: boolean): AnswerIntent {
  for (const cue of INTENT_CUES) {
    if (cue.re.test(q)) {
      // '최근 국무회의에서 지시'는 최근 동향이 아니라 특정 회의 지시로 본다
      if (cue.intent === 'recent' && hasEventOrDate && /지시|주문|당부/.test(q)) return 'directive';
      return cue.intent;
    }
  }
  if (hasEventOrDate) return 'specific_time';
  return 'direct_quote';
}

/** 질문에서 개념 찾기: 겹치는 개념은 더 길게 일치한 쪽(더 구체적인 쪽)을 남긴다 */
export function detectConcepts(q: string): Concept[] {
  const hits: { c: Concept; start: number; end: number }[] = [];
  for (const c of CONCEPTS) {
    let start = -1;
    let end = -1;
    if (q.includes(c.label)) {
      start = q.indexOf(c.label);
      end = start + c.label.length;
    }
    const re = new RegExp(c.triggers.source, c.triggers.flags.replace('g', ''));
    const m = re.exec(q);
    if (m && (start === -1 || m[0].length > end - start)) {
      start = m.index;
      end = m.index + m[0].length;
    }
    if (start !== -1) hits.push({ c, start, end });
  }
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: typeof hits = [];
  for (const h of hits) {
    const overlaps = kept.some((k) => h.start < k.end && k.start < h.end);
    if (!overlaps) kept.push(h);
  }
  return kept.sort((a, b) => a.start - b.start).map((k) => k.c);
}

function detectOrgs(q: string) {
  return ORG_ALIASES.filter((o) => o.aliases.some((a) => q.includes(a)));
}

export { detectDateRange } from './naturalDates';

/** 개념 사전 밖의 핵심어 (조사 제거) */
export function extractResidualTerms(q: string, concepts: Concept[], orgs: { aliases: string[] }[]): string[] {
  let rest = q.replace(RE_PAST_CONTROL, ' ').replace(RE_SHOW_CONTROL, ' ').replace(/(?:취임\s*(?:초기|직후|초)|정부\s*출범\s*(?:초기|직후|초))(?:에는|엔|에|의|부터)?/g, ' ');
  for (const c of concepts) {
    const re = new RegExp(c.triggers.source, c.triggers.flags.includes('g') ? c.triggers.flags : `${c.triggers.flags}g`);
    rest = rest.replace(re, ' ');
    rest = rest.split(c.label).join(' ');
  }
  for (const o of orgs) for (const a of o.aliases) rest = rest.split(a).join(' ');
  for (const e of EVENT_PATTERNS) rest = rest.replace(new RegExp(e.query.source, 'g'), ' ');
  rest = stripDateTerms(rest);
  const tokens = contentWords(rest)
    .replace(/[?.,!'"“”‘’()[\]<>·…~:;/]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const particle =
    /(이랑은|이랑|한테는|들에게|들한테|으로부터|에게서|에서는|에서도|에서|으로는|으로|로는|이라는|라는|이란|에게|한테|께서|까지|부터|처럼|보다|이나|에는|에도|과의|와의|들의|들은|들이|들을|에|의|을|를|은|는|이|가|과|와|도|만|로)$/;
  const verbish = /(했나요|했는지|했어요|합니까|하나요|인가요|인지|일까요|됐나요|되었나요|있나요|없나요|했던|하는|하던|했고|하고|하며|해서|하기|하려|할|한|된|되는|됐|했|하라|하자|해야|하겠|겠다|이다|입니다|이었|였)$/;
  const out: string[] = [];
  for (const tk of tokens) {
    let s = tk;
    if (QUERY_STOPWORDS.has(s)) continue;
    s = s.replace(/(했어|했지|하자는|했을까|한다는|하라고|한다면|했었어)$/, '');
    s = s.replace(verbish, '');
    if (s.length > 2) s = s.replace(particle, '');
    if (s.length < 2 || QUERY_STOPWORDS.has(s)) continue;
    if (/^(육성|강조|언급|발언|생각|입장|방향|정책|문제|관련|대책|방안|내용|의지|메시지|모습|과정|부분|분야|계획|추진|입장은|발언은|질문)$/.test(s)) continue;
    // 개념 사전의 표현 일부인 낱말(예: '이자 장사'의 '장사')은 이미 개념으로 처리됐다
    const inConcept = concepts.some((c) =>
      [...(c.exact || []), ...c.core.flatMap((x) => (Array.isArray(x) ? x : [x]))].some((t) => t.includes(s))
    );
    if (inConcept) continue;
    if (!out.includes(s)) out.push(s);
  }
  return out.slice(0, 6);
}

function detectOverviewGroup(q: string): QueryPlan['overviewGroup'] {
  if (/경제\s*정책|경제\s*분야|경제\s*관련/.test(q)) return 'economy';
  if (/사회\s*정책|복지\s*정책|민생\s*정책/.test(q)) return 'society';
  if (/외교\s*정책|외교\s*분야|외교·?안보/.test(q)) return 'diplomacy';
  if (/산업\s*정책|산업\s*분야/.test(q)) return 'industry';
  return undefined;
}

/** 후속 질문을 문맥이 드러나는 완결된 질문으로 다시 쓴다 */
function rewriteFollowUp(q: string, intent: AnswerIntent, topic: string): string {
  switch (intent) {
    case 'implementation':
      return `${topic} 관련 정책은 실제로 시행됐나요?`;
    case 'recent':
      return `${topic}에 대해 최근에는 뭐라고 했나요?`;
    case 'change':
      return `${topic} 관련 발언은 이전과 달라졌나요?`;
    case 'numeric':
      return `${topic} 관련 구체적인 수치는?`;
    case 'directive':
      return `${topic}와 관련해 어떤 지시를 했나요?`;
    default:
      if (/원문|전문|출처|근거/.test(q)) return `${topic} 관련 발언 원문을 보여주세요`;
      return `${topic} — ${q}`;
  }
}

/** 질문에 그대로 들어 있는 개념 핵심 표현 중 가장 긴 것 */
export function focusTermsOf(raw: string, concepts: Concept[]): Record<string, string> {
  const q = policyText(raw).replace(/\s/g, '');
  const out: Record<string, string> = {};
  for (const c of concepts) {
    const cands = [...(c.exact || []), ...c.core.filter((x): x is string => typeof x === 'string')]
      .filter((t) => t.replace(/\s/g, '').length >= 2 && q.includes(t.replace(/\s/g, '')))
      .sort((a, b) => b.replace(/\s/g, '').length - a.replace(/\s/g, '').length);
    if (cands.length) out[c.id] = cands[0];
  }
  return out;
}

export function planQuery(rawQuery: string, maxDate: string, prev?: ConversationContextState | null): QueryPlan {
  const raw = rawQuery.trim().replace(/\s+/g, ' ');
  const request = sourceRequest(raw);
  const record = recordRequest(raw);
  let searchSource = request.source;
  let q = request.text;
  let concepts = detectConcepts(q);
  let orgs = detectOrgs(q);
  let events = EVENT_PATTERNS.filter((e) => e.query.test(q));
  let date = detectDateRange(q, maxDate);
  let residual = extractResidualTerms(q, concepts, orgs);
  let usedContext = false;
  const wantsPast = RE_PAST.test(raw) && !/변화|달라|비교|차이|대비|전과/.test(raw);
  const temporalOnly = wantsPast || !!date.from;
  const filterOnly = !!searchSource || !!record || events.length > 0 || /^(?:그\s*중|제일|가장\s*최근|월별|그\s*얘기|그\s*이야기)/.test(raw);

  // 후속 질문: 짧고, 지시어로 시작하거나 후속 표현뿐이며, 새 주제가 없을 때만 직전 문맥을 쓴다
  const shortQ = raw.replace(/\s/g, '').length <= 28;
  const interpret=isInterpretationFollowup(raw);
  const looksFollowUp = interpret || RE_FOLLOWUP_START.test(raw) || RE_FOLLOWUP_ONLY.test(raw) || temporalOnly || filterOnly;
  const noNewTopic = concepts.length === 0 && orgs.length === 0 && (interpret || residual.length === 0 || (!temporalOnly && RE_FOLLOWUP_ONLY.test(raw) && residual.length === 1 && /^(?:시행|이행|상황|근거|추진|시점|언제|출처|전문|진행|실적|결과|성과|됐어|맥락|과거|차이|변경|달라|비교|보여|정책|의미|바뀌|달라졌|차이점|법안|어떻)/.test(residual[0])));
  if (prev && shortQ && looksFollowUp && noNewTopic && (prev.conceptIds.length > 0 || prev.terms.length > 0 || prev.orgs.length > 0)) {
    usedContext = true;
    concepts = CONCEPTS.filter((c) => prev.conceptIds.includes(c.id));
    orgs = ORG_ALIASES.filter((o) => prev.orgs.includes(o.org));
    residual = prev.terms.slice();
    if (!date.from && prev.dateFrom && !wantsPast && !/최근|요즘|이전|예전|과거|달라|변화/.test(raw)) {
      date = { from: prev.dateFrom, to: prev.dateTo };
    }
    if (!searchSource && !/전체\s*출처|모든\s*출처|뉴스도\s*포함/.test(raw)) searchSource = prev.searchSource;
    if (!events.length && prev.eventLabels?.length) events = EVENT_PATTERNS.filter(e => prev.eventLabels?.includes(e.label));
  }

  const needsTopic = !concepts.length && !orgs.length && !residual.length && !events.length &&
    (wantsPast || (!!record && !date.from && !searchSource) || (!date.from && !searchSource && !/주요|전체|정책|전반|지시|국정|취임|요약|정리|최신/.test(raw)));
  if (wantsPast && !date.from && !date.to && !needsTopic) {
    const prior = usedContext && prev?.historicalCutoff;
    const to = prior && prev?.oldestEvidenceDate ? dateMinus(prev.oldestEvidenceDate, 1) : dateMinus(maxDate, 30);
    date = { from: '2025-06-04', to, label: `취임 이후 ~ ${to}` };
  }
  const hasEventOrDate = events.length > 0 || !!date.from;
  let intent = classifyIntent(raw, hasEventOrDate);
  if (wantsPast && intent === 'change') intent = hasEventOrDate ? 'specific_time' : 'direct_quote';
  if (usedContext && intent === 'direct_quote' && /원문|전문|자세히/.test(raw)) intent = 'direct_quote';
  const overviewGroup = concepts.length === 0 ? detectOverviewGroup(raw) : undefined;
  if (overviewGroup && /가장|많이|자주|주로|주요|어떤/.test(raw)) intent = 'overview';
  if (concepts.length >= 2 && /(와|과|및|그리고)\s/.test(raw) && /비교|차이|다른/.test(raw)) intent = 'compare';

  // 문자 그대로 찾을 구절 (따옴표 안 표현 또는 개념 사전의 exact)
  const phrases: string[] = [];
  const quoted = raw.match(/[“"'‘]([^”"'’]{2,20})[”"'’]/);
  if (quoted) phrases.push(quoted[1]);
  else if (usedContext && prev?.phrases?.length) phrases.push(...prev.phrases);
  const focus = usedContext && prev ? prev.focusTerms ?? focusTermsOf(prev.resolvedQuery, concepts) : focusTermsOf(raw, concepts);
  const constraints: string[][] = phrases.map(p => [p]);
  let subject: string | undefined;
  const content = usedContext ? prev?.resolvedQuery || '' : q;
  if (/수능/.test(content)) {
    constraints.push(['수능']);
    subject = '수능';
    if (/수능\s*(?:보는|치는|치르는)\s*학생|수험생/.test(content)) {
      constraints.push(['수험생', '수험', '응시생']);
      subject = '수능 수험생';
    }
  }
  if (/전세\s*사기/.test(content)) {
    constraints.push(['전세사기', '전세 사기']);
    if (/피해자/.test(content)) constraints.push(['피해자']);
    subject = /피해자/.test(content) ? '전세사기 피해자' : '전세사기';
  }
  if (/청년/.test(content) && /월세/.test(content) && !/비교|차이/.test(content)) {
    constraints.push(['청년'], ['월세']);
    subject = '청년 월세';
  }
  const rate = content.match(/(기준\s*)?금리(?:를|가)?\s*(인하|인상|동결)/);
  if (rate) {
    // 문단의 다른 문장에 나오는 임금·요금 인상 등을 금리 변동으로 인용하지 않는다.
    const [, baseRate, direction] = rate;
    // 두 글자 검색어는 인용할 때 왼쪽 경계를 검사하므로 복합어도 명시한다.
    constraints.push(baseRate ? ['기준금리', '기준 금리'] : ['금리', '기준금리', '대출금리', '예금금리', '시장금리', '가산금리', '고금리', '저금리'], [direction]);
    subject = (baseRate ? '기준금리 ' : '금리 ') + direction;
  }
  if (phrases.length) subject = phrases.join(' · ');

  let resolved = raw;
  if (usedContext) {
    const topic = subject || (concepts.length ? concepts.map((c) => c.label).join('·') : residual.join(' ') || prev?.topicLabel || '');
    resolved = wantsPast || temporalOnly || filterOnly ? `${topic} — ${raw}` : rewriteFollowUp(raw, intent, topic);
    if (date.from && date.to && !detectDateRange(raw, maxDate).from) resolved = date.from + '~' + date.to + ' ' + resolved;
    if (searchSource && !request.source) resolved = SOURCE_LABEL[searchSource] + '만 ' + resolved;
  }

  return {
    raw,
    resolved,
    intent,
    usedContext,
    concepts,
    orgs,
    events,
    dateFrom: date.from,
    dateTo: date.to,
    timeLabel: date.label,
    residualTerms: residual,
    phrases,
    overviewGroup,
    wantsOriginal: /원문|전문/.test(raw),
    wantsRecent: /최근|요즘|근래|최신|요새/.test(raw),
    focusTerms: focus,
    searchSource, record, constraints, subject, dateError: date.error,
    wantsPast,
    needsTopic,
    excludeEvidenceIds: wantsPast && usedContext && prev ? prev.evidenceIds : undefined,
  };
}

/** Open-ended topic questions describe the current record unless a historical scope or exact quotation is requested. */
export function prefersLatest(plan: QueryPlan): boolean {
  return !plan.wantsPast && !plan.dateFrom && !plan.dateTo && plan.phrases.length === 0 && !plan.wantsOriginal &&
    (plan.intent === 'direct_quote' || plan.intent === 'stance' || plan.intent === 'recent');
}

/** Display chronological evidence independently of relevance ranking; comparisons retain their own structure. */
export function displayNewestFirst(plan: QueryPlan): boolean {
  return !['change', 'compare', 'implementation'].includes(plan.intent) && !(plan.intent === 'overview' && !!plan.overviewGroup && !plan.concepts.length);
}
