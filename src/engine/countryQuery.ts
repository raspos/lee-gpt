/** Country frequency: data-driven aggregation with explicit conversational state. */
import { detectDateRange } from './queryIntent';
import { pickDisplaySentences } from './evidenceFilter';
import { ATTRIBUTION_LABEL, KIND_LABEL } from './speakerValidator';
import type { AnswerBlock, CitationRef, ComposedAnswer, ConversationContextState, ValidatedEvidence } from './types';

export const COUNTRY_TERMS: Record<string,string[]> = {
  미국:['미국','트럼프'], 중국:['중국','시진핑'], 일본:['일본','다카이치','이시바'],
  북한:['북한'], 러시아:['러시아'], 인도:['인도'], 프랑스:['프랑스'], 영국:['영국'],
  독일:['독일'], 베트남:['베트남'], 캐나다:['캐나다'], 호주:['호주','오스트레일리아'],
  싱가포르:['싱가포르'], 인도네시아:['인도네시아'], 필리핀:['필리핀'], 태국:['태국'],
  말레이시아:['말레이시아'], 브라질:['브라질'], 멕시코:['멕시코'], 이탈리아:['이탈리아'],
  스페인:['스페인'], 우크라이나:['우크라이나'], 이스라엘:['이스라엘'], 이란:['이란'],
  사우디아라비아:['사우디아라비아','사우디'], 아랍에미리트:['아랍에미리트','UAE'],
};
const names=Object.keys(COUNTRY_TERMS).sort((a,b)=>b.length-a.length);
const namePattern=new RegExp(names.join('|'),'g');
const countryNames=(q:string)=>[...new Set(q.match(namePattern)||[])];
const dateShift=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
type Mode='count'|'monthly'|'compare'|'remarks';
type Match={segment:string; date:string; citation:Omit<CitationRef,'n'>; quotable:boolean};
export type CountryDataset={schema:1; minDate:string; maxDate:string; matches:Record<string,Match[]>};
export function buildCountryDataset(evidence:ValidatedEvidence[], segmentOf:Map<string,string>):CountryDataset {
  const matches:Record<string,Match[]>={};
  for(const c of names)matches[c]=[];
  let minDate='9999-99-99',maxDate='0000-00-00';
  for(const e of evidence){
    if(e.date<minDate)minDate=e.date;if(e.date>maxDate)maxDate=e.date;
    for(const c of names){
      const terms=COUNTRY_TERMS[c];
      if(!terms.some(t=>e.searchText.includes(t)))continue;
      const d=pickDisplaySentences(e,terms);
      if(!d.sentences.length)continue;
      matches[c].push({segment:segmentOf.get(e.id)||e.id,date:e.date,quotable:d.quotable,citation:{
        evidenceId:e.id,docId:e.docId,date:e.date,kindLabel:KIND_LABEL[e.kind],attributionLabel:ATTRIBUTION_LABEL[e.attribution],
        venue:e.venue,title:e.p.title,url:e.p.url,sourceOrg:e.p.src,excerpt:d.sentences.join('\n'),alsoIn:[]
      }});
    }
  }
  return {schema:1,minDate,maxDate,matches};
}
const cues=/빈도|횟수|건수|몇\s*(?:번|건|회)|얼마나\s*(?:많이|자주)|(?:더|가장)\s*(?:많이|자주)|(?:언급|발언)\s*순위|순위|비교|월별|추이|많았|많은\s*나라/;
const broad=/나라|국가(?!채무|부채|재정|예산|경쟁력|기관|안보|산업)|국별/;
const add=/포함|추가|더하면|넣으면|도\s*(?:같이|함께|보여|비교)|까지|까지는/;
const remove=/제외|빼고|빼면/;
const past=/과거|예전|옛날|이전\s*(?:발언|기록)/;
const change=/달라|변화|차이|전과\s*비교/;
const remark=/발언.*(?:보여|찾아|알려)|뭐라고|대표\s*발언|원문/;
export function wantsCountryQuery(q:string,prev?:ConversationContextState|null):boolean {
  const cs=countryNames(q), prior=prev?.countryQuery;
  const frequencyCue=cues.test(q)&&(/빈도|횟수|건수|몇\s*(?:번|건|회)|얼마나|언급|발언|순위|월별|추이|많았|많은\s*나라/.test(q)||!!prior);
  if(cs.length && frequencyCue && !/정책\s*(?:이행|시행)/.test(q))return true;
  if(cs.length && /\d{4}-\d{2}-\d{2}/.test(q) && remark.test(q))return true;
  if(broad.test(q)&&cues.test(q)&&/언급|발언|빈도/.test(q))return true;
  if(!prior)return false;
  if(cs.length&&(add.test(q)||remove.test(q)||/^(?:그럼\s*|그러면\s*)?.{0,12}(?:은|는|도)[?？]?$/.test(q.trim())))return true;
  if(cs.length)return false;
  return q.length<65&&(cues.test(q)||past.test(q)||change.test(q)||remark.test(q)||/최근|올해|작년|지난해|지난달|이번\s*달|\d{4}년|\d+월|취임\s*초기/.test(q))&&!/부동산|가계부채|금리|반도체|재생에너지|정책\s*이행/.test(q);
}

