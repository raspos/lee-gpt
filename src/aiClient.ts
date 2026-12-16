import type { ComposedAnswer, ConversationContextState, AnswerBlock, PolicyRanking, PolicySubtopic, CitationRef } from './engine/types';
import { breakdownCandidates, validSubtopics } from './engine/policyBreakdown';
import { chartFacts, chartInterpretationSafe, isDirectFrequency, isInterpretationFollowup } from './engine/metricFollowup';
import { groundedText } from './engine/groundedAnalysis';
import { formatDateKo } from './engine/normalize';
import { validateSearchTerms } from './engine/analysisPlan';

// GitHub Pages remains free until an operator explicitly publishes a trusted API URL.
// The Render-hosted copy can use its own same-origin API without configuration.
// A failed config fetch must not disable AI for the remainder of the page session.
let endpointPromise: Promise<string|null>|undefined;
const endpoint=()=>endpointPromise??(endpointPromise=(async()=>{
  if(location.hostname.endsWith('.onrender.com')||location.hostname==='localhost')return '/api/ai';
  try{
    const r=await fetch('./ai-config.json',{cache:'no-cache',signal:AbortSignal.timeout(10000)});
    if(!r.ok)return null;
    const {endpoint}=await r.json();
    if(typeof endpoint!=='string'||!/^https:\/\/[a-z0-9-]+\.onrender\.com\/api\/ai$/.test(endpoint))return null;
    return endpoint;
  }catch{return null;}
})().then(url=>{if(!url)endpointPromise=undefined;return url;}));
let healthyAt=0;
let healthPromise:Promise<boolean>|undefined;
const HEALTH_FRESH_MS=10*60*1000;
const isHosted=()=>location.hostname.endsWith('.onrender.com')||location.hostname!=='localhost';
/** Render free instances can sleep. A single shared probe allows cold starts without spending AI tokens. */
export async function aiAvailable():Promise<boolean>{
  if(healthyAt&&Date.now()-healthyAt<HEALTH_FRESH_MS)return true;
  if(healthPromise)return healthPromise;
  healthPromise=(async()=>{
    const url=await endpoint();if(!url)return false;
    try{
      const r=await fetch(url+'/health',{cache:'no-store',signal:AbortSignal.timeout(90000)});
      if(!r.ok)return false;
      const enabled=(await r.json()).enabled===true;
      if(enabled)healthyAt=Date.now();
      return enabled;
    }catch{return false;}
  })().finally(()=>{healthPromise=undefined;});
  return healthPromise;
}
async function call(body:object):Promise<Record<string,unknown>|null>{
  // Recheck only after inactivity, including a first question after the server has gone to sleep.
  // localhost (and local test runners) do not need the Render wake-up probe.
  if(isHosted()&&!await aiAvailable())return null;
  const url=await endpoint();if(!url)return null;
  try{
    const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout('task' in body && body.task==='analyze'?45000:'task' in body && (body.task==='subtopics'||body.task==='plan_v2')?24000:10000)});
    if(!r.ok){if(r.status>=500)healthyAt=0;return null;}
    const data=await r.json();healthyAt=Date.now();return data&&typeof data==='object'?data:null;
  }catch{healthyAt=0;return null;}
}
export async function rewriteQuestion(query:string,prev:ConversationContextState|null):Promise<string|null>{
  const context=prev?{topic:prev.topicLabel,query:prev.resolvedQuery,terms:prev.terms.slice(0,12),countries:prev.countryQuery?.countries,from:prev.dateFrom,to:prev.dateTo,mode:prev.countryQuery?.mode,intent:prev.intent,comparison:prev.periodComparison,history:prev.aiHistory?.slice(-3)}:null;
  const r=await call({task:'plan',question:query,context});
  return typeof r?.query==='string'&&r.query.trim().length>0&&r.query.length<=300?r.query.trim():null;
}
/** Show verified source excerpts before interpretation. Never let the model generate quote text. */
export function evidenceFirst(a:ComposedAnswer,refs:ComposedAnswer['citations'],cited:Set<number>,analysis:AnswerBlock[],query:string):AnswerBlock[]{
 const tables=a.blocks.filter(b=>b.type==='table'||b.type==='chart');
 const citedRefs=refs.filter(c=>cited.has(c.n));
 const pool=citedRefs.length?citedRefs:refs;
 const chart=tables.find(b=>b.type==='chart');
 const chronological=[...pool].sort((x,y)=>x.date.localeCompare(y.date));
 const comparative=!!a.context.periodComparison||/달라|변화|바뀌|비교|시기별|전과/.test(query);
 const chosen:typeof pool=[];
 const add=(c:typeof pool[number]|undefined)=>{if(c&&!chosen.some(x=>x.n===c.n||x.excerpt===c.excerpt)&&chosen.length<5)chosen.push(c);};
 if(chart?.type==='chart'&&chart.points.length){const peak=chart.points.reduce((x,y)=>y.value>x.value?y:x);const latest=chart.points[chart.points.length-1];for(const month of new Set([peak.label,latest.label])){add(pool.find(c=>c.date.startsWith(month))||refs.find(c=>c.date.startsWith(month)));}}
 if(comparative){add(chronological[0]);add(chronological[chronological.length-1]);}
 for(const c of pool)add(c);
 const sorted=chosen.sort((x,y)=>comparative?x.date.localeCompare(y.date):y.date.localeCompare(x.date));
 const excerpts:AnswerBlock[]=sorted.map(c=>{
   const original=a.citations.find(x=>x.evidenceId===c.evidenceId&&x.excerpt===c.excerpt);
   const old=original&&a.blocks.find(b=>(b.type==='quotation'||b.type==='report')&&b.cite===original.n&&b.text===c.excerpt);
   const direct=c.quotable??(old?old.type==='quotation':/^(대통령 직접 발언|대통령이 직접 쓴 SNS 본문)$/.test(c.attributionLabel));
   return {type:direct?'quotation':'report',text:c.excerpt,cite:c.n,meta:c.date+' · '+c.kindLabel+(c.venue&&c.venue!==c.kindLabel?' · '+c.venue:'')};
 });
 const facts=tables.flatMap(b=>b.type==='chart'&&/월별/.test(b.caption)?[{type:'paragraph' as const,segments:[{t:'text' as const,text:chartFacts(b)}]}]:[]);
 return [...facts,...tables,...(excerpts.length?[{type:'heading' as const,text:'실제 발언'},...excerpts]:[]),{type:'heading',text:'AI 해석'},...analysis];
}
export async function addAiExplanation(query:string,a:ComposedAnswer,prev:ConversationContextState|null):Promise<ComposedAnswer>{
 const tables=a.blocks.filter(b=>b.type==='table'||b.type==='chart');const preserve=tables.length>0;
 const monthly=tables.some(b=>b.type==='chart'&&/월별/.test(b.caption));
 if(preserve&&isDirectFrequency(query)&&!a.context.periodComparison)return a;
 const refs=(preserve?a.citations:a.analysisEvidence?.length?a.analysisEvidence:a.citations).slice(0,24);
 if(!refs.length&&!preserve)return a;
 const evidence=refs.map(c=>({n:c.n,date:c.date,kind:c.kindLabel,attribution:c.attributionLabel,title:c.title,excerpt:c.excerpt.slice(0,650)}));
 const metrics=tables.map(b=>b.type==='table'?{columns:b.columns,rows:b.rows.slice(0,48),note:b.note}:b.type==='chart'?(/월별/.test(b.caption)&&b.points.length?{caption:b.caption,peakPeriod:b.points.reduce((x,y)=>y.value>x.value?y:x).label,latestPeriod:b.points[b.points.length-1].label,analysisOnly:true,note:b.note}:{caption:b.caption,points:b.points.slice(0,36),note:b.note}):null);
 const history=prev?.aiHistory?.slice(-3)||[];
 const r=await call({task:'analyze',question:query,topic:a.topicLabel,resolved:a.resolvedQuery,period:a.analysisPeriod,comparison:a.context.periodComparison,history,evidence,metrics});
 const fallback=()=>{const blocks:AnswerBlock[]=[{type:'uncertainty_notice',text:'AI 분석을 완료하지 못해 기존 검색 결과를 표시합니다.'},...a.blocks];return {...a,blocks,context:{...a.context,lastAnswer:{blocks,citations:a.citations}}};};
 if(!Array.isArray(r?.sections))return fallback();
 const valid=new Set(evidence.map(e=>e.n)),cited=new Set<number>(),texts:string[]=[];const blocks:AnswerBlock[]=[];
 for(const x of r.sections.slice(0,8)){if(!x||typeof x.heading!=='string'||typeof x.text!=='string'||!x.text.trim()||!Array.isArray(x.sources))continue;const ids=[...new Set<number>(x.sources.filter((n:unknown):n is number=>typeof n==='number'&&valid.has(n)))];const sources=evidence.filter(e=>ids.includes(e.n));const t=groundedText(x.text,sources);const heading=groundedText(x.heading,sources);if(!t||(!ids.length&&(!preserve||monthly))||(monthly&&!chartInterpretationSafe(heading+' '+t)))continue;ids.forEach(n=>cited.add(n));texts.push(t);if(heading.trim())blocks.push({type:'heading',text:heading.slice(0,70)});blocks.push({type:'paragraph',segments:[{t:'text',text:t.slice(0,1500)+' '},...ids.map(n=>({t:'cite' as const,n}))]});}
 if(!texts.length)return fallback();
 const ordered=evidenceFirst(a,refs,cited,blocks,query);
 const displayed=new Set(ordered.flatMap(b=>b.type==='quotation'||b.type==='report'?[b.cite]:[]));
 const citations=preserve?a.citations:refs.filter(c=>cited.has(c.n)||displayed.has(c.n));
 const followUps=[...new Set(['맥락은?','의미는?','이전 발언과 달라진 점은?',...(Array.isArray(r.followUps)?r.followUps.filter((x:unknown):x is string=>typeof x==='string'&&x.length<=60).slice(0,2):[])])];
 return {...a,noEvidence:false,blocks:ordered,citations,followUps,analysisEvidence:undefined,context:{...a.context,evidenceIds:citations.map(c=>c.evidenceId),aiHistory:[...history,{question:query,answer:texts.join('\n').slice(0,1800)}].slice(-3),lastAnswer:{blocks:ordered,citations}}};
}

