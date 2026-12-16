/** Local, evidence-grounded analytical operations. No external generation or inference service. */
import { sourceRequest } from './naturalSearch';
import { CONCEPTS, ORG_ALIASES } from './conceptLexicon';
import { planQuery, detectConcepts } from './queryIntent';
import { scoreEvidence, type EngineIndex } from './resultReranker';
import { pickDisplaySentences } from './evidenceFilter';
import { buildSegments } from './eventBuilder';
import { answerCountryQuery, buildCountryDataset, wantsCountryQuery, type CountryDataset } from './countryQuery';
import { formatDateKo, hasTerm } from './normalize';
import { isBreakdown, policyRankingOf, validSubtopics } from './policyBreakdown';
import { isInterpretationFollowup, isMetricFollowup, priorMetrics } from './metricFollowup';
import { isPeriodComparison, previousComparison, refinementTerm, focusAliases, focusedMatch } from './comparisonContext';
import { ATTRIBUTION_LABEL, KIND_LABEL } from './speakerValidator';
import type { AnswerBlock, CitationRef, ComposedAnswer, ConversationContextState, ValidatedEvidence } from './types';

type Run = (q:string, prev?:ConversationContextState|null)=>ComposedAnswer;
const paragraph=(text:string):AnswerBlock=>({type:'paragraph',segments:[{t:'text',text}]});
const day=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const snapshot=(a:ComposedAnswer)=>({blocks:a.blocks,citations:a.citations});
const citation=(e:ValidatedEvidence,text:string,n:number):CitationRef=>({n,evidenceId:e.id,docId:e.docId,date:e.date,kindLabel:KIND_LABEL[e.kind],attributionLabel:ATTRIBUTION_LABEL[e.attribution],venue:e.venue,title:e.p.title,url:e.p.url,sourceOrg:e.p.src,excerpt:text,alsoIn:[]});
const blockFor=(c:CitationRef,quotable:boolean):AnswerBlock=>({type:quotable?'quotation':'report',text:c.excerpt,cite:c.n,meta:formatDateKo(c.date)+' · '+c.kindLabel});
const renumber=(b:AnswerBlock, map:Map<number,number>):AnswerBlock=>{
  if(b.type==='quotation'||b.type==='report')return {...b,cite:map.get(b.cite)||b.cite};
  if(b.type==='paragraph')return {...b,segments:b.segments.map(s=>s.t==='cite'?{...s,n:map.get(s.n)||s.n}:s)};
  if(b.type==='bullet_list')return {...b,items:b.items.map(row=>row.map(s=>s.t==='cite'?{...s,n:map.get(s.n)||s.n}:s))};
  return b;
};
export function expandNaturalQuery(q:string):string {
  // Only explicit colloquial equivalences; never guess unknown proper names.
  const aliases:[RegExp,string][]=[
    [/은행(?:들)?(?:이|은|가)?\s*(?:너무\s*)?돈을?\s*많이\s*벌(?:어|고|는)?/g,'은행 이자 수익'],
    [/집\s*없는\s*사람(?:들)?/g,'무주택자 주거 안정'],
    [/달러가?\s*(?:너무\s*)?비싸(?:다|요|진|졌)?/g,'환율 원화 약세'],
    [/서울(?:에|로)만\s*사람(?:이|들이)?\s*몰리(?:는|다|고)?/g,'수도권 집중 지역 균형발전'],
    [/부동산정첵/g,'부동산 정책'],[/가계부체/g,'가계부채'],[/반도채/g,'반도체'],[/재생애너지/g,'재생에너지'],[/환률/g,'환율']
  ];
  return aliases.reduce((s,[r,v])=>s.replace(r,v),q);
}

