import type {AnswerBlock,ConversationContextState} from './types';
export const isInterpretationFollowup=(q:string)=>/^(?:(?:이|그|위|직전|앞선)\s*(?:통계|결과|수치|그래프|표|발언|내용)(?:의|가|은|는)?\s*)?(?:(?:정책적\s*)?(?:의미|맥락|시사점|함의|해석|배경|의중|의도)(?:은|는|가|이|을|를)?(?:\s*(?:무엇인가요|뭐야|뭔가요|어때|설명해줘|분석해줘|해줘|판단해봐))?|왜\s*(?:이렇게\s*)?(?:늘었|줄었|많았|적었|증가했|감소했|급증했|집중됐)(?:나요|어|는지)?|왜\s*(?:그럴까|그런가요|그런거야)?)[?？!.\s]*$/i.test(q.trim());
export const priorMetrics=(prev?:ConversationContextState|null)=>(prev?.lastAnswer?.blocks||[]).filter((b):b is Extract<AnswerBlock,{type:'table'|'chart'}>=>b.type==='table'||b.type==='chart');
export const isMetricFollowup=(q:string,prev?:ConversationContextState|null)=>isInterpretationFollowup(q)&&priorMetrics(prev).length>0;

/** Numbers are produced by the local engine, never by a language model. */
export const isDirectFrequency=(q:string)=>/월별|언급\s*(?:빈도|횟수|건수|순위)|발언\s*(?:빈도|횟수|건수|순위)|가장\s*(?:많이|자주)\s*(?:언급|발언)|가장\s*많았던\s*달/.test(q)&&!/의미|해석|맥락|시사점|함의|배경|이유|왜|원인/.test(q);
export function chartFacts(b:Extract<AnswerBlock,{type:'chart'}>):string{
 const pts=b.points;if(!pts.length)return '';
 const peak=pts.reduce((x,y)=>y.value>x.value?y:x),latest=pts[pts.length-1],before=pts[pts.length-2];
 const peaks=pts.filter(p=>p.value===peak.value).map(p=>p.label).join('·');
 const total=pts.reduce((n,p)=>n+p.value,0);
 return b.caption+' — 전체 '+total.toLocaleString('ko-KR')+b.unit+', 최다 '+peaks+' '+peak.display+', 최신 '+latest.label+' '+latest.display+(before?', 직전 '+before.label+' '+before.display:'')+'.';
}
export const cleanAiText=(s:string)=>s.replace(/(?:\[\s*(?:출처\s*)?\d+(?:\s*[,·]\s*\d+)*\s*\])+|【\s*\d+\s*】/g,'').trim();
/** Frequency interpretation must not restate counts/rankings; facts are separately rendered from the chart. */
export const chartInterpretationSafe=(s:string)=>!/(?:\d[\d,.]*\s*(?:건|회|번|%|퍼센트|배)|[가-힣]+\s*(?:건|회)\s*(?:으로|에\s*달)|최다|최고치|최댓값|최저치|가장\s*(?:많|적|높|낮)|두\s*번째\s*(?:많|적)|\d+\s*위|역대\s*최고|전월\s*대비)/.test(s);