export async function aiSubtopics(question:string,r:PolicyRanking):Promise<PolicySubtopic[]>{
  const result=await call({task:'subtopics',question,parents:breakdownCandidates(r)});
  return validSubtopics(result?.subtopics,r);
}

// ─────────────────────────────────────────────────────────────
// AI ON: 제한된 도구 호출 구조
//  1) plan_v2: AI가 질문·직전 분석 상태를 보고 구조화된 분석 계획을 만든다 (호출 1)
//  2) 데이터 엔진이 계획을 검증·실행한다 (검색·집계·중복 제거·숫자 계산은 모두 프로그램)
//  3) 근거가 없으면 한 번만 계획을 다시 받는다 (호출 2, 선택)
//  4) 해석이 필요한 계획이면 실제 발언·계산값을 주고 분석을 받는다 (호출 2~3)
//  질문당 최대 3회. 실패하면 짧게 알리고 검증된 검색·집계 결과를 보여준다.
// ─────────────────────────────────────────────────────────────
type Usage = { calls: number; inputTokens: number; outputTokens: number; cached: number };
const addUsage = (u: Usage, r: Record<string, unknown> | null) => {
  u.calls++;
  if (!r) return;
  const x = r.usage as { input?: number; output?: number; cached?: boolean } | undefined;
  u.inputTokens += Number(x?.input) || 0;
  u.outputTokens += Number(x?.output) || 0;
  if (x?.cached) u.cached++;
};

