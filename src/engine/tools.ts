/**
 * 검증된 분석 도구 실행기
 *
 * AI가 만든 AnalysisPlan을 받아 기존 검색 엔진(발언자 검증·관련성 평가·교차 출처 중복 병합)으로만 실행한다.
 * 모든 건수·최댓값·최솟값·순위·증감은 여기서 계산한다. AI는 이 결과를 해석만 한다.
 */
import { CONCEPTS, ORG_ALIASES, type Concept } from './conceptLexicon';
import { COUNTRY_TERMS } from './countryQuery';
import { pickDisplaySentences } from './evidenceFilter';
import { buildSegments } from './eventBuilder';
import { couponFocusPattern, couponTerms, focusAliases, isCouponFocus } from './comparisonContext';
import { formatDateKo, hasTerm } from './normalize';
import { detectConcepts, planQuery, type QueryPlan } from './queryIntent';
import { scoreEvidence, type EngineIndex } from './resultReranker';
import { ATTRIBUTION_LABEL, KIND_LABEL } from './speakerValidator';
import type { AnalysisPlan, AnalysisState } from './analysisPlan';
import type { AnswerBlock, CitationRef, ComposedAnswer, ConversationContextState, ValidatedEvidence } from './types';

interface Hit {
  e: ValidatedEvidence;
  text: string;
  quotable: boolean;
  seg: string;
  score: number;
}

export interface ToolResult {
  blocks: AnswerBlock[];
  /** 화면에 원문으로 보일 대표 발언 (3~5개) */
  shown: CitationRef[];
  /** AI 해석에 전달할 근거 (최대 24개, shown 포함) */
  evidence: CitationRef[];
  /** AI에게 전달할 계산 결과 (변경 금지) */
  metrics: Record<string, unknown>[];
  facts: Record<string, unknown>;
  topicLabel: string;
  noEvidence: boolean;
  followUps: string[];
}

