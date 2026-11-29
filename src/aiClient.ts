import type { ComposedAnswer, ConversationContextState, AnswerBlock, PolicyRanking, PolicySubtopic } from './engine/types';
import { breakdownCandidates, validSubtopics } from './engine/policyBreakdown';
import { chartFacts, cleanAiText, chartInterpretationSafe, isDirectFrequency } from './engine/metricFollowup';

// GitHub Pages remains free until an operator explicitly publishes a trusted API URL.
// The Render-hosted copy can use its own same-origin API without configuration.
let endpointPromise: Promise<string|null>|undefined;
const endpoint=()=>endpointPromise??(endpointPromise=(async()=>{
  if(location.hostname.endsWith('.onrender.com')||location.hostname==='localhost')return '/api/ai';
  try{
    const r=await fetch('./ai-config.json',{cache:'no-cache',signal:AbortSignal.timeout(2000)});
    if(!r.ok)return null;
    const {endpoint}=await r.json();
    if(typeof endpoint!=='string'||!/^https:\/\/[a-z0-9-]+\.onrender\.com\/api\/ai$/.test(endpoint))return null;
    return endpoint;
  }catch{return null;}
})());
export async function aiAvailable():Promise<boolean>{
  const url=await endpoint();if(!url)return false;
  try{const r=await fetch(url+'/health',{signal:AbortSignal.timeout(5000)});return r.ok&&(await r.json()).enabled===true;}catch{return false;}
}
async function call(body:object):Promise<Record<string,unknown>|null>{
  const url=await endpoint();if(!url)return null;
  try{
    const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout('task' in body && body.task==='analyze'?45000:'task' in body && body.task==='subtopics'?15000:10000)});
    if(!r.ok)return null;const data=await r.json();return data&&typeof data==='object'?data:null;
  }catch{return null;}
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
 for(const x of r.sections.slice(0,8)){if(!x||typeof x.heading!=='string'||typeof x.text!=='string'||!x.text.trim()||!Array.isArray(x.sources))continue;const ids=[...new Set<number>(x.sources.filter((n:unknown):n is number=>typeof n==='number'&&valid.has(n)))];const t=cleanAiText(x.text);const heading=cleanAiText(x.heading);if(!t||(!ids.length&&(!preserve||monthly))||(monthly&&!chartInterpretationSafe(heading+' '+t)))continue;ids.forEach(n=>cited.add(n));texts.push(t);if(heading.trim())blocks.push({type:'heading',text:heading.slice(0,70)});blocks.push({type:'paragraph',segments:[{t:'text',text:t.slice(0,1500)+' '},...ids.map(n=>({t:'cite' as const,n}))]});}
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