export async function planTools(
  question: string,
  prev: ConversationContextState | null,
  range: { min: string; max: string },
  usage: Usage,
  feedback = '',
): Promise<unknown | null> {
  const f=prev?.analysisState?.facts;
  // Keep the execution plan intact; avoid resending bulky arrays the planner does not need.
  const facts=f?Object.fromEntries(Object.entries(f).filter(([k])=>['total','peakMonth','peakCount','latestMonth','latestCount','lowMonth','lowCount','ranking','entities','periods','from','to','group','classificationMode','classifications','first','latest'].includes(k))):null;
  const previous = prev?.analysisState ? { plan: prev.analysisState.plan, facts, topic: prev.topicLabel } : prev ? { topic: prev.topicLabel, query: prev.resolvedQuery } : null;
  const body = { task: 'plan_v2', question, range, previous, feedback, history: prev?.aiHistory?.slice(-3) || [] };
  const r = await call(body);
  addUsage(usage, r);
  return r && typeof r.plan === 'object' ? r.plan : null;
}

/** 도구 결과(검증된 발언·계산값) 위에 AI 해석을 붙인다. 숫자·인용문은 AI가 만들지 않는다 */
export async function analyzeTools(question: string, a: ComposedAnswer, prev: ConversationContextState | null, usage: Usage, exec?: (plan:unknown)=>Promise<ComposedAnswer|null>): Promise<ComposedAnswer> {
  const plan = a.context.analysisState?.plan;
  const full=(a.analysisEvidence||a.citations);
  const complex=plan?.operation!=='search'||plan?.goal==='change'||plan?.goal==='implication';
  const cap=complex?24:12;
  let refs=[...new Map([...a.citations,...full].map(c=>[c.n,c])).values()].slice(0,cap);
  const pack=()=>refs.map((c) => ({ n: c.n, date: c.date, kind: c.kindLabel, attribution: c.attributionLabel, title: c.title, excerpt: c.excerpt.slice(0, 900) }));
  let evidence=pack();
  const metrics = (a.toolMetrics || []).map((m) => ({ ...m, computedByProgram: true }));
  if (!evidence.length && !metrics.length) return a;
  const history = prev?.aiHistory?.slice(-3) || [];
  const period = plan?.from || plan?.to ? { from: plan.from || '', to: plan.to || '', total: typeof a.context.analysisState?.facts.total==='number'?a.context.analysisState.facts.total:undefined } : undefined;
  const comparison = plan?.operation === 'compare_periods' && plan.periods.length >= 2
    ? { focus: plan.focus, earlyFrom: plan.periods[0].from, earlyTo: plan.periods[0].to, recentFrom: plan.periods[plan.periods.length - 1].from, recentTo: plan.periods[plan.periods.length - 1].to }
    : undefined;
  const payload={ task:'analyze',operation:plan?.operation,goal:plan?.goal,focus:plan?.focus,question,topic:a.topicLabel,resolved:a.resolvedQuery,period,comparison,history,metrics };
  let r=await call({...payload,evidence,allowResearch:!!exec&&!!plan&&plan.operation==='search'&&usage.calls===1});
  addUsage(usage,r);
  // One bounded, same-scope evidence search. The AI proposes priority phrases, not
  // new facts or widened time/source filters. Only re-analyze if new verified evidence exists.
  if(exec&&plan&&plan.operation==='search'&&usage.calls<3&&r&&Array.isArray(r.researchTerms)){
    const terms=validateSearchTerms(r.researchTerms,6);
    if(terms.length){
      const more=await exec({...plan,evidenceTerms:terms,analysis:true});
      const incoming=more?.analysisEvidence||more?.citations||[];
      const known=new Set(refs.map(c=>c.evidenceId));
      const fresh=incoming.filter(c=>!known.has(c.evidenceId)).slice(0,8);
      if(fresh.length){
        const original=refs;
        const next=Math.max(0,...refs.map(c=>c.n))+1;
        refs=[...refs,...fresh.map((c,i)=>({...c,n:next+i}))].slice(0,24);evidence=pack();
        const second=await call({...payload,evidence,allowResearch:false});
        addUsage(usage,second);
        if(Array.isArray(second?.sections)&&second.sections.length)r=second;
        else{refs=original;evidence=pack();}
      }
    }
  }
  if (!Array.isArray(r?.sections)) return withNotice(a, 'AI 해석을 완료하지 못해 검증된 검색·집계 결과만 표시합니다.');
  const valid = new Set(evidence.map((e) => e.n));
  const cited = new Set<number>();
  const analysis: AnswerBlock[] = [];
  const seen = new Set<string>();
  const texts: string[] = [];
  const hasTables = a.blocks.some((b) => b.type === 'table' || b.type === 'chart');
  for (const x of r.sections.slice(0, 8)) {
    if (!x || typeof x.text !== 'string' || !Array.isArray(x.sources)) continue;
    const ids = [...new Set<number>(x.sources.filter((n: unknown): n is number => typeof n === 'number' && valid.has(n)))];
    const sources = evidence.filter(e => ids.includes(e.n));
    const t = groundedText(x.text, sources, seen);
    if (!t || (!ids.length && (evidence.length>0||!hasTables))) continue;
    // 계산된 표가 있는 답변에서 AI가 건수·순위를 새로 쓰면 그 문단은 버린다
    if (hasTables && !chartInterpretationSafe((typeof x.heading==='string'?x.heading:'')+' '+t)) continue;
    ids.forEach((n) => cited.add(n));
    texts.push(t);
    const heading = typeof x.heading === 'string' ? groundedText(x.heading, sources).slice(0, 70) : '';
    if (heading && !/^(?:핵심 답변|AI 해석|정책s*수단의 의미|실제 발언|분석|해석)$/.test(heading)) analysis.push({ type: 'heading', text: heading });
    analysis.push({ type: 'paragraph', segments: [{ t: 'text', text: t.slice(0, 1500) + ' ' }, ...ids.map((n) => ({ t: 'cite' as const, n }))] });
  }
  if (!texts.length) return withNotice(a, 'AI 해석을 완료하지 못해 검증된 검색·집계 결과만 표시합니다.');
  // Lead with the first grounded answer. For statistical queries retain the calculated table first.
  // Only show substantive excerpts actually selected as evidence by the analyst.
  const eligible=refs.filter(c=>cited.has(c.n));
  const selected:CitationRef[]=[];
  const add=(c:CitationRef|undefined)=>{if(c&&!selected.some(x=>x.n===c.n||x.excerpt===c.excerpt)&&selected.length<4)selected.push(c);};
  if(plan?.operation==='compare_periods'){
    const periods=plan.periods.length?plan.periods:(a.context.analysisState?.facts.periods as {from:string;to:string}[]||[]);
    for(const p of periods)add(eligible.find(c=>c.date>=p.from&&c.date<=p.to));
  }
  const requested=Array.isArray(r.evidenceOrder)?r.evidenceOrder:[];
  for(const n of requested)add(eligible.find(c=>c.n===n));
  for(const n of cited)add(eligible.find(c=>c.n===n));
  const base=a.blocks.filter(b=>b.type!=='quotation'&&b.type!=='report'&&!(b.type==='heading'&&b.text==='실제 발언'));
  const firstParagraph=analysis.findIndex(b=>b.type==='paragraph');
  const lead=firstParagraph>=0?analysis[firstParagraph]:null;
  const detail=analysis.slice(firstParagraph+1);
  if (detail[0]?.type === 'heading') detail.shift();
  const quotes:AnswerBlock[]=selected.map(c=>({type:c.quotable?'quotation':'report',text:c.excerpt,cite:c.n,meta:formatDateKo(c.date)+' · '+c.kindLabel+(c.venue&&c.venue!==c.kindLabel?' · '+c.venue:'')}));
  const blocks:AnswerBlock[]=[...base,...(lead?[{type:'heading' as const,text:'핵심 답변'},lead]:[]),...(quotes.length?[{type:'heading' as const,text:'실제 발언'},...quotes]:[]),...(detail.length?[{type:'heading' as const,text:'AI 해석'},...detail]:[])];
  const citations=refs.filter(c=>cited.has(c.n));
  // Model evidence IDs refer to the larger retrieval pool. Number only the visible references.
  const ids = new Map<number,number>();
  const renumber = (n:number) => { if (!ids.has(n)) ids.set(n, ids.size + 1); return ids.get(n)!; };
  for (const block of blocks) {
    if (block.type === 'quotation' || block.type === 'report') block.cite = renumber(block.cite);
    const rows = block.type === 'paragraph' ? [block.segments] : block.type === 'bullet_list' ? block.items : [];
    for (const row of rows) for (const seg of row) if (seg.t === 'cite') seg.n = renumber(seg.n);
  }
  const visible = citations.map(c => ({ ...c, n: renumber(c.n) })).sort((a,b)=>a.n-b.n);
  const aiFollow = Array.isArray(r.followUps) ? r.followUps.filter((x: unknown): x is string => typeof x === 'string' && x.length <= 60) : [];
  const same = (x: string) => x.replace(/[\s?.!]/g, '') === question.replace(/[\s?.!]/g, '');
  const followUps = [...new Set([...aiFollow.slice(0, 2), ...a.followUps])].filter((x) => !same(x)).slice(0, 3);
  return {
    ...a,
    blocks,
    citations: visible,
    followUps,
    context: { ...a.context, evidenceIds: visible.map((c) => c.evidenceId), aiHistory: [...history, { question, answer: texts.join('\n').slice(0, 1800) }].slice(-3), lastAnswer: { blocks, citations: visible } },
  };
}

