import { CONCEPTS } from './conceptLexicon';
import type { ConversationContextState, PolicyRanking, PolicySubtopic } from './types';
export const isBreakdown=(q:string)=>/세분화|세부\s*(?:항목|분류|주제|정책|내역)|더\s*잘게|쪼개|하위\s*(?:항목|분류|주제)/.test(q);
export function policyRankingOf(prev?:ConversationContextState|null):PolicyRanking|undefined {
  if(prev?.policyRanking)return prev.policyRanking;
  const table=prev?.lastAnswer?.blocks.find(b=>b.type==='table'&&b.columns.includes('정책 주제')&&b.columns.includes('발언 수'));
  if(table?.type!=='table')return undefined;
  const intro=prev?.lastAnswer?.blocks.find(b=>b.type==='paragraph');
  const period=intro?.type==='paragraph'?intro.segments.map(s=>s.t==='text'?s.text:'').join('').match(/(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/):null;
  if(!period)return undefined;
  const parents=table.rows.flatMap(row=>{const c=CONCEPTS.find(c=>c.label===row[1]);return c?[{id:c.id,count:Number(row[2].replace(/[^0-9]/g,''))}]:[];});
  return parents.length?{parents,from:period[1],to:period[2]}:undefined;
}
// Specific candidate phrases are grounded in the existing topic lexicon. AI may propose additional phrases,
// but only phrases actually matched in validated evidence contribute to a displayed count.
export function breakdownCandidates(r:PolicyRanking){
  return r.parents.map(p=>{const c=CONCEPTS.find(c=>c.id===p.id);return {parent:p.id,label:c?.label||p.id,terms:[...new Set([...(c?.core||[]).flatMap(t=>Array.isArray(t)?[t.join('+')]:[t]),...(c?.facets||[]).flatMap(f=>f.terms.map(t=>Array.isArray(t)?t.join('+'):t))])].slice(0,35)};});
}
export function validSubtopics(value:unknown,r:PolicyRanking):PolicySubtopic[]{
  if(!Array.isArray(value))return [];
  const allowed=new Set(r.parents.map(p=>p.id));const seen=new Set<string>();const out:PolicySubtopic[]=[];
  for(const x of value.slice(0,32)){
    if(!x||typeof x!=='object'||!allowed.has(x.parent)||typeof x.label!=='string'||x.label.length>40||!Array.isArray(x.terms))continue;
    const label=x.label.trim(), terms=[...new Set<string>(x.terms.filter((t:unknown):t is string=>typeof t==='string'&&t.trim().length>=2&&t.length<=32).map((t:string)=>t.trim()))].slice(0,5);
    if(!label||!terms.length||seen.has(x.parent+'|'+label))continue;
    if(label===CONCEPTS.find(c=>c.id===x.parent)?.label)continue;
    seen.add(x.parent+'|'+label);out.push({parent:x.parent,label,terms});
  }return out;
}
