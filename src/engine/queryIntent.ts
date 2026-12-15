/**
 * 질문 의도 분석 · 핵심 개념 추출 · 후속 질문 문맥 확장
 */
import { CONCEPTS, Concept, EVENT_PATTERNS, ORG_ALIASES, QUERY_STOPWORDS } from './conceptLexicon';
import type { AnswerIntent, ConversationContextState } from './types';
import { isInterpretationFollowup } from './metricFollowup';
import { policyText } from './policyTerms';

export interface QueryPlan {
  raw: string;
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

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function lastDay(y: number, m: number) {
  return new Date(y, m, 0).getDate();
}

/** 날짜 조건 추출 (기준일은 자료의 최신 날짜) */
export function detectDateRange(q: string, maxDate: string): { from?: string; to?: string; label?: string } {
  const maxY = Number(maxDate.slice(0, 4));
  const maxM = Number(maxDate.slice(5, 7));
  const rolling = q.match(/최근\s*(\d{1,3})\s*(일|개월|주)/);
  if (rolling) {
    const n=Math.max(1,Math.min(730,Number(rolling[1])*(rolling[2]==='개월'?30:rolling[2]==='주'?7:1)));
    return {from:dateMinus(maxDate,n-1),to:maxDate,label:'최근 '+n+'일 (자료 기준)'};
  }
  let m = q.match(/(20\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (m) {
    const d = `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`;
    return { from: d, to: d, label: `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일` };
  }
  m = q.match(/(20\d{2})\s*년\s*(\d{1,2})\s*월/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    return { from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${lastDay(y, mo)}`, label: `${y}년 ${mo}월` };
  }
  m = q.match(/(?:^|[^\d])(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (m) {
    const mo = Number(m[1]);
    const y = mo <= maxM ? maxY : maxY - 1;
    const d = `${y}-${pad(mo)}-${pad(Number(m[2]))}`;
    return { from: d, to: d, label: `${y}년 ${mo}월 ${Number(m[2])}일` };
  }
  m = q.match(/(?:^|[^\d])(\d{1,2})\s*월(?!\s*\d)/);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) {
    const mo = Number(m[1]);
    const y = mo <= maxM ? maxY : maxY - 1;
    return { from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${lastDay(y, mo)}`, label: `${y}년 ${mo}월` };
  }
  m = q.match(/(20\d{2})\s*년/);
  if (m) return { from: `${m[1]}-01-01`, to: `${m[1]}-12-31`, label: `${m[1]}년` };
  if (/올해|금년/.test(q)) return { from: `${maxY}-01-01`, to: maxDate, label: `${maxY}년` };
  if (/작년|지난해/.test(q)) return { from: `${maxY - 1}-01-01`, to: `${maxY - 1}-12-31`, label: `${maxY - 1}년` };
  if (/지난\s*달|지난달/.test(q)) {
    const y = maxM === 1 ? maxY - 1 : maxY;
    const mo = maxM === 1 ? 12 : maxM - 1;
    return { from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${lastDay(y, mo)}`, label: `${y}년 ${mo}월` };
  }
  if (/이번\s*달|이달/.test(q)) return { from: `${maxY}-${pad(maxM)}-01`, to: maxDate, label: `${maxY}년 ${maxM}월` };
  if (/취임\s*(초|직후|초기)|정부\s*출범\s*(초|직후)|초기/.test(q)) return { from: '2025-06-04', to: '2025-09-30', label: '취임 초기(2025년 6~9월)' };
  if (/취임사|취임\s*연설/.test(q)) return { from: '2025-06-04', to: '2025-06-04', label: '2025년 6월 4일 취임사' };
  return {};
}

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
  rest = rest.replace(/최근\s*\d{1,3}\s*(?:일|개월|주)/g,' ');
  rest = rest.replace(/(20\d{2})\s*년|\d{1,2}\s*월|\d{1,2}\s*일|올해|작년|지난해|지난\s*달|이번\s*달/g, ' ');
  const tokens = rest
    .replace(/[?.,!'"“”‘’()[\]<>·…~:;/]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const particle =
    /(으로부터|에게서|에서는|에서도|에서|으로는|으로|로는|이라는|라는|이란|에게|한테|께서|까지|부터|처럼|보다|이나|에는|에도|과의|와의|들의|들은|들이|들을|에|의|을|를|은|는|이|가|과|와|도|만|로)$/;
  const verbish = /(했나요|했는지|했어요|합니까|하나요|인가요|인지|일까요|됐나요|되었나요|있나요|없나요|했던|하는|하던|했고|하고|하며|해서|하기|하려|할|한|된|되는|됐|했|하라|하자|해야|하겠|겠다|이다|입니다|이었|였)$/;
  const out: string[] = [];
  for (const tk of tokens) {
    let s = tk;
    if (QUERY_STOPWORDS.has(s)) continue;
    s = s.replace(verbish, '');
    s = s.replace(particle, '');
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
  let q = raw;
  let concepts = detectConcepts(q);
  let orgs = detectOrgs(q);
  let events = EVENT_PATTERNS.filter((e) => e.query.test(q));
  let date = detectDateRange(q, maxDate);
  let residual = extractResidualTerms(q, concepts, orgs);
  let usedContext = false;
  const wantsPast = RE_PAST.test(raw) && !/변화|달라|비교|차이|대비|전과/.test(raw);
  const temporalOnly = wantsPast || !!date.from;

  // 후속 질문: 짧고, 지시어로 시작하거나 후속 표현뿐이며, 새 주제가 없을 때만 직전 문맥을 쓴다
  const shortQ = raw.replace(/\s/g, '').length <= 28;
  const interpret=isInterpretationFollowup(raw);
  const looksFollowUp = interpret || RE_FOLLOWUP_START.test(raw) || RE_FOLLOWUP_ONLY.test(raw) || temporalOnly;
  const noNewTopic = concepts.length === 0 && orgs.length === 0 && (interpret || (temporalOnly ? residual.length === 0 : residual.filter((t) => t.length >= 2).length <= 1));
  if (prev && shortQ && looksFollowUp && noNewTopic && (prev.conceptIds.length > 0 || prev.terms.length > 0 || prev.orgs.length > 0)) {
    usedContext = true;
    concepts = CONCEPTS.filter((c) => prev.conceptIds.includes(c.id));
    orgs = ORG_ALIASES.filter((o) => prev.orgs.includes(o.org));
    residual = prev.terms.slice();
    if (!date.from && prev.dateFrom && !wantsPast && !/최근|요즘|이전|예전|과거|달라|변화/.test(raw)) {
      date = { from: prev.dateFrom, to: prev.dateTo };
    }
    if (events.length === 0) events = [];
  }

  const needsTopic = wantsPast && !concepts.length && !orgs.length && !residual.length && !events.length;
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

  let resolved = raw;
  if (usedContext) {
    const topic = concepts.length ? concepts.map((c) => c.label).join('·') : residual.join(' ') || prev?.topicLabel || '';
    resolved = wantsPast || temporalOnly ? `${topic} — ${raw}` : rewriteFollowUp(raw, intent, topic);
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
    focusTerms: usedContext && prev ? (wantsPast || temporalOnly ? focusTermsOf(prev.resolvedQuery, concepts) : {}) : focusTermsOf(raw, concepts),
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