function withNotice(a: ComposedAnswer, text: string): ComposedAnswer {
  const blocks: AnswerBlock[] = [{ type: 'uncertainty_notice', text }, ...a.blocks];
  return { ...a, blocks, context: { ...a.context, lastAnswer: { blocks, citations: a.citations } } };
}

/** 사용자가 바꾸지 않은 조건은 유지: 같은 분석에서 기간·대상만 바꾼 후속 질문이면 직전의 해석 여부를 이어받는다 */
function inherit(raw: unknown, prev: ConversationContextState | null): unknown {
  const p = prev?.analysisState?.plan;
  if (!raw || typeof raw !== 'object' || !p) return raw;
  const x = raw as Record<string, unknown>;
  if (x.operation === p.operation && x.topic === p.topic && x.goal === 'show' && x.analysis === false && p.analysis) {
    return { ...x, analysis: true, goal: p.goal };
  }
  return raw;
}

/** A content question should not silently become a quote dump in AI ON. */
export function ensureAnalysisIntent(question:string,raw:unknown):unknown{
 if(!raw||typeof raw!=='object')return raw;
 const p=raw as Record<string,unknown>;
 if(p.operation!=='search')return p;
 const rawOnly=/(?:원문|전문|실제 발언|직접 발언|발언 목록|발언만|인용문만)/.test(question)&&!/(?:의미|왜|해석|분석|방향|비교|변화)/.test(question);
 if(rawOnly)return {...p,analysis:false,goal:'show'};
 return {...p,analysis:true,goal:p.goal==='show'?'meaning':p.goal};
}

