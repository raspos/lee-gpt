import type { ComposedAnswer, ConversationContextState, AnswerBlock, PolicyRanking, PolicySubtopic } from './engine/types';
import { breakdownCandidates, validSubtopics } from './engine/policyBreakdown';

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
    const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout('task' in body && body.task==='subtopics'?12000:6500)});
    if(!r.ok)return null;const data=await r.json();return data&&typeof data==='object'?data:null;
  }catch{return null;}
}
export async function rewriteQuestion(query:string,prev:ConversationContextState|null):Promise<string|null>{
  const context=prev?{topic:prev.topicLabel,query:prev.resolvedQuery,terms:prev.terms.slice(0,12),countries:prev.countryQuery?.countries,from:prev.dateFrom,to:prev.dateTo,mode:prev.countryQuery?.mode,intent:prev.intent}:null;
  const r=await call({task:'plan',question:query,context});
  return typeof r?.query==='string'&&r.query.trim().length>0&&r.query.length<=300?r.query.trim():null;
}
export async function addAiExplanation(query:string,a:ComposedAnswer):Promise<ComposedAnswer>{
  // Never replace calculated tables or original quotes. Limit the AI to a separately labelled explanation.
  if(a.noEvidence||!a.citations.length||a.blocks.some(b=>b.type==='table'||b.type==='chart'))return a;
  const evidence=a.citations.slice(0,5).map(c=>({n:c.n,date:c.date,kind:c.kindLabel,excerpt:c.excerpt.slice(0,500)}));
  const r=await call({task:'explain',question:query,evidence});
  if(typeof r?.summary!=='string'||!r.summary.trim()||!Array.isArray(r.sources))return a;
  const valid=new Set(evidence.map(e=>e.n));
  const sources=[...new Set(r.sources.filter((n):n is number=>typeof n==='number'&&valid.has(n)))];
  if(!sources.length)return a;
  const block:AnswerBlock={type:'paragraph',segments:[{t:'text',text:r.summary.slice(0,600)+' '},...sources.map(n=>({t:'cite' as const,n}))]};
  const blocks:AnswerBlock[]=[{type:'heading',text:'AI 근거 요약 (실험)'},block,...a.blocks];
  return {...a,blocks,context:{...a.context,lastAnswer:{blocks,citations:a.citations}}};
}

export async function aiSubtopics(question:string,r:PolicyRanking):Promise<PolicySubtopic[]>{
  const result=await call({task:'subtopics',question,parents:breakdownCandidates(r)});
  return validSubtopics(result?.subtopics,r);
}
