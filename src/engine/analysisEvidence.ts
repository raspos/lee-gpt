import {scoreEvidence,type EngineIndex} from './resultReranker';
import {planQuery,detectConcepts} from './queryIntent';
import {pickDisplaySentences} from './evidenceFilter';
import {buildSegments} from './eventBuilder';
import {ATTRIBUTION_LABEL,KIND_LABEL} from './speakerValidator';
import {CONCEPTS} from './conceptLexicon';
import {isMetricFollowup} from './metricFollowup';
import {isPeriodComparison,comparisonRefinement} from './comparisonContext';
import type {ComposedAnswer,ConversationContextState,CitationRef} from './types';
const compare=(q:string)=>/달라|변화|바뀌|시기별|전과|(?:이전|과거|초기|최근).{0,20}(?:비교|차이)/.test(q);
const explicit=(q:string)=>/\d{4}년|\d{4}-\d{2}|최근\s*\d+|과거만|당시\s*발언/.test(q);
export function analysisScope(question:string,query:string,prev:ConversationContextState|null){
 if(isMetricFollowup(question,prev)||isPeriodComparison(question)||comparisonRefinement(question,prev))return {query:question,context:prev};
 if(!prev||explicit(question))return {query,context:prev};
 const interpret=/맥락|의미|의중|의도|함의|시사점|배경|달라|변화/.test(question);
 if(interpret&&!detectConcepts(question).length&&prev.conceptIds.length&&question.length<45){
 const topic=CONCEPTS.filter(c=>prev.conceptIds.includes(c.id)).map(c=>c.label).join('·');
 return {query:topic+(compare(question)?' 발언의 시기별 변화 비교':' 관련 발언 정책 방향'),context:{...prev,dateFrom:undefined,dateTo:undefined,historicalCutoff:undefined}};
 }
 return {query,context:prev};
}
const memo=new WeakMap<EngineIndex,Map<string,string>>();
export function collectAnalysis(index:EngineIndex,question:string,query:string,prev:ConversationContextState|null,a:ComposedAnswer):ComposedAnswer{
 if(a.blocks.some(b=>b.type==='table'||b.type==='chart'))return a;
 const p=planQuery(query,index.maxDate,prev);
 if(!p.concepts.length&&a.context.conceptIds.length)p.concepts=CONCEPTS.filter(c=>a.context.conceptIds.includes(c.id));
 if(!p.concepts.length&&!p.orgs.length&&!p.residualTerms.length&&!p.events.length)return a;
 if(a.noEvidence&&!p.concepts.length)return a;
 if(compare(question)&&!explicit(question)){p.dateFrom=undefined;p.dateTo=undefined;p.excludeEvidenceIds=undefined;p.wantsPast=false;}
 if(p.needsTopic)return a;
 const from=p.dateFrom||index.minDate,to=p.dateTo||index.maxDate;
 const scored=scoreEvidence(index,{...p,dateFrom:from,dateTo:to});
 let segments=memo.get(index);if(!segments){segments=buildSegments(index.evidence).segmentOf;memo.set(index,segments);}
 const seen=new Set<string>(),excluded=new Set(p.excludeEvidenceIds||[]);const rows:{id:string,c:CitationRef,score:number}[]=[];
 for(const s of scored){if(excluded.has(s.ev.id))continue;const d=pickDisplaySentences(s.ev,s.matchedTerms);if(!d.sentences.length)continue;const e=s.ev,id=segments.get(e.id)||e.id;if(seen.has(id))continue;seen.add(id);rows.push({id,score:s.final,c:{n:0,evidenceId:e.id,docId:e.docId,date:e.date,kindLabel:KIND_LABEL[e.kind],attributionLabel:ATTRIBUTION_LABEL[e.attribution],venue:e.venue,title:e.p.title,url:e.p.url,sourceOrg:e.p.src,excerpt:d.sentences.join('\n'),quotable:d.quotable,alsoIn:[]}});}
 const selected:CitationRef[]=[],used=new Set<string>(),docs=new Map<string,number>();
 const add=(pool:typeof rows,n:number)=>{let count=0;for(const r of pool){if(count>=n||selected.length>=24)break;if(used.has(r.id)||(docs.get(r.c.docId)||0)>=2)continue;used.add(r.id);docs.set(r.c.docId,(docs.get(r.c.docId)||0)+1);selected.push({...r.c,n:selected.length+1});count++;}};
 const chronological=[...rows].sort((x,y)=>x.c.date.localeCompare(y.c.date));
 if(compare(question)){const cut=new Date(Date.parse(to)-89*86400000).toISOString().slice(0,10);add(rows.filter(r=>r.c.date<cut),7);add(rows.filter(r=>r.c.date>=cut),7);add([...chronological].reverse(),4);add(chronological,3);}
 else{add([...chronological].reverse(),5);add(rows,8);const step=Math.max(1,Math.floor(rows.length/5));for(let i=0;i<chronological.length&&selected.length<24;i+=step)add(chronological.slice(i,i+step).sort((x,y)=>y.score-x.score),2);}
 add(rows,24);
 return selected.length?{...a,analysisEvidence:selected,analysisPeriod:{from,to,total:rows.length},context:{...a.context,conceptIds:p.concepts.map(c=>c.id),dateFrom:p.dateFrom,dateTo:p.dateTo,historicalCutoff:p.wantsPast?p.dateTo:undefined}}:a;
}