/** AI ON 전체 흐름. exec: 워커에서 계획 실행, local: 기존 무료 검색 */
export async function aiToolAnswer(
  question: string,
  prev: ConversationContextState | null,
  range: { min: string; max: string },
  exec: (plan: unknown) => Promise<ComposedAnswer | null>,
  local: () => Promise<ComposedAnswer | null>,
): Promise<ComposedAnswer | null> {
  const usage: Usage = { calls: 0, inputTokens: 0, outputTokens: 0, cached: 0 };
  let plan = inherit(await planTools(question, prev, range, usage), prev);
  plan=ensureAnalysisIntent(question,plan);
  // An explicit narrowing must not inherit a broad parent synonym or a new period.
  const narrow = question.trim().match(/^(.{2,40}?)(?:으)?로\s*좁히면[?？.\s]*$/);
  const prior = prev?.analysisState?.plan;
  if (narrow && prior?.operation === 'search') {
    const focus = narrow[1].trim();
    const proposed = plan as Record<string,unknown> | null;
    plan = { ...prior, focus, analysis: true, goal: 'meaning',
      aliases: proposed?.focus === focus ? proposed.aliases : [],
      evidenceTerms: proposed?.focus === focus ? proposed.evidenceTerms : [focus] };
  }
  let a = plan ? await exec(plan) : null;
  if (!a || a.noEvidence) {
    // A second planning attempt is the entire retry budget. A zero-result retry may change
    // search expressions, but never silently change the original topic, date, source or operation.
    const failed=a?.context.analysisState;
    const retryContext=failed&&a?{...a.context,aiHistory:prev?.aiHistory}:prev;
    const retry=ensureAnalysisIntent(question,inherit(await planTools(question,retryContext,range,usage,a?'근거 부족: 동일한 주제·세부 주제·기간·출처·분석 방식을 유지하고 실제 발언의 동의 표현만 추가':'계획 수립 또는 실행 실패: 사용자 질문과 직전 조건을 유지해 다시 계획'),prev));
    let candidate=retry;
    if(failed&&retry&&typeof retry==='object'){
      const x=retry as Record<string,unknown>;
      candidate={...failed.plan,aliases:[...(failed.plan.aliases||[]),...(Array.isArray(x.aliases)?x.aliases:[])],subtopics:x.subtopics||failed.plan.subtopics,evidenceTerms:x.evidenceTerms||failed.plan.evidenceTerms};
    }
    const b=candidate?await exec(candidate):null;
    if(b&&(!b.noEvidence||!a)){plan=candidate;a=b;}
  }
  // With an unavailable planner, a bare interpretation follow-up can still use the verified
  // previous scope, rather than falling into an unrelated keyword search.
  if(!a&&prev?.analysisState&&isInterpretationFollowup(question)&&usage.calls<3){
    a=await exec({...prev.analysisState.plan,analysis:true,goal:'meaning'});
  }
  if (!a) {
    const l = await local();
    if (!l) return null;
    // 직전 분석 상태는 다음 질문을 위해 그대로 넘긴다
    const kept = prev?.analysisState ? { ...l, context: { ...l.context, analysisState: prev.analysisState } } : l;
    return { ...withNotice(kept, 'AI 분석을 사용할 수 없어 기본 검색 결과를 표시합니다.'), aiUsage: usage };
  }
  if (!(a.context.analysisState?.plan.analysis)) {
    const same = (x: string) => x.replace(/[\s?.!]/g, '') === question.replace(/[\s?.!]/g, '');
    a = { ...a, followUps: a.followUps.filter((x) => !same(x)) };
  }
  const wantsAnalysis = (a.context.analysisState?.plan.analysis ?? false) && !a.noEvidence;
  const out = wantsAnalysis && usage.calls<3 ? await analyzeTools(question, a, prev, usage,exec) : wantsAnalysis?withNotice(a,'AI 호출 한도에 따라 검증된 검색·집계 결과만 표시합니다.'):a;
  return { ...out, aiUsage: usage };
}