export function createAdvanced(index:EngineIndex, run:Run) {
  let cached: ReturnType<typeof buildSegments>|undefined;
  const segments=()=>cached??(cached=buildSegments(index.evidence));
  let countries: CountryDataset | undefined;
  const countryAnswer=(q:string,prev?:ConversationContextState|null)=>wantsCountryQuery(q,prev)?answerCountryQuery(q,prev,countries??(countries=buildCountryDataset(index.evidence,segments().segmentOf))):null;
  const evidenceById=new Map(index.evidence.map(e=>[e.id,e]));
  const base=(q:string,topic:string,blocks:AnswerBlock[],citations:CitationRef[],prev?:ConversationContextState|null,noEvidence=false):ComposedAnswer=>{
    const p=planQuery(q,index.maxDate,prev);
    const context:ConversationContextState={conceptIds:p.concepts.map(c=>c.id),terms:p.residualTerms,orgs:p.orgs.map(o=>o.org),topicLabel:topic,intent:p.intent,resolvedQuery:p.resolved,searchSource:p.searchSource,focusTerms:p.focusTerms,eventLabels:p.events.map(e=>e.label),evidenceIds:citations.map(c=>c.evidenceId),dateFrom:p.dateFrom,dateTo:p.dateTo,oldestEvidenceDate:citations.map(c=>c.date).sort()[0]};
    const a:ComposedAnswer={query:q,resolvedQuery:p.resolved,intent:p.intent,usedContext:p.usedContext,topicLabel:topic,blocks,citations,followUps:[],noEvidence,exactMissing:false,context,debug:{conceptIds:context.conceptIds,terms:context.terms,candidates:citations.length,selected:[]}};
    a.context.lastAnswer=snapshot(a);
    return a;
  };
  const transform=(q:string,prev?:ConversationContextState|null):ComposedAnswer|null=>{
    if (sourceRequest(q).source && !/직전|방금|위의/.test(q)) return null;
    const match=q.match(/(?:세\s*줄|3\s*줄|한\s*줄)(?:로)?\s*(?:요약|정리|줄여)|(?:짧게|간단히|핵심만)\s*(?:요약|정리|보여)|표(?:로|형식으로)\s*(?:정리|보여|만들)|(?:날짜순|시간순|최신순|오래된\s*순|오름차순|내림차순|타임라인)(?:으로)?\s*(?:정리|보여|바꿔)|(?:직접\s*발언|공식\s*자료|공식\s*원문|숫자(?:가\s*들어간)?\s*발언|수치(?:가\s*포함된)?\s*발언|올해\s*발언)만\s*(?:보여|추려|정리)|연합뉴스(?:는|를)?\s*(?:빼|제외)/);
    if(!match)return null;
    const topicQuery=q.slice(0,match.index).replace(/(?:을|를|은|는)\s*$/,'').trim();
    const explicitTopic=topicQuery.length>1&&!/^(?:위|앞|방금|직전|이|그|답변|내용|발언|이것|그것|이걸|그걸)(?:\s*(?:답변|내용|발언))?$/.test(topicQuery);
    const prior=explicitTopic?run(topicQuery+' 관련 발언',prev):null;
    const src=prior? snapshot(prior):prev?.lastAnswer;
    const ctx=prior?.context||prev;
    if(!src||!ctx)return base(q,'답변 재구성',[paragraph('먼저 주제를 검색해 주세요. 예: 부동산 발언을 검색한 뒤 표로 정리해줘라고 요청할 수 있습니다.')],[],prev,true);
    const command=match[0];
    let refs=[...src.citations];
    if(/직접\s*발언/.test(command)) refs=refs.filter(c=>['direct','sns_own','reported_quote'].includes(evidenceById.get(c.evidenceId)?.attribution||''));
    if(/공식\s*(?:자료|원문)/.test(command))refs=refs.filter(c=>{const e=evidenceById.get(c.evidenceId);return e&&(/원문/.test(command)?e.attribution==='direct'||e.attribution==='sns_own':e.kind!=='news')});
    if(/연합뉴스/.test(command))refs=refs.filter(c=>!c.sourceOrg.includes('연합뉴스'));
    if(/숫자|수치/.test(command))refs=refs.filter(c=>/\d/.test(c.excerpt));
    if(/올해/.test(command))refs=refs.filter(c=>c.date.startsWith(index.maxDate.slice(0,4)));
    if(/오래된|오름차순|시간순|타임라인/.test(command))refs.sort((a,b)=>a.date.localeCompare(b.date));
    else refs.sort((a,b)=>b.date.localeCompare(a.date));
    if(/세\s*줄|3\s*줄|한\s*줄|짧게|간단히|핵심만/.test(command))refs=refs.slice(0,/한\s*줄/.test(command)?1:3);
    const oldBlocks=src.blocks.filter((b):b is Extract<AnswerBlock,{type:'quotation'|'report'}>=>b.type==='quotation'||b.type==='report');
    const direct=(c:CitationRef)=>oldBlocks.find(b=>b.cite===c.n)?.type==='quotation'||(!oldBlocks.some(b=>b.cite===c.n)&&['direct','sns_own','reported_quote'].includes(evidenceById.get(c.evidenceId)?.attribution||''));
    const flags=refs.map(direct);
    const citations=refs.map((c,i)=>({...c,n:i+1}));
    const blocks:AnswerBlock[]=[];
    if(!citations.length)blocks.push(paragraph('직전 답변의 근거 중 요청한 조건을 충족하는 발언이 없습니다. 다른 조건이나 주제로 검색해 주세요.'));
    else if(/표|타임라인/.test(command))blocks.push({type:'table',columns:['발언일','발언 내용','출처'],rows:citations.map((c,i)=>[c.date,(flags[i]?'“'+c.excerpt+'”':c.excerpt),'['+c.n+'] '+c.kindLabel]),note:'직전 답변에서 확인된 근거를 재구성했습니다.'});
    else if(/세\s*줄|3\s*줄|한\s*줄|짧게|간단히|핵심만/.test(command))blocks.push({type:'bullet_list',items:citations.map((c,i)=>[{t:'text',text:(flags[i]?'“'+c.excerpt+'”':c.excerpt)+' ('+c.date+') '},{t:'cite',n:c.n}])});
    else blocks.push(...citations.map((c,i)=>blockFor(c,flags[i])));
    const a=base(q,ctx.topicLabel,blocks,citations,ctx,!citations.length);
    a.usedContext=!explicitTopic;
    a.context={...ctx,resolvedQuery:ctx.topicLabel+' — '+q,evidenceIds:citations.map(c=>c.evidenceId),lastAnswer:snapshot(a)};
    a.resolvedQuery=a.context.resolvedQuery;
    return a;
  };

  type Hit={e:ValidatedEvidence,text:string,quotable:boolean,segment:string};
  const collect=(p:ReturnType<typeof planQuery>,focus?:string):Hit[]=>{
    const out:Hit[]=[];const seen=new Set<string>();
    for(const s of scoreEvidence(index,p)){
      let display=pickDisplaySentences(s.ev,focus?focusAliases(focus):s.matchedTerms);
      if(focus){
        // Match the narrower subject in the actual displayed sentence, not just in its parent topic.
        const direct=s.ev.quoteSentences.filter(x=>focusedMatch(x,focus));
        const reports=s.ev.reportSentences.filter(x=>focusedMatch(x,focus));
        if(!direct.length&&!reports.length)continue;
        if(!display.sentences.length||!display.sentences.some(x=>focusedMatch(x,focus)))display=direct.length?{sentences:direct.slice(0,2),quotable:true}:{sentences:reports.slice(0,2),quotable:false};
        if(s.ev.attribution==='reported_quote'&&display.quotable&&display.sentences.join('').length<28&&reports.length)display={sentences:reports.slice(0,2),quotable:false};
      }
      if(!display.sentences.length)continue;
      const sid=segments().segmentOf.get(s.ev.id)||s.ev.id;
      if(seen.has(sid))continue;
      seen.add(sid);out.push({e:s.ev,text:display.sentences.join('\n'),quotable:display.quotable,segment:sid});
    }return out;
  };
  const metrics=(q:string,prev?:ConversationContextState|null):ComposedAnswer|null=>{
    const isMonthly=/어느\s*달|가장\s*많았던\s*달|월별\s*(?:발언|언급)|발언\s*(?:빈도|추이|횟수|건수)|언급\s*(?:빈도|추이|횟수|건수)|발언이\s*(?:늘|줄)|언급이\s*(?:늘|줄)/.test(q);
    const rank=/가장\s*(?:많이|자주)\s*(?:언급|지시)|(?:언급|지시)\s*순위|(?:정책|키워드)\s*순위/.test(q);
    const relation=/함께\s*(?:언급|등장)|동시\s*언급|연결\s*분석|연관\s*(?:정책|키워드)/.test(q);
    const countryCompare=/미국.*중국.*(?:더|비교)|중국.*미국.*(?:더|비교)/.test(q)&&/언급/.test(q);
    if(!isMonthly&&!rank&&!relation&&!countryCompare)return null;
    const p=planQuery(q,index.maxDate,prev);
    const period=q.match(/최근\s*(\d+)\s*개월/);
    const recentDays=period?Math.min(730,Math.max(1,Number(period[1]))*30):/최근\s*30일/.test(q)?30:/최근\s*7일/.test(q)?7:0;
    const end=p.dateTo||index.maxDate;
    const start=p.dateFrom||(recentDays?day(end,1-recentDays):index.minDate);
    const scoped={...p,dateFrom:start,dateTo:end,focusTerms:{},residualTerms:p.concepts.length||p.orgs.length?[]:p.residualTerms,wantsRecent:false,wantsPast:false,intent:'direct_quote' as const};
    const blocks:AnswerBlock[]=[];const refs:CitationRef[]=[];
    const add=(h:Hit)=>{if(refs.some(c=>c.evidenceId===h.e.id))return;refs.push(citation(h.e,h.text,refs.length+1));};
    const note='발언자 검증 후 교차 출처 중복을 병합한 발언 단위의 집계입니다. 수집 범위에 따라 실제 전체 발언과 다를 수 있습니다.';
    if(countryCompare||/인물|기업인|기관|나라|국가/.test(q)&&rank){
      const entities=countryCompare?[{label:'미국',terms:['미국','트럼프']},{label:'중국',terms:['중국','시진핑']}]:/기관/.test(q)?ORG_ALIASES.map(o=>({label:o.org,terms:o.aliases})):/나라|국가/.test(q)?['미국','중국','일본','북한','러시아','인도','프랑스','영국','독일','베트남'].map(x=>({label:x,terms:[x]})):['트럼프','시진핑','이재용','최태원','정의선','구광모','젠슨 황','일론 머스크','김용범'].map(x=>({label:x,terms:[x]}));
      const rows=entities.map(ent=>{const seen=new Set<string>();let example:Hit|undefined;for(const e of index.evidence){if(e.date<start||e.date>end)continue;const d=pickDisplaySentences(e,ent.terms);if(!d.sentences.length)continue;const id=segments().segmentOf.get(e.id)||e.id;if(seen.has(id))continue;seen.add(id);if(!example||e.date>example.e.date)example={e,text:d.sentences.join('\n'),quotable:d.quotable,segment:id};}return {label:ent.label,count:seen.size,example}}).filter(x=>x.count).sort((a,b)=>b.count-a.count).slice(0,10);
      rows.slice(0,3).forEach(r=>{if(r.example)add(r.example)});
      blocks.push(paragraph(start+' ~ '+end+' 공개 자료에서 확인된 등록 인물·기관·국가 명칭의 언급 빈도입니다. 전체 인물의 완전한 순위는 아닙니다.'));
      blocks.push({type:'table',columns:['순위','대상','발언 수'],rows:rows.map((r,i)=>[String(i+1),r.label,r.count+'건']),note});
      return base(q,'언급 빈도',blocks,refs,prev,!rows.length);
    }
    if(rank||relation){
      const targets=CONCEPTS.filter(c=>!p.overviewGroup||c.group===p.overviewGroup);
      const current=relation&&p.concepts.length?collect(scoped):[];
      const currentIds=new Set(current.map(h=>h.segment));
      const rows=targets.filter(c=>!relation||!p.concepts.some(x=>x.id===c.id)).map(c=>{
        let hits=collect({...scoped,concepts:[c],orgs:[],events:[],phrases:[]});
        if(/지시/.test(q)&&rank)hits=hits.filter(h=>h.e.p.dir&&/지시|주문|당부|요구|해야|하라|검토|마련|점검/.test(h.text));
        if(relation)hits=hits.filter(h=>currentIds.has(h.segment)&&p.concepts.some(x=>x.core.some(t=>Array.isArray(t)?t.every(k=>hasTerm(h.text,k)):hasTerm(h.text,t))));
        return {id:c.id,label:c.label,count:hits.length,example:hits.sort((a,b)=>b.e.date.localeCompare(a.e.date))[0]};
      }).filter(r=>r.count).sort((a,b)=>b.count-a.count).slice(0,8);
      if(!rows.length)return base(q,'발언 분석',[paragraph('해당 조건의 발언을 집계할 근거가 부족합니다.')],[],prev,true);
      rows.slice(0,3).forEach(r=>{if(r.example)add(r.example)});
      blocks.push(paragraph(start+' ~ '+end+' 기간의 '+(relation?'같은 발언 문장에 등장한 연관 주제':'등록 정책 주제별 발언 빈도')+'입니다.'));
      blocks.push({type:'table',columns:['순위','정책 주제','발언 수'],rows:rows.map((r,i)=>[String(i+1),r.label,r.count+'건']),note:note+' 한 발언이 여러 주제에 포함될 수 있습니다.'});
      const result=base(q,'정책 발언 분석',blocks,refs,prev);
      if(!relation&&!/지시/.test(q)) {result.context.policyRanking={parents:rows.map(r=>({id:r.id,count:r.count})),from:start,to:end}; result.followUps=['좀 더 세분화해줘',...rows.slice(0,2).map(r=>r.label+' 관련 발언을 보여줘')];}
      return result;
    }
    if(!p.concepts.length&&!p.orgs.length&&!p.residualTerms.length)return null;
    const hits=collect(scoped);
    if(!hits.length)return base(q,'발언 빈도',[paragraph('해당 기간에 확인된 관련 발언이 없습니다.')],[],prev,true);
    const counts=new Map<string,number>();
    for(let d=start.slice(0,7)+'-01';d<=end;){counts.set(d.slice(0,7),0);const dt=new Date(Date.parse(d));dt.setUTCMonth(dt.getUTCMonth()+1);d=dt.toISOString().slice(0,10);}
    for(const h of hits){const k=h.e.date.slice(0,7);counts.set(k,(counts.get(k)||0)+1);}
    const rows=[...counts];const peak=[...rows].sort((a,b)=>b[1]-a[1])[0];
    const topic=p.subject||p.concepts.map(c=>c.label).join('·')||p.orgs.map(o=>o.org).join('·')||p.residualTerms.join(' ');
    blocks.push(paragraph(start+' ~ '+end+' '+topic+' 관련 발언은 '+hits.length+'건이며, '+peak[0]+'에 '+peak[1]+'건으로 가장 많았습니다.'));
    if(/늘|줄/.test(q)){
      const n=recentDays||90;const boundary=day(end,1-n);
      const before=collect({...scoped,dateFrom:day(boundary,-n),dateTo:day(boundary,-1)}).length;
      const after=collect({...scoped,dateFrom:boundary,dateTo:end}).length;
      blocks.push(paragraph('직전 '+n+'일 '+before+'건 → 최근 '+n+'일 '+after+'건. '+(after>before?'늘었습니다.':after<before?'줄었습니다.':'같습니다.')+' 기간별 수집량 차이도 영향을 줄 수 있습니다.'));
    }
    blocks.push({type:'chart',caption:topic+' 월별 발언 수',unit:'건',points:rows.map(([label,value])=>({label,value,display:value+'건'})),note});
    hits.sort((a,b)=>b.e.date.localeCompare(a.e.date)).slice(0,3).forEach(add);
    const result=base(q,topic,blocks,refs,prev);result.context.dateFrom=start;result.context.dateTo=end;result.context.conceptIds=p.concepts.map(c=>c.id);result.followUps=['의미는?','맥락은?',peak[0].replace('-','년 ')+'월 '+topic+' 발언을 보여줘'];return result;
  };

  const metricMeaning=(q:string,prev?:ConversationContextState|null):ComposedAnswer|null=>{
    if(!isMetricFollowup(q,prev)||!prev)return null;
    const charts=priorMetrics(prev);
    const chart=charts.find(b=>b.type==='chart');
    const blocks:AnswerBlock[]=[];const refs:CitationRef[]=[];
    if(chart?.type==='chart'&&chart.points.length&&/월별/.test(chart.caption)&&prev.conceptIds.length&&!prev.countryQuery){
      const pts=chart.points;
      const peak=[...pts].sort((x,y)=>y.value-x.value)[0],latest=pts[pts.length-1],before=pts[pts.length-2];
      const topic=prev.topicLabel;
      blocks.push(paragraph(topic+' 관련 등록 발언은 '+peak.label+'에 '+peak.display+'으로 가장 많았고, 최신 집계는 '+latest.label+' '+latest.display+'입니다.'+(before?' 직전 월은 '+before.display+'입니다.':'')));
      blocks.push(...charts);
      const p=planQuery(topic,index.maxDate);
      p.concepts=CONCEPTS.filter(c=>prev.conceptIds.includes(c.id));
      const from=prev.dateFrom||pts[0].label+'-01',to=prev.dateTo||index.maxDate;
      const scoped={...p,concepts:p.concepts,focusTerms:{},residualTerms:[],orgs:[],events:[],phrases:[],wantsRecent:false,wantsPast:false,intent:'direct_quote' as const,dateFrom:from,dateTo:to};
      const hits=collect(scoped);
      const seen=new Set<string>(),docCount=new Map<string,number>();
      const pick=(month:string,n:number)=>{let count=0;for(const h of hits){if(count>=n||refs.length>=24)break;if(!h.e.date.startsWith(month)||seen.has(h.segment)||(docCount.get(h.e.docId)||0)>=2)continue;seen.add(h.segment);docCount.set(h.e.docId,(docCount.get(h.e.docId)||0)+1);refs.push({...citation(h.e,h.text,refs.length+1),quotable:h.quotable});count++;}};
      pick(peak.label,8);pick(latest.label,8);if(before)pick(before.label,4);
      for(const pt of [...pts].sort((x,y)=>y.value-x.value).slice(0,4))pick(pt.label,2);
      if(refs.length){blocks.push({type:'heading',text:'집중 시기 실제 발언'});const sample=refs.filter(c=>c.date.startsWith(peak.label)).slice(0,2);sample.push(...refs.filter(c=>c.date.startsWith(latest.label)&&!sample.includes(c)).slice(0,2));for(const c of sample)blocks.push(blockFor(c,!!c.quotable));}
      blocks.push(paragraph('발언 빈도는 공개 자료에서 해당 주제가 얼마나 자주 등장했는지 보여줍니다. 빈도만으로 정책 강도나 증가 원인을 단정할 수 없으며 집중 시기의 실제 발언과 함께 해석해야 합니다.'));
    }else{
      blocks.push(...charts);
      refs.push(...(prev.lastAnswer?.citations||[]));
      blocks.push(paragraph('직전 '+prev.topicLabel+' 통계에 대한 해석입니다. 집계 대상과 기간을 유지했습니다. 언급 건수는 수집 자료에서의 등장 빈도이며 정책 성과나 중요도 자체를 의미하지 않습니다.'));
    }
    const a=base(q,prev.topicLabel,blocks,refs,prev,!charts.length);
    a.usedContext=true;a.resolvedQuery=prev.resolvedQuery+' — '+q;
    a.context={...prev,resolvedQuery:a.resolvedQuery,evidenceIds:refs.map(c=>c.evidenceId),lastAnswer:snapshot(a)};
    a.analysisPeriod=prev.dateFrom&&prev.dateTo?{from:prev.dateFrom,to:prev.dateTo,total:chart?.type==='chart'?chart.points.reduce((n,p)=>n+p.value,0):refs.length}:undefined;
    a.followUps=['집중 시기 발언을 더 보여줘','이전 발언과 달라진 점은?'];
    return a;
  };
  const interpretationWithoutTopic=(q:string,prev?:ConversationContextState|null):ComposedAnswer|null=>{
    if(!isInterpretationFollowup(q)||prev?.conceptIds.length||prev?.terms.length||prev?.orgs.length||prev?.countryQuery)return null;
    return base(q,'주제 확인',[paragraph('어떤 발언이나 정책의 의미를 알고 싶으신가요? 주제를 먼저 검색해 주세요.')],[],prev,true);
  };

  const breakdown=(q:string,prev?:ConversationContextState|null):ComposedAnswer|null=>{
    if(!isBreakdown(q))return null;
    const ranking=policyRankingOf(prev);
    if(!ranking)return null;
    const ai=validSubtopics(prev?.policySubtopics,ranking);
    const p=planQuery('정책 발언',index.maxDate);
    const blocks:AnswerBlock[]=[paragraph(ranking.from+' ~ '+ranking.to+' 직전 정책 순위를 세부 주제로 다시 집계했습니다. 상위 주제의 중복 병합 발언 안에서 각 세부 표현을 검색했습니다.')];
    const refs:CitationRef[]=[];
    let aiMatched=0;
    const rows:string[][]=[];
    for(const parent of ranking.parents){
      const c=CONCEPTS.find(c=>c.id===parent.id);if(!c)continue;
      const hits=collect({...p,concepts:[c],orgs:[],events:[],phrases:[],residualTerms:[],focusTerms:{},dateFrom:ranking.from,dateTo:ranking.to,intent:'direct_quote',wantsRecent:false,wantsPast:false});
      const defaults=(c.facets?.length?c.facets.map(f=>({parent:c.id,label:f.label,terms:f.terms.map(t=>Array.isArray(t)?t.join('+'):t)})):c.core.slice(0,10).map(t=>({parent:c.id,label:Array.isArray(t)?t.join('·'):t,terms:[Array.isArray(t)?t.join('+'):t]})));
      const aiForParent=ai.filter(x=>x.parent===c.id);
      const calc=(defs:typeof defaults)=>defs.map(f=>({f,hits:hits.filter(h=>f.terms.some(t=>t.split('+').every(k=>hasTerm(h.text,k))))})).filter(x=>x.hits.length).sort((a,b)=>b.hits.length-a.hits.length||a.f.label.localeCompare(b.f.label,'ko'));
      const aiRows=calc(aiForParent);
      const chosen=aiRows.length?aiRows:calc(defaults);
      aiMatched+=aiRows.length;
      for(const row of chosen.slice(0,8)){
        const h=[...row.hits].sort((a,b)=>b.e.date.localeCompare(a.e.date))[0];
        let n=refs.find(x=>x.evidenceId===h.e.id&&x.excerpt===h.text)?.n;
        if(!n){n=refs.length+1;refs.push(citation(h.e,h.text,n));}
        rows.push([c.label+' ('+hits.length+'건)',row.f.label,row.hits.length+'건','['+n+']']);
      }
      if(!chosen.length)rows.push([c.label+' ('+hits.length+'건)','세부 표현 확인되지 않음','—','—']);
    }
    blocks.push({type:'table',columns:['상위 정책','세부 주제','발언 수','대표 출처'],rows,note:'상위 주제 안에서 실제 발언을 재검색한 결과입니다. 세부 주제끼리 중복될 수 있고 일부 발언은 분류되지 않으므로 합계가 상위 건수와 일치하지 않을 수 있습니다.'});
    if(aiMatched)blocks.unshift(paragraph('AI가 제안한 세부 분류 중 실제 발언으로 확인된 항목을 표시했습니다. AI가 숫자를 생성하지 않았으며, 일부 주제는 등록 분류를 보완 사용했습니다.'));
    else blocks.unshift(paragraph('등록 정책 사전의 세부 분류를 적용했습니다. AI 분류가 적용되지 않은 경우에도 실제 발언을 재집계합니다.'));
    const a=base(q,'정책 세부 발언 분석',blocks,refs,prev,!refs.length);
    a.usedContext=true;a.context.policyRanking=ranking;a.context.dateFrom=ranking.from;a.context.dateTo=ranking.to;a.context.policySubtopics=undefined;
    a.resolvedQuery=prev?.resolvedQuery+' — 정책 세분화';a.context.resolvedQuery=a.resolvedQuery;
    a.followUps=['수출·통상 관련 발언을 보여줘','부동산 정책 관련 발언을 보여줘'];
    return a;
  };

  const comparePeriods=(q:string,prev?:ConversationContextState|null):ComposedAnswer|null=>{
    const prior=previousComparison(prev);
    const narrower=prior?refinementTerm(q):undefined;
    if(!isPeriodComparison(q)&&!narrower)return null;
    const p=planQuery(narrower||q,index.maxDate,prev);
    const focus=narrower||(/주택\s*가격|집값|아파트\s*(?:값|가격)|부동산\s*가격/.test(q)&&p.concepts.some(c=>c.id==='housing')?(q.match(/주택\s*가격|집값|아파트\s*(?:값|가격)|부동산\s*가격/)?.[0]):undefined);
    if(narrower&&prior){
      // A refinement is a filter on the previous comparison, not a new unrelated search.
      p.concepts=CONCEPTS.filter(c=>prior.conceptIds.includes(c.id));
    }
    if(!p.concepts.length&&prev?.conceptIds.length)p.concepts=CONCEPTS.filter(c=>prev.conceptIds.includes(c.id));
    if(!p.concepts.length&&!p.residualTerms.length)return null;
    const topic=focus||p.concepts.map(c=>c.label).join('·')||p.residualTerms.join(' ');
    const earlyStart=narrower&&prior?prior.earlyFrom:'2025-06-04';
    const earlyEnd=narrower&&prior?prior.earlyTo:'2025-09-30';
    const recentStart=narrower&&prior?prior.recentFrom:day(index.maxDate,-89);
    const recentEnd=narrower&&prior?prior.recentTo:index.maxDate;
    const scope={...p,focusTerms:{},residualTerms:p.concepts.length?[]:p.residualTerms,wantsPast:false,wantsRecent:false,intent:'direct_quote' as const};
    const early=collect({...scope,dateFrom:earlyStart,dateTo:earlyEnd},focus);
    const recent=collect({...scope,dateFrom:recentStart,dateTo:recentEnd},focus);
    const days=(from:string,to:string)=>Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
    const facets=(hits:Hit[])=>{
      const counts=new Map<string,number>();
      for(const h of hits)for(const c of p.concepts){
        for(const f of c.facets||[]){
          if(f.terms.some(t=>Array.isArray(t)?t.every(k=>hasTerm(h.text,k)):hasTerm(h.text,t)))counts.set(f.label,(counts.get(f.label)||0)+1);
        }
      }
      if(!counts.size)for(const h of hits)for(const k of new Set(h.e.p.kw||[]))if(k.length>=2&&hasTerm(h.text,k))counts.set(k,(counts.get(k)||0)+1);
      return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,n])=>k+' '+n+'건').join(' · ')||'확인되지 않음';
    };
    const refs:CitationRef[]=[];const blocks:AnswerBlock[]=[
      paragraph(topic+' 관련 발언을 '+(narrower?'직전 비교의 두 기간을 그대로 유지해 세부 주제로 좁혀':'취임 초기와 최신 자료 기준 최근 90일로 나눠')+' 비교했습니다.'+(focus?' 실제 발언 문장에 세부 검색 표현이 포함된 경우만 집계했습니다.':'')),
      {type:'table',columns:['구분','취임 초기','최근 90일'],rows:[['기간',earlyStart+' ~ '+earlyEnd,recentStart+' ~ '+recentEnd],['관련 발언',early.length+'건',recent.length+'건'],['하루 평균',(early.length/days(earlyStart,earlyEnd)).toFixed(2)+'건',(recent.length/days(recentStart,recentEnd)).toFixed(2)+'건'],['주요 주제·핵심어',facets(early),facets(recent)]],note:'중복 병합된 공개 발언 기준. 동일 발언에서 여러 핵심어가 집계될 수 있습니다.'}
    ];
    for(const [label,hits] of [['취임 초기',early],['최근 90일',recent]] as const){
      blocks.push({type:'heading',text:label+' 대표 발언'});
      if(!hits.length){blocks.push(paragraph('이 기간에 확인되는 관련 발언이 없습니다.'));continue;}
      const newest=[...hits].sort((a,b)=>b.e.date.localeCompare(a.e.date));
      const pool=[hits[0],newest[0],...hits,...newest];const seen=new Set<string>(),docs=new Map<string,number>();let selected=0;
      for(const h of pool){if(selected>=12||seen.has(h.segment)||(docs.get(h.e.docId)||0)>=2)continue;seen.add(h.segment);docs.set(h.e.docId,(docs.get(h.e.docId)||0)+1);
        const c={...citation(h.e,h.text,refs.length+1),quotable:h.quotable};refs.push(c);if(selected<2)blocks.push(blockFor(c,h.quotable));selected++;
      }
    }
    blocks.push(paragraph('공개 발언의 빈도와 강조점 비교입니다. 표현의 차이만으로 정책 입장이 바뀌었다고 단정할 수는 없습니다.'));
    const a=base(q,topic,blocks,refs,prev,!refs.length);
    a.usedContext=!!narrower||a.usedContext;a.intent='compare';a.resolvedQuery=topic+' 발언을 취임 초기와 최근으로 비교해줘';
    a.context={...a.context,conceptIds:p.concepts.map(c=>c.id),intent:'compare',resolvedQuery:a.resolvedQuery,dateFrom:undefined,dateTo:undefined,periodComparison:{earlyFrom:earlyStart,earlyTo:earlyEnd,recentFrom:recentStart,recentTo:recentEnd,conceptIds:p.concepts.map(c=>c.id),focus},lastAnswer:snapshot(a)};
    a.followUps=['이전 발언과 달라진 점은?','의미는?','맥락은?'];return a;
  };

  const briefing=(q:string,prev?:ConversationContextState|null):ComposedAnswer|null=>{
    if(!/브리핑|(?:오늘|이번\s*주|이번\s*달|최근\s*7일|최근\s*30일).*주요\s*발언.*(?:정리|요약)/.test(q))return null;
    const p=planQuery(q,index.maxDate,prev);
    if(p.searchSource)return null;
    const daily=/오늘|일일|데일리/.test(q);const now=daily?today():index.maxDate;
    const end=daily?now:p.dateTo||index.maxDate;
    const n=/월간|이번\s*달|30일/.test(q)?30:/주간|이번\s*주|7일/.test(q)?7:1;
    let start=p.dateFrom||day(end,1-n);
    if(/이번\s*주/.test(q)){const weekday=(new Date(Date.parse(now)).getUTCDay()+6)%7;start=day(now,-weekday);}
    const economic=/경제|금융/.test(q);
    const candidates=index.evidence.filter(e=>e.date>=start&&e.date<=end&&(!economic||e.p.cat.some(c=>['경제','금융','자본시장','재정·조세','부동산','산업','AI·과학기술'].includes(c))));
    const picks:Hit[]=[];const seen=new Set<string>();const docs=new Set<string>();
    for(const e of [...candidates].sort((a,b)=>b.date.localeCompare(a.date)||Number(b.p.dir)-Number(a.p.dir)||b.trust-a.trust)){
      const sid=segments().segmentOf.get(e.id)||e.id;
      if(seen.has(sid)||docs.has(e.docId))continue;
      const s=e.quoteSentences[0]||e.reportSentences[0];
      if(!s||s.length<24)continue;
      seen.add(sid);docs.add(e.docId);picks.push({e,text:s,quotable:!!e.quoteSentences.length,segment:sid});if(picks.length>=5)break;
    }
    const refs=picks.map((h,i)=>citation(h.e,h.text,i+1));
    const intro=refs.length?start+' ~ '+end+' 공개 자료의 주요 발언입니다. 최신 발언과 정책 지시를 우선했습니다.':'요청 기간('+start+' ~ '+end+')의 수집 자료가 아직 없습니다. 검색 가능한 최신 발언일은 '+index.maxDate+'입니다.';
    const blocks:AnswerBlock[]=[paragraph(intro)];
    picks.forEach((h,i)=>{blocks.push({type:'heading',text:h.e.p.title});blocks.push(blockFor(refs[i],h.quotable));});
    return base(q,'정책 브리핑',blocks,refs,prev,!refs.length);
  };

  const multi=(q:string,prev?:ConversationContextState|null):ComposedAnswer|null=>{
    if(!/(?:그리고|하고|했고|하고,|또한|및|[?;])/.test(q))return null;
    if(!/비교|변화|달라|시행|이행|추진|표로|요약|브리핑|발언\s*빈도/.test(q))return null;
    const clauses=q.split(/(?:[?;]\s*|,\s*|\s+그리고\s+|\s+또한\s+|\s*했[고으며]+\s+)/).map(s=>s.trim()).filter(s=>s.length>3);
    if(clauses.length<2||clauses.length>3)return null;
    const refs:CitationRef[]=[];const blocks:AnswerBlock[]=[];let context=prev;let first:ComposedAnswer|undefined;
    for(let part of clauses){
      if(context&&!detectConcepts(part).length&&!/^(그|이|과거|예전|이전|최근)/.test(part))part=context.topicLabel+' 관련 '+part;
      const a=run(part,context);first=first||a;context=a.context;
      blocks.push({type:'heading',text:part});
      const m=new Map<number,number>();
      for(const c of a.citations){let n=refs.find(x=>x.evidenceId===c.evidenceId)?.n;if(!n){n=refs.length+1;refs.push({...c,n});}m.set(c.n,n);}
      const known=new Set(blocks.filter(b=>b.type==='quotation'||b.type==='report').map(b=>b.text));
      blocks.push(...a.blocks.filter(b=>b.type!=='link_row'&&(!(b.type==='quotation'||b.type==='report')||!known.has(b.text))).map(b=>renumber(b,m)));
    }
    if(!refs.length)return null;
    const a=base(q,first?.topicLabel||'복합 질문',blocks,refs,prev);
    if(first)a.context={...first.context,resolvedQuery:q,evidenceIds:refs.map(c=>c.evidenceId),lastAnswer:snapshot(a)};
    return a;
  };

  return (q:string,prev?:ConversationContextState|null, allowMulti=true):ComposedAnswer|null=>
    metricMeaning(q,prev)||interpretationWithoutTopic(q,prev)||breakdown(q,prev)||comparePeriods(q,prev)||countryAnswer(q,prev)||(allowMulti?multi(q,prev):null)||transform(q,prev)||briefing(q,prev)||metrics(q,prev);
}