const para = (text: string): AnswerBlock => ({ type: 'paragraph', segments: [{ t: 'text', text }] });
const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const months = (from: string, to: string) => {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const end = to.slice(0, 7);
  for (;;) {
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
};

const GROUPS: [RegExp, Concept['group']][] = [
  [/경제|금융|부동산/, 'economy'],
  [/사회|복지|민생|노동|교육/, 'society'],
  [/외교|안보|국방|통상/, 'diplomacy'],
  [/산업|기술|AI|에너지/, 'industry'],
  [/국정|행정|사법|안전/, 'governance'],
];

// A named program has its own evidence pool. Keep it out of broad topic rankings.
const couponConcept: Concept = {
  id: 'livelihood_coupon', label: '민생회복 소비쿠폰', category: '경제',
  triggers: couponFocusPattern, core: couponTerms,
};

export function createTools(index: EngineIndex) {
  let seg: Map<string, string> | undefined;
  const segOf = (id: string) => (seg ??= buildSegments(index.evidence).segmentOf).get(id) || id;
  const memo = new Map<string, Hit[]>();

  const cite = (h: Hit, n: number): CitationRef => ({
    n,
    evidenceId: h.e.id,
    docId: h.e.docId,
    date: h.e.date,
    kindLabel: KIND_LABEL[h.e.kind],
    attributionLabel: ATTRIBUTION_LABEL[h.e.attribution],
    venue: h.e.venue,
    title: h.e.p.title,
    url: h.e.p.url,
    sourceOrg: h.e.p.src,
    excerpt: h.text,
    quotable: h.quotable,
    alsoIn: [],
  });

  const sourceOk = (e: ValidatedEvidence, s: AnalysisPlan['sources']) =>
    s === 'all' || (s === 'official' ? e.kind !== 'news' : e.attribution === 'direct' || e.attribution === 'sns_own');

  /** 세부 주제 표현: 별칭 + (개념 사전에 있으면) 그 개념의 핵심 표현 */
  const focusTerms = (focus: string, topic = '', aliases:string[] = []): string[] => {
    if (!focus) return [];
    // 세부 주제가 상위 주제와 다른 개념일 때만 그 개념의 핵심 표현을 보탠다 (같은 개념이면 너무 넓어진다)
    const topicIds = new Set(detectConcepts(topic).map((x) => x.id));
    const c = detectConcepts(focus).find((x) => !topicIds.has(x.id));
    const extra = c ? c.core.filter((t): t is string => typeof t === 'string' && t.length >= 2) : [];
    return [...new Set([...focusAliases(focus), ...extra, ...aliases])];
  };

  /** 주제(+세부 주제)·기간·출처 조건의 중복 제거된 발언 목록 */
  const hits = (topic: string, focus: string, from: string, to: string, sources: AnalysisPlan['sources'], concepts?: Concept[], aliases:string[] = []): Hit[] => {
    const key = [topic, focus, from, to, sources, concepts?.map((c) => c.id).join(',') || '',...aliases].join('|');
    const cached = memo.get(key);
    if (cached) return cached;
    const base = planQuery(topic || focus, index.maxDate, null);
    // Fiscal keywords miss implementation reports, while livelihood keywords include
    // unrelated markets and small businesses. Never widen a named program with AI aliases.
    const coupon = isCouponFocus(focus || topic);
    const programScope = coupon && (!focus || !topic || isCouponFocus(topic) ||
      base.concepts.some(c => c.id === 'fiscal' || c.id === 'livelihood'));
    const p: QueryPlan = {
      ...base,
      concepts: concepts ?? (programScope ? [couponConcept] : base.concepts),
      dateFrom: from || index.minDate,
      dateTo: to || index.maxDate,
      intent: 'direct_quote',
      wantsRecent: false,
      wantsPast: false,
      needsTopic: false,
      excludeEvidenceIds: undefined,
      // 주제가 개념 사전으로 확인되면 모든 도구가 같은 기준(개념의 핵심 표현)으로 센다.
      // 세부 주제는 focus에서 따로 거른다 (도구마다 집계가 달라지지 않게)
      focusTerms: concepts || base.concepts.length ? {} : base.focusTerms,
      residualTerms: concepts || base.concepts.length ? [] : base.residualTerms,
      events: [],
    };
    const fterms = coupon ? couponTerms : focusTerms(focus, topic, aliases);
    const matches=(sentence:string,t:string)=>t.split('+').every(part=>hasTerm(sentence,part)|| (part.replace(/\s/g,'').length>=3&&sentence.replace(/\s/g,'').includes(part.replace(/\s/g,''))));
    const out: Hit[] = [];
    const seen = new Set<string>();
    if (p.concepts.length || p.residualTerms.length || p.orgs.length) {
      for (const s of scoreEvidence(index, p)) {
        if (!sourceOk(s.ev, sources)) continue;
        const d = pickDisplaySentences(s.ev, fterms.length ? fterms : s.matchedTerms);
        if (!d.sentences.length) continue;
        if (fterms.length && !d.sentences.some((x) => fterms.some((t) => matches(x,t)))) continue;
        const id = segOf(s.ev.id);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ e: s.ev, text: d.sentences.join('\n'), quotable: d.quotable, seg: id, score: s.final });
      }
    }
    // Unknown subjects use the same union of literal alternatives in every period, never a broad concept fallback.
    // Registered broad subjects retain their canonical counting definition across tools.
    if(!focus&&!p.concepts.length&&!p.orgs.length&&aliases.length){
      for(const e of index.evidence){
        if(e.date<(from||index.minDate)||e.date>(to||index.maxDate)||!sourceOk(e,sources))continue;
        const d=pickDisplaySentences(e,aliases);
        if(!d.sentences.length||!d.sentences.some(s=>aliases.some(t=>matches(s,t))))continue;
        const id=segOf(e.id);if(seen.has(id))continue;seen.add(id);
        out.push({e,text:d.sentences.join('\n'),quotable:d.quotable,seg:id,score:d.sentences.reduce((n,s)=>n+aliases.filter(t=>matches(s,t)).length,0)});
      }
      out.sort((a,b)=>b.score-a.score||b.e.date.localeCompare(a.e.date));
    }
    if(memo.size>=256)memo.delete(memo.keys().next().value!);
    memo.set(key, out);
    return out;
  };

  /** 이름만으로 세는 대상(국가·기관·인물) */
  const entityHits = (name: string, from: string, to: string, sources: AnalysisPlan['sources'], within?: Set<string>): Hit[] => {
    const terms = COUNTRY_TERMS[name] || ORG_ALIASES.find((o) => o.org === name || o.aliases.includes(name))?.aliases || [name];
    const key = ['E', name, from, to, sources, within ? within.size : 0].join('|');
    const cached = memo.get(key);
    if (cached && !within) return cached;
    const out: Hit[] = [];
    const seen = new Set<string>();
    for (const e of index.evidence) {
      if (e.date < (from || index.minDate) || e.date > (to || index.maxDate)) continue;
      if (!sourceOk(e, sources)) continue;
      if (!terms.some((t) => e.searchText.includes(t))) continue;
      const d = pickDisplaySentences(e, terms);
      if (!d.sentences.length) continue;
      const id = segOf(e.id);
      if (seen.has(id) || (within && !within.has(id))) continue;
      seen.add(id);
      out.push({ e, text: d.sentences.join('\n'), quotable: d.quotable, seg: id, score: 0 });
    }
    if (!within) memo.set(key, out);
    return out;
  };

  /** 내용 없이 '이같이 말했다'로 끝나는 보도 문장은 근거로 쓰지 않는다 */
  const vacuous = (h: Hit) => !h.quotable && /(?:이같이|이렇게|이처럼)\s*(?:말|밝|언급|적|강조|설명|전)/.test(h.text) && !/[“"]/.test(h.text);
  // Reporter narration of a physical gesture or joke is not policy evidence simply
  // because it contains "on a question about X". Counts retain their existing definition.
  const offTopicAside = (h: Hit) => !h.quotable &&
    /(?:질문|답변|답하다|답하던|설명하다).{0,100}(?:바라보|웃음|농담|신발|등산화|밑창|박수)/.test(h.text) &&
    /(?:웃음|농담|신발|등산화|밑창|박수)/.test(h.text) &&
    !/(?:공급|규제|세제|지원|대책|시행|발표|지시|매입|정책을|법률|금리)/.test(h.text);
  /** 근거 고르기: 최근·과거·높은 관련성을 고루, 문서당 2개까지 */
  const pickEvidence = (pools: { hits: Hit[]; n: number }[], cap = 24): Hit[] => {
    const chosen: Hit[] = [];
    const used = new Set<string>();
    const docs = new Map<string, number>();
    for (const { hits: pool, n } of pools) {
      let c = 0;
      for (const h of pool) {
        if (c >= n || chosen.length >= cap) break;
        if (used.has(h.seg) || (docs.get(h.e.docId) || 0) >= 2 || vacuous(h) || offTopicAside(h)) continue;
        used.add(h.seg);
        docs.set(h.e.docId, (docs.get(h.e.docId) || 0) + 1);
        chosen.push(h);
        c++;
      }
    }
    return chosen;
  };
  const byDateDesc = (a: Hit, b: Hit) => b.e.date.localeCompare(a.e.date);
  const byScore = (a: Hit, b: Hit) => b.score - a.score;

  const finish = (r: Omit<ToolResult, 'shown' | 'evidence'>, ev: Hit[], shownN: number, chrono = false, windows:{from:string;to:string}[]=[]): ToolResult => {
    const evidence = ev.map((h, i) => cite(h, i + 1));
    const selected:CitationRef[]=[];const add=(c:CitationRef|undefined)=>{if(c&&!selected.some(x=>x.n===c.n)&&selected.length<shownN)selected.push(c);};
    for(let round=0;round<2;round++)for(const w of windows)add(evidence.filter(c=>c.date>=w.from&&c.date<=w.to)[round]);
    for(const c of evidence)add(c);
    const shown = selected.sort((a, b) => (chrono ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
    return { ...r, shown, evidence };
  };

  const topicName = (plan: AnalysisPlan) => [plan.topic, plan.focus].filter(Boolean).join(' · ') || plan.entities.join('·');

  function execute(plan: AnalysisPlan, prev?: AnalysisState | null): ToolResult {
    const from = plan.from || index.minDate;
    const to = plan.to || index.maxDate;
    const label = topicName(plan);
    const range = `${formatDateKo(from)}~${formatDateKo(to)}`;
    const expanded=!!plan.aliases?.length&&(!!plan.focus||(!detectConcepts(plan.topic).length&&!ORG_ALIASES.some(o=>o.org===plan.topic||o.aliases.includes(plan.topic))));
    const note = '발언자 검증 후 같은 발언을 전한 여러 출처를 하나로 묶은 발언 단위 집계입니다.'+(expanded?' 검색 후보 표현: '+plan.aliases!.join('·')+'. 실제 문장 일치로 확인하며 완전한 의미 검색은 아닙니다.':'');

    switch (plan.operation) {
      case 'trend': {
        const hs = hits(plan.topic, plan.focus, from, to, plan.sources, undefined, plan.aliases);
        if (!hs.length) return empty(label, `${range} ${label} 관련 발언을 찾지 못했습니다.`);
        const counts = months(from, to).map((m) => ({ m, n: hs.filter((h) => h.e.date.startsWith(m)).length }));
        const peak = counts.reduce((a, b) => (b.n > a.n ? b : a));
        const low = counts.reduce((a, b) => (b.n < a.n ? b : a));
        const latest = counts[counts.length - 1];
        const facts = { total: hs.length, peakMonth: peak.m, peakCount: peak.n, lowMonth: low.m, lowCount: low.n, latestMonth: latest.m, latestCount: latest.n, months: counts };
        const blocks: AnswerBlock[] = [
          para(`${range} ${label} 관련 발언은 ${hs.length}건이며, ${peak.m}에 ${peak.n}건으로 가장 많았습니다. 최신 집계는 ${latest.m} ${latest.n}건입니다.`),
          { type: 'chart', caption: `${label} 월별 발언 수`, unit: '건', points: counts.map((c) => ({ label: c.m, value: c.n, display: `${c.n}건` })), note },
        ];
        const ev = pickEvidence([
          { hits: hs.filter((h) => h.e.date.startsWith(peak.m)).sort(byScore), n: 7 },
          { hits: hs.filter((h) => h.e.date.startsWith(latest.m)).sort(byScore), n: 7 },
          { hits: [...hs].sort(byScore), n: 10 },
        ]);
        return finish({ blocks, metrics: [{ kind: 'monthly_trend', topic: label, analysisOnly: true, peakPeriod: peak.m, latestPeriod: latest.m, note: '빈도의 의미는 최다 월과 최신 월의 실제 발언을 비교해 무엇이 집중적으로 다뤄졌는지로 설명한다', ...facts }], facts, topicLabel: label, noEvidence: false, followUps: ['의미는?', '발언이 가장 많았던 달의 핵심 발언은?', '최근과 비교하면?'] }, ev, 4, true, [...new Set([peak.m,latest.m])].map(m=>({from:m+'-01',to:m+'-31'})));
      }
      case 'compare_periods': {
        const periods = plan.periods.length >= 2
          ? plan.periods
          : [
              { label: '취임 초기', from: index.minDate, to: shift(index.minDate, 118) },
              { label: '최근', from: shift(index.maxDate, -89), to: index.maxDate },
            ];
        const rows = periods.map((p) => ({ ...p, hs: hits(plan.topic, plan.focus, p.from, p.to, plan.sources, undefined, plan.aliases) }));
        if (rows.every((r) => !r.hs.length)) return empty(label, `비교 기간 모두에서 ${label} 관련 발언을 찾지 못했습니다. 검색 표현과 수집 범위의 한계일 수 있습니다.`);
        const facts = { periods: rows.map((r) => ({ label: r.label, from: r.from, to: r.to, count: r.hs.length, days: (Date.parse(r.to) - Date.parse(r.from)) / 86400000 + 1 })) };
        const blocks: AnswerBlock[] = [
          { type: 'table', caption: `${label} 기간별 발언 수`, columns: ['기간', '날짜', '발언 수'], rows: rows.map((r) => [r.label, `${r.from} ~ ${r.to}`, `${r.hs.length}건`]), note },
        ];
        for (const r of rows) if (!r.hs.length) blocks.push(para(`${r.label}(${r.from}~${r.to})에는 ${label} 관련 발언이 확인되지 않습니다.`));
        const ev = pickEvidence(rows.map((r) => ({ hits: [...r.hs].sort(byScore), n: Math.floor(22 / rows.length) })));
        return finish({ blocks, metrics: [{ kind: 'period_comparison', topic: label, ...facts }], facts, topicLabel: label, noEvidence: false, followUps: ['의미는?', '세부 주제로 좁히면?', '정책 수단은 어떻게 달라졌나?'] }, ev, 4, true, periods);
      }
      case 'compare_entities': {
        const within = plan.topic ? new Set(hits(plan.topic, plan.focus, from, to, plan.sources, undefined, plan.aliases).map((h) => h.seg)) : undefined;
        const rows = plan.entities.map((name) => ({ name, hs: entityHits(name, from, to, plan.sources, within) })).sort((a, b) => b.hs.length - a.hs.length);
        if (rows.every((r) => !r.hs.length)) return empty(label, `${range} ${plan.entities.join('·')} 언급을 찾지 못했습니다.`);
        const blocks: AnswerBlock[] = [];
        const top = rows[0];
        const tie = rows.filter((r) => r.hs.length === top.hs.length).length > 1;
        blocks.push(para(`${range} ${rows.map((r) => `${r.name} ${r.hs.length}건`).join(', ')}입니다. ${tie ? '최다 언급 대상이 같은 건수로 맞섭니다.' : `${top.name} 언급이 가장 많습니다.`}`));
        const facts: Record<string, unknown> = { entities: rows.map((r, i) => ({ rank: i + 1, name: r.name, count: r.hs.length })), from, to };
        if (plan.granularity === 'monthly') {
          const ms = months(from, to);
          const table = ms.map((m) => [m, ...rows.map((r) => `${r.hs.filter((h) => h.e.date.startsWith(m)).length}건`)]);
          facts.monthly = ms.map((m) => ({ month: m, ...Object.fromEntries(rows.map((r) => [r.name, r.hs.filter((h) => h.e.date.startsWith(m)).length])) }));
          blocks.push({ type: 'table', caption: '월별 언급 수', columns: ['월', ...rows.map((r) => r.name)], rows: table, note });
        } else {
          blocks.push({ type: 'table', caption: '언급 수 비교', columns: ['순위', '대상', '발언 수'], rows: rows.map((r, i) => [String(i + 1), r.name, `${r.hs.length}건`]), note });
        }
        const ev = pickEvidence(rows.map((r) => ({ hits: [...r.hs].sort(byDateDesc), n: Math.max(3, Math.floor(20 / rows.length)) })));
        return finish({ blocks, metrics: [{ kind: 'entity_comparison', ...facts }], facts, topicLabel: plan.entities.join('·'), noEvidence: false, followUps: ['월별로 보여줘', '의미는?', '최근 3개월은?'] }, ev, 4);
      }
      case 'rank_topics': {
        const group = GROUPS.find(([re]) => re.test(plan.topic))?.[1];
        const targets = CONCEPTS.filter((c) => !group || c.group === group);
        const rows = targets
          .map((c) => ({ c, hs: hits(c.label, plan.focus, from, to, plan.sources, [c]) }))
          .filter((r) => r.hs.length)
          .sort((a, b) => b.hs.length - a.hs.length)
          .slice(0, 8);
        if (!rows.length) return empty(label || '정책 주제', '해당 조건의 발언을 집계할 근거가 부족합니다.');
        const facts = { ranking: rows.map((r, i) => ({ rank: i + 1, id: r.c.id, label: r.c.label, count: r.hs.length })), from, to, group: group || 'all' };
        const blocks: AnswerBlock[] = [
          para(`${range} ${plan.topic || '전체'} 분야에서 발언이 가장 많은 주제는 ${rows[0].c.label}(${rows[0].hs.length}건)입니다.`),
          { type: 'table', caption: '정책 주제별 발언 수', columns: ['순위', '정책 주제', '발언 수'], rows: rows.map((r, i) => [String(i + 1), r.c.label, `${r.hs.length}건`]), note: `${note} 한 발언이 여러 주제에 포함될 수 있습니다.` },
        ];
        const ev = pickEvidence(rows.slice(0, 4).map((r) => ({ hits: [...r.hs].sort(byDateDesc), n: 4 })));
        return finish({ blocks, metrics: [{ kind: 'topic_ranking', ...facts }], facts, topicLabel: `${plan.topic || '전체'} 정책 순위`, noEvidence: false, followUps: ['좀 더 세분화해줘', `${rows[0].c.label}만 자세히 분석해줘`, '최근 3개월은?'] }, ev, 3);
      }
      case 'breakdown': {
        // 세분화 대상: 계획의 entities → 직전 순위 상위 주제 → 계획의 주제
        const prevRanking = (prev?.facts?.ranking as { label: string; id: string }[] | undefined) || [];
        const names = plan.entities.length ? plan.entities : prevRanking.length ? prevRanking.slice(0, 4).map((r) => r.label) : [plan.topic];
        const parents = names.map((n) => CONCEPTS.find((c) => c.label === n || c.id === n) || detectConcepts(n)[0]).filter((c): c is Concept => !!c);
        const uniq = [...new Map(parents.map((c) => [c.id, c])).values()].slice(0, 4);
        if (!uniq.length) return empty(label, '세분화할 주제를 확인하지 못했습니다. 주제를 함께 적어 주세요.');
        const rows: { parent: string; sub: string; hs: Hit[] }[] = [];
        const applied:{parent:string;label:string;terms:string[]}[]=[];let proposedParents=0;
        for (const c of uniq) {
          const parentHits = hits(c.label, '', from, to, plan.sources, [c]);
          const registered = c.facets?.length
            ? c.facets.map((f) => ({ label: f.label, terms: f.terms.map((t) => (Array.isArray(t) ? t : [t])) }))
            : c.core.filter((t): t is string => typeof t === 'string').slice(0, 10).map((t) => ({ label: t, terms: [[t]] }));
          const proposed=(plan.subtopics||[]).filter(s=>s.parent===c.id||s.parent===c.label||detectConcepts(s.parent).some(x=>x.id===c.id)).filter(s=>s.label!==c.label).map(s=>({label:s.label,terms:s.terms.map(t=>t.split('+'))}));
          const calc=(subs:typeof registered)=>subs.map(s=>({s,hs:parentHits.filter(h=>h.text.split('\n').some(line=>s.terms.some(parts=>parts.every(p=>hasTerm(line,p)))))})).filter(x=>x.hs.length>0);
          const proposedRows=calc(proposed);
          const used=proposedRows.length?proposedRows:calc(registered);
          if(proposedRows.length)proposedParents++;
          for(const {s,hs} of used){
            rows.push({parent:c.label,sub:s.label,hs});applied.push({parent:c.label,label:s.label,terms:s.terms.map(t=>t.join('+'))});
          }
        }
        if (!rows.length) return empty(label, '세부 주제로 나눌 발언을 찾지 못했습니다.');
        rows.sort((a, b) => (a.parent === b.parent ? b.hs.length - a.hs.length : 0));
        const facts = { breakdown: rows.map((r) => ({ parent: r.parent, subtopic: r.sub, count: r.hs.length })), classifications:applied, classificationMode:proposedParents===uniq.length?'ai_verified':proposedParents?'mixed':'registered', from, to };
        const blocks: AnswerBlock[] = [
          para(`${uniq.map((c) => c.label).join(', ')} 발언을 세부 주제별로 다시 집계했습니다.${proposedParents?' AI가 제안한 세부 분류의 표현을 실제 발언에서 확인했습니다.' : ' 등록된 세부 분류를 사용했습니다.'}${proposedParents>0&&proposedParents<uniq.length?' 일부는 등록 분류로 보완했습니다.':''}`),
          { type: 'table', caption: '세부 주제별 발언 수', columns: ['상위 주제', '세부 주제', '발언 수'], rows: rows.map((r) => [r.parent, r.sub, `${r.hs.length}건`]), note: `${note} 한 발언이 여러 세부 주제에 포함되거나 분류되지 않을 수 있습니다. AI 분류는 실제 문장 일치에 따른 집계이며 완전한 의미 분류가 아닙니다.` },
        ];
        const ev = pickEvidence(rows.slice(0, 8).map((r) => ({ hits: [...r.hs].sort(byDateDesc), n: 3 })));
        return finish({ blocks, metrics: [{ kind: 'topic_breakdown', ...facts }], facts, topicLabel: `${uniq.map((c) => c.label).join('·')} 세부 주제`, noEvidence: false, followUps: [`${uniq[0].label}만 자세히 분석해줘`, '최근 3개월은?', '의미는?'] }, ev, 3);
      }
      default: {
        // search: 관련 발언 (기간 내 최신·과거·관련성 상위를 고루)
        const hs = hits(plan.topic, plan.focus, from, to, plan.sources, undefined, plan.aliases);
        if (!hs.length) return empty(label, `${plan.from || plan.to ? `${range} ` : ''}${label} 관련 공개 발언을 찾지 못했습니다.`);
        const chrono = [...hs].sort((a, b) => a.e.date.localeCompare(b.e.date));
        const change = plan.goal === 'change';
        const cues=plan.evidenceTerms||[];
        const priority=(h:Hit)=>h.text.split('\n').reduce((n,s)=>Math.max(n,cues.filter(c=>c.split('+').every(k=>hasTerm(s,k))).length),0);
        const byPriority=(a:Hit,b:Hit)=>priority(b)-priority(a)||b.score-a.score||byDateDesc(a,b);
        const cut=shift(to,-89);const older=hs.filter(h=>h.e.date<cut);const recent=hs.filter(h=>h.e.date>=cut);
        // Show the proposal and the first payment instructions alongside later evidence.
        const milestones = isCouponFocus(plan.focus || plan.topic) ? [
          { hits: chrono.filter(h => /편성|예산안/.test(h.text)), n: 1 },
          { hits: chrono.filter(h => /집행|지급\s*(?:과정|계획|절차)/.test(h.text)), n: 1 },
          { hits: [chrono[0], chrono[chrono.length - 1]], n: 2 },
        ] : [];
        const ev = pickEvidence(
          [...milestones, ...(change
            ? [{ hits: [chrono[0], chrono[chrono.length - 1]], n: 2 }, { hits: chrono.slice(0, Math.ceil(chrono.length / 2)).sort(byScore), n: 8 }, { hits: chrono.slice(Math.ceil(chrono.length / 2)).sort(byScore), n: 8 }, { hits: [...hs].sort(byScore), n: 6 }]
            : plan.analysis ? [{hits:[...recent].sort(byPriority),n:6},{hits:[...older].sort(byPriority),n:5},{hits:[...hs].sort(byPriority),n:8},{hits:chrono,n:3}] : [{ hits: [...hs].sort(byDateDesc), n: 6 }, { hits: [...hs].sort(byScore), n: 10 }, { hits: chrono, n: 4 }])],
        );
        const facts = { total: hs.length, first: chrono[0].e.date, latest: chrono[chrono.length - 1].e.date, from, to };
        return finish({ blocks: [], metrics: [], facts, topicLabel: label, noEvidence: false, followUps: ['의미는?', '이전 발언과 달라진 점은?', '최근 3개월은?'] }, ev, change ? 5 : 4, change);
      }
    }

    function empty(topic: string, msg: string): ToolResult {
      return { blocks: [para(msg)], shown: [], evidence: [], metrics: [], facts: { total: 0 }, topicLabel: topic, noEvidence: true, followUps: [] };
    }
  }

  return { execute };
}

/** 도구 결과 → 화면 답변 (AI 해석 없이도 완결되는 형태) */
export function toolAnswer(question: string, plan: AnalysisPlan, r: ToolResult, prevCtx: ConversationContextState | null): ComposedAnswer {
  const blocks: AnswerBlock[] = [...r.blocks];
  if (r.shown.length) {
    if (blocks.length) blocks.push({ type: 'heading', text: '실제 발언' });
    for (const c of r.shown) {
      blocks.push({ type: c.quotable ? 'quotation' : 'report', text: c.excerpt, cite: c.n, meta: `${formatDateKo(c.date)} · ${c.kindLabel}${c.venue && c.venue !== c.kindLabel ? ` · ${c.venue}` : ''}` });
    }
  }
  const citations = r.evidence.filter((c) => r.shown.some((s) => s.n === c.n));
  const context: ConversationContextState = {
    ...(prevCtx || { conceptIds: [], terms: [], orgs: [], intent: 'direct_quote', evidenceIds: [] }),
    topicLabel: r.topicLabel,
    resolvedQuery: question,
    evidenceIds: citations.map((c) => c.evidenceId),
    dateFrom: plan.from || undefined,
    dateTo: plan.to || undefined,
    analysisState: { plan, facts: r.facts },
  };
  const a: ComposedAnswer = {
    query: question,
    resolvedQuery: question,
    intent: plan.goal === 'change' ? 'change' : 'direct_quote',
    usedContext: !!prevCtx?.analysisState,
    topicLabel: r.topicLabel,
    blocks,
    citations,
    followUps: r.followUps,
    noEvidence: r.noEvidence,
    exactMissing: false,
    context,
    analysisEvidence: r.evidence,
    toolMetrics: r.metrics,
    debug: { conceptIds: [], terms: [], candidates: r.evidence.length, selected: [] },
  };
  a.context.lastAnswer = { blocks, citations };
  return a;
}