export function answerCountryQuery(q:string,prev:ConversationContextState|null|undefined,data:CountryDataset):ComposedAnswer|null {
  if(!wantsCountryQuery(q,prev))return null;
  const prior=prev?.countryQuery;
  const explicit=countryNames(q);
  const modifying=!!prior&&explicit.length>0&&(add.test(q)||remove.test(q)||(!cues.test(q)&&explicit.length===1));
  const inheriting=!!prior&&(modifying||!explicit.length&&!broad.test(q));
  let countries=explicit.length?explicit:inheriting?prior!.countries:names;
  if(modifying) countries=remove.test(q)?prior!.countries.filter(c=>!explicit.includes(c)):[...new Set([...prior!.countries,...explicit])];
  if(!countries.length)return null;
  let mode:Mode=/월별|추이/.test(q)?'monthly':change.test(q)?'compare':remark.test(q)||past.test(q)&&!cues.test(q)?'remarks':inheriting&&!cues.test(q)?prior!.mode:'count';
  const iso=q.match(/(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/);
  const dates=iso?{from:iso[1],to:iso[2]}:detectDateRange(q,data.maxDate);
  let from=dates.from||(inheriting?prior!.from:data.minDate);
  let to=dates.to||(inheriting?prior!.to:data.maxDate);
  if(/최근|요즘/.test(q)&&!dates.from){from=dateShift(data.maxDate,-29);to=data.maxDate;}
  if(mode==='remarks'&&past.test(q)&&!dates.from){from=data.minDate;to=dateShift(prior?.mode==='remarks'?prior.to:data.maxDate,-30);}
  from=from<data.minDate?data.minDate:from;to=to>data.maxDate?data.maxDate:to;
  const period=(c:string,f:string,t:string)=>{const map=new Map<string,Match>();for(const m of data.matches[c]||[]){if(m.date<f||m.date>t||map.has(m.segment))continue;map.set(m.segment,m);}return [...map.values()];};
  const latest=(xs:Match[])=>[...xs].sort((a,b)=>b.date.localeCompare(a.date))[0];
  const refs:CitationRef[]=[];const blocks:AnswerBlock[]=[];
  const para=(text:string)=>blocks.push({type:'paragraph',segments:[{t:'text',text}]});
  const cite=(m:Match|undefined)=>{if(!m)return;const old=refs.find(r=>r.evidenceId===m.citation.evidenceId);if(old)return old.n;refs.push({...m.citation,n:refs.length+1});return refs.length;};
  const example=(m:Match|undefined)=>{if(!m)return;const n=cite(m)!;blocks.push({type:m.quotable?'quotation':'report',text:m.citation.excerpt,cite:n,meta:m.date+' · '+m.citation.kindLabel});};
  const note='발언자 검증 및 교차 출처 중복 병합 후 집계. 한 발언은 여러 국가에 포함될 수 있습니다. 등록 명칭과 일부 정상 이름의 일치 기준이며 전체 발언을 포괄하지 않습니다.';
  const terms=countries.map(c=>c+'('+COUNTRY_TERMS[c].join('·')+')').join(', ');
  const topic=countries.length>6?'등록 국가':countries.join('·');
  let resolved=topic+' '+from+' ~ '+to+' '+(mode==='monthly'?'월별 언급 빈도':mode==='compare'?'기간별 언급 빈도 비교':mode==='remarks'?'대표 발언':'언급 빈도');
  const rows=countries.map(c=>({c,hits:period(c,from,to)})).sort((a,b)=>b.hits.length-a.hits.length||a.c.localeCompare(b.c,'ko'));
  if(mode==='compare'){
    const recentTo=to,recentFrom=dateShift(recentTo,-89),prevTo=dateShift(recentFrom,-1),prevFrom=dateShift(prevTo,-89);
    para(topic+' 관련 언급을 직전 90일과 그 이전 90일로 비교했습니다. 정책 입장의 변화가 아니라 발언 빈도 비교입니다.');
    blocks.push({type:'table',columns:['국가',prevFrom+' ~ '+prevTo,recentFrom+' ~ '+recentTo,'증감'],rows:countries.map(c=>{const a=period(c,prevFrom,prevTo),b=period(c,recentFrom,recentTo);cite(latest(a));cite(latest(b));const diff=b.length-a.length;return[c,a.length+'건',b.length+'건',(diff>0?'+':'')+diff+'건'];}),note});
  }else if(mode==='monthly'){
    para(from+' ~ '+to+' '+topic+' 월별 언급 빈도입니다.');
    const months=new Map<string,number[]>();
    if(from<=to)for(let d=from.slice(0,7)+'-01';d<=to;){months.set(d.slice(0,7),countries.map(()=>0));const n=new Date(Date.parse(d));n.setUTCMonth(n.getUTCMonth()+1);d=n.toISOString().slice(0,10);}
    countries.forEach((c,i)=>{for(const m of period(c,from,to)){const row=months.get(m.date.slice(0,7));if(row)row[i]++;}cite(latest(period(c,from,to)));});
    blocks.push({type:'table',columns:['월',...countries],rows:[...months].map(([m,ns])=>[m,...ns.map(n=>n+'건')]),note});
  }else if(mode==='remarks'){
    para(from+' ~ '+to+' 기간 '+topic+' 관련 대표 발언입니다.');
    for(const r of rows.slice(0,6)){blocks.push({type:'heading',text:r.c});const m=latest(r.hits);if(m)example(m);else para('해당 기간 확인된 발언이 없습니다.');}
  }else{
    para(from+' ~ '+to+' 공개 자료에서 확인된 '+topic+' 언급 빈도입니다.');
    rows.forEach(r=>cite(latest(r.hits)));
    blocks.push({type:'table',columns:['순위','대상','발언 수'],rows:rows.map((r,i)=>[String(i+1),r.c,r.hits.length+'건']),note});
  }
  if(countries.length<=6)para('검색 명칭: '+terms);
  const context:ConversationContextState={conceptIds:[],terms:countries,orgs:[],topicLabel:topic,intent:mode==='compare'?'compare':'overview',resolvedQuery:resolved,evidenceIds:refs.map(r=>r.evidenceId),dateFrom:from,dateTo:to,countryQuery:{countries,from,to,mode},lastAnswer:{blocks,citations:refs}};
  return {query:q,resolvedQuery:resolved,intent:context.intent,usedContext:inheriting,topicLabel:topic,blocks,citations:refs,followUps:mode==='remarks'?['언급 빈도로 비교해줘']:['월별 추이는?','최근 30일은?','과거 발언도 보여줘'],noEvidence:!refs.length,exactMissing:false,context,debug:{conceptIds:[],terms:countries,candidates:rows.reduce((n,r)=>n+r.hits.length,0),selected:[]}};
}
