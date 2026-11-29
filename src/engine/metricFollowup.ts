import type {AnswerBlock,ConversationContextState} from './types';
export const isInterpretationFollowup=(q:string)=>/^(?:(?:이|그|위|직전|앞선)\s*(?:통계|결과|수치|그래프|표|발언|내용)(?:의|가|은|는)?\s*)?(?:(?:정책적\s*)?(?:의미|맥락|시사점|함의|해석|배경|의중|의도)(?:은|는|가|이|을|를)?(?:\s*(?:무엇인가요|뭐야|뭔가요|어때|설명해줘|분석해줘|해줘|판단해봐))?|왜\s*(?:이렇게\s*)?(?:늘었|줄었|많았|적었|증가했|감소했|급증했|집중됐)(?:나요|어|는지)?|왜\s*(?:그럴까|그런가요|그런거야)?)[?？!.\s]*$/i.test(q.trim());
export const priorMetrics=(prev?:ConversationContextState|null)=>(prev?.lastAnswer?.blocks||[]).filter((b):b is Extract<AnswerBlock,{type:'table'|'chart'}>=>b.type==='table'||b.type==='chart');
export const isMetricFollowup=(q:string,prev?:ConversationContextState|null)=>isInterpretationFollowup(q)&&priorMetrics(prev).length>0;
