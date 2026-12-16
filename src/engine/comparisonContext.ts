import type {ConversationContextState,PeriodComparison} from './types';
export const isPeriodComparison=(q:string)=>/(?:취임\s*초기|취임\s*직후|초기\s*발언)/.test(q)&&/(?:비교|차이|변화|달라)/.test(q);
export function previousComparison(prev?:ConversationContextState|null):PeriodComparison|undefined {
 if(prev?.periodComparison)return prev.periodComparison;
 const t=prev?.lastAnswer?.blocks.find(b=>b.type==='table'&&b.columns.includes('취임 초기')&&b.columns.includes('최근 90일'));
 if(t?.type!=='table')return;
 const row=t.rows.find(r=>r[0]==='기간');const dates=row?.slice(1).map(s=>s.match(/\d{4}-\d{2}-\d{2}/g));
 if(dates?.length===2&&dates[0]?.length===2&&dates[1]?.length===2)return {earlyFrom:dates[0][0],earlyTo:dates[0][1],recentFrom:dates[1][0],recentTo:dates[1][1],conceptIds:prev?.conceptIds||[],focus:undefined};
}
export function refinementTerm(q:string):string|undefined {
 const s=q.trim().replace(/[?？!.]+$/,'').replace(/^(?:그럼|그러면|그렇다면)\s*/,'').trim();
 const m=s.match(/^(.{1,45}?)(?:\s*(?:에\s*대해서만|에\s*한정해서|으로|로|만)\s*(?:좁히면|좁혀(?:서|줘|봐)?|한정하면|한정해(?:줘)?|바꾸면|바꿔(?:줘)?|보면|비교하면|비교해(?:줘)?|다시\s*보면)|\s*(?:에\s*초점을\s*맞추면|만은|만))$/);
 return m?.[1].trim()||undefined;
}
export const comparisonRefinement=(q:string,prev?:ConversationContextState|null)=>!!previousComparison(prev)&&!!refinementTerm(q);
// The program name can appear with or without the policy-area prefix in a follow-up.
export const couponFocusPattern = /^(?:재정정책|재정·예산)?(?:(?:민생회복)?소비쿠폰|민생회복지원금)$/;
export const isCouponFocus = (term: string): boolean =>
  couponFocusPattern.test((refinementTerm(term) || term).replace(/\s/g, ''));
export const couponTerms = ['소비쿠폰', '소비 쿠폰', '민생회복지원금', '민생회복 지원금', '민생 회복지원금', '민생 회복 지원금'];
export function focusAliases(term:string):string[]{
 const k=term.replace(/\s/g,'');
 if(isCouponFocus(term))return [...couponTerms];
 if(/^(?:주택가격|집값|아파트값|아파트가격|부동산가격)$/.test(k))return ['주택가격','주택 가격','집값','아파트값','아파트 가격','아파트가격','부동산 가격','부동산가격'];
 return [...new Set([term,k])];
}
export function focusedMatch(text:string,term:string):boolean{
 const s=text.replace(/\s/g,'');
 return focusAliases(term).some(t=>s.includes(t.replace(/\s/g,'')));
}
