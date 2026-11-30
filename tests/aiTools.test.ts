/**
 * AI ON 도구 실행기 테스트: AI가 만든 계획을 데이터 엔진이 검증·실행하는지 (실제 공개 발언 데이터)
 * 후속 질문의 조건 변경은 '직전 계획 + 바뀐 항목'으로 표현된다. 여기서는 계획을 고정해 엔진 쪽 책임만 검증한다.
 */
import { describe, expect, it, vi } from 'vitest';
import { aiToolAnswer, ensureAnalysisIntent } from '../src/aiClient';
import fs from 'node:fs';
import path from 'node:path';
import { createEngine } from '../src/engine';
import { validatePlan } from '../src/engine/analysisPlan';
import type { ComposedAnswer } from '../src/engine/types';

const corpus = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../public/data/search_corpus.json'), 'utf-8')).paragraphs;
const engine = createEngine({ paragraphs: corpus, trackers: [], stats: [] });
const P = (o: Record<string, unknown>) => ({ operation: 'search', topic: '', focus: '', entities: [], granularity: 'total', from: '', to: '', periods: [], sources: 'all', goal: 'show', analysis: false, ...o });
const table = (a: ComposedAnswer) => a.blocks.find((b) => b.type === 'table') as { rows: string[][]; columns: string[] } | undefined;

describe('계획 검증', () => {
  it('허용되지 않은 작업·형식은 거부하고 날짜를 자료 범위로 보정한다', () => {
    expect(validatePlan({ operation: 'run_code' }, '2025-06-04', '2026-11-29')).toBeNull();
    expect(validatePlan(P({ operation: 'compare_entities', entities: [] }), '2025-06-04', '2026-11-29')).toBeNull();
    const p = validatePlan(P({ topic: '부동산', from: '2020-01-01', to: '2030-01-01' }), '2025-06-04', '2026-11-29');
    expect(p?.from).toBe('2025-06-04');
    expect(p?.to).toBe('2026-11-29');
  });
});

describe('사례 A: 국가 비교 후속', () => {
  it('일본을 추가해도 미국·중국 비교가 유지되고 건수는 프로그램이 계산한다', () => {
    const a1 = engine.execute('미국과 중국 중 더 많이 언급한 나라는?', P({ operation: 'compare_entities', entities: ['미국', '중국'] }), null)!;
    const a2 = engine.execute('일본까지 포함하면?', P({ operation: 'compare_entities', entities: ['미국', '중국', '일본'] }), a1.context)!;
    const names = table(a2)!.rows.map((r) => r[1]);
    expect(names.sort()).toEqual(['미국', '일본', '중국']);
    const usCount1 = table(a1)!.rows.find((r) => r[1] === '미국')![2];
    const usCount2 = table(a2)!.rows.find((r) => r[1] === '미국')![2];
    expect(usCount1).toBe(usCount2);
    const a3 = engine.execute('월별로 보여줘', P({ operation: 'compare_entities', entities: ['미국', '중국', '일본'], granularity: 'monthly' }), a2.context)!;
    expect(table(a3)!.columns).toEqual(['월', ...(a3.context.analysisState!.facts.entities as { name: string }[]).map((e) => e.name)]);
  });
});

describe('사례 B: 정책 순위 → 세분화', () => {
  it('세분화는 같은 순위표를 반복하지 않고 직전 상위 주제를 세부 주제로 다시 집계한다', () => {
    const a1 = engine.execute('가장 많이 언급한 경제 정책은?', P({ operation: 'rank_topics', topic: '경제' }), null)!;
    const a2 = engine.execute('좀 더 세분화해줘', P({ operation: 'breakdown', topic: '경제' }), a1.context)!;
    expect(table(a2)!.columns).toEqual(['상위 주제', '세부 주제', '발언 수']);
    const top = (a1.context.analysisState!.facts.ranking as { label: string }[])[0].label;
    expect(table(a2)!.rows.some((r) => r[0] === top)).toBe(true);
  });
});

describe('사례 C·F: 기간 비교 조건 유지', () => {
  it('주택가격으로 좁혀도 두 기간 비교가 유지되고 건수는 좁아진다', () => {
    const a1 = engine.execute('부동산 발언을 취임 초기와 최근으로 비교해줘', P({ operation: 'compare_periods', topic: '부동산' }), null)!;
    const a2 = engine.execute('주택가격으로 좁히면?', P({ operation: 'compare_periods', topic: '부동산', focus: '주택가격' }), a1.context)!;
    expect(table(a2)!.rows.length).toBe(2);
    const n = (a: ComposedAnswer) => table(a)!.rows.reduce((s, r) => s + Number(r[2].replace('건', '')), 0);
    expect(n(a2)).toBeLessThan(n(a1));
    for (const b of a2.blocks) if (b.type === 'quotation' || b.type === 'report') expect(b.text.replace(/\s/g, '')).toMatch(/주택가격|집값|아파트|부동산가격/);
  });
});

describe('사례 D·E: 월별 빈도', () => {
  it('최다·최신 월은 프로그램이 계산해 facts로 넘기고, AI에 넘길 근거는 집중 시기 발언을 포함한다', () => {
    const a = engine.execute('부동산 월별 발언 빈도는?', P({ operation: 'trend', topic: '부동산' }), null)!;
    const f = a.context.analysisState!.facts as { peakMonth: string; peakCount: number; months: { m: string; n: number }[] };
    expect(Math.max(...f.months.map((x) => x.n))).toBe(f.peakCount);
    expect(a.analysisEvidence!.some((c) => c.date.startsWith(f.peakMonth))).toBe(true);
    expect(a.analysisEvidence!.length).toBeLessThanOrEqual(24);
  });
  it('근거가 없는 주제는 근거 없음으로 끝난다 (AI 재계획 대상)', () => {
    const a = engine.execute('화성 탐사', P({ topic: '화성 탐사 계획' }), null)!;
    expect(a.noEvidence).toBe(true);
  });
});

describe('도구 간 집계 일관성', () => {
  it('같은 주제는 순위표와 월별 빈도의 총계가 같다', () => {
    const r = engine.execute('경제 순위', P({ operation: 'rank_topics', topic: '경제' }), null)!;
    const row = (r.context.analysisState!.facts.ranking as { label: string; count: number }[]).find((x) => x.label === '부동산 정책')!;
    const t = engine.execute('부동산 정책 월별', P({ operation: 'trend', topic: '부동산 정책' }), null)!;
    expect((t.context.analysisState!.facts as { total: number }).total).toBe(row.count);
  });
});


describe('AI 계획 확장: 검색 표현과 세부 분류',()=>{
 it('검증되지 않은 형식과 일반 표현을 제외하고 동의 표현만 제한적으로 받는다',()=>{
  const p=validatePlan(P({topic:'부동산',focus:'주택가격',aliases:['집값','정책','.*','주택+가격','집값','a'],subtopics:[{parent:'부동산',label:'임의',terms:['집값']}]}),'2025-06-04','2026-11-29');
  expect(p?.aliases).toEqual(['집값','주택+가격']);expect(p?.subtopics).toEqual([]);
 });
 it('AI 세부 분류를 상위 주제의 실제 발언으로만 재집계한다',()=>{
  const a=engine.execute('부동산 세분화',P({operation:'breakdown',topic:'부동산',entities:['부동산'],subtopics:[{parent:'부동산',label:'가격 조정',terms:['집값','주택가격']},{parent:'부동산',label:'가짜 주제',terms:['달나라초콜릿무역']}]}),null)!;
  expect(table(a)!.rows.some(r=>r[1]==='가격 조정')).toBe(true);
  expect(table(a)!.rows.some(r=>r[1]==='가짜 주제')).toBe(false);
  expect(a.context.analysisState?.facts.classificationMode).toBe('ai_verified');
 });
 it('등록 주제의 총계는 AI가 제안한 임의 표현으로 넓히지 않는다',()=>{
  const a=engine.execute('부동산',P({operation:'trend',topic:'부동산'}),null)!;
  const b=engine.execute('부동산',P({operation:'trend',topic:'부동산',aliases:['반도체','인공지능']}),null)!;
  expect(a.context.analysisState?.facts.total).toEqual(b.context.analysisState?.facts.total);
 });
 it('시기별 비교의 대표 발언은 근거가 있는 각 기간을 포함한다',()=>{
  const a=engine.execute('부동산 비교',P({operation:'compare_periods',topic:'부동산'}),null)!;
  const periods=a.context.analysisState!.facts.periods as {from:string;to:string;count:number}[];
  for(const p of periods.filter(p=>p.count>0))expect(a.citations.some(c=>c.date>=p.from&&c.date<=p.to)).toBe(true);
 });
});


describe('AI 검색 확장과 복구',()=>{
 it('세부 주제 확장에도 기간과 출처 제한을 유지한다',()=>{
  const a=engine.execute('주거가격',P({topic:'부동산',focus:'주거 자산의 가격흐름',aliases:['집값','주택가격'],from:'2026-11-01',to:'2026-11-29',sources:'direct'}),null)!;
  expect(a.noEvidence).toBe(false);
  expect(a.analysisEvidence!.every(c=>c.date>='2026-11-01'&&c.date<='2026-11-29'&&c.quotable)).toBe(true);
  expect(a.analysisEvidence!.every(c=>/집값|주택\s*가격|주거 자산의 가격흐름/.test(c.excerpt))).toBe(true);
 });
 it('근거 부족 재계획에서 주제·기간·출처를 바꾸지 않고 실제 호출을 최대 3회로 제한한다',async()=>{
  vi.stubGlobal('location',{hostname:'localhost'});
  const initial=P({topic:'부동산',focus:'주거 자산의 가격흐름',from:'2026-11-01',to:'2026-11-29',sources:'direct',analysis:true,goal:'meaning'});
  const replies=[{plan:initial},{plan:P({topic:'경제',from:'',to:'',sources:'all',aliases:['집값','주택가격']})},{sections:[{heading:'의미',text:'주거 시장의 안정성을 강조한다.',sources:[1]}],followUps:[]}];
  const fetcher=vi.fn(async()=>new Response(JSON.stringify(replies.shift()||{}),{status:200,headers:{'Content-Type':'application/json'}}));vi.stubGlobal('fetch',fetcher);
  try{
   const a=await aiToolAnswer('주거 자산의 가격흐름을 분석해줘',null,{min:engine.index.minDate,max:engine.index.maxDate},async(p)=>engine.execute('테스트',p,null),async()=>null);
   expect(a?.context.analysisState?.plan.topic).toBe('부동산');
   expect(a?.context.analysisState?.plan.from).toBe('2026-11-01');
   expect(a?.context.analysisState?.plan.sources).toBe('direct');
   expect(a?.noEvidence).toBe(false);expect(a?.aiUsage?.calls).toBeLessThanOrEqual(3);expect(fetcher.mock.calls.length).toBeLessThanOrEqual(3);
  }finally{vi.unstubAllGlobals();}
 });
 it('계획 호출 두 번 실패해도 이전 의미 질문은 직전 조건으로 실행한다',async()=>{
  const prior=engine.execute('부동산 월별',P({operation:'trend',topic:'부동산'}),null)!;
  vi.stubGlobal('location',{hostname:'localhost'});let n=0;
  const f=vi.fn(async()=>++n<=2?new Response('{}',{status:503}):new Response(JSON.stringify({sections:[{heading:'의미',text:'주거 안정과 공급 정책이 함께 등장한다.',sources:[1]}],followUps:[]}),{status:200}));vi.stubGlobal('fetch',f);
  try{const a=await aiToolAnswer('의미는?',prior.context,{min:engine.index.minDate,max:engine.index.maxDate},async(p)=>engine.execute('의미는?',p,prior.context),async()=>null);
   expect(a?.context.analysisState?.plan.operation).toBe('trend');expect(a?.context.analysisState?.plan.topic).toBe('부동산');expect(a?.aiUsage?.calls).toBe(3);expect(f).toHaveBeenCalledTimes(3);
  }finally{vi.unstubAllGlobals();}
 });
});


describe('핵심 답변·근거 선별',()=>{
 it('AI ON의 내용 질문은 잘못 분류된 단순 조회도 해석으로 전환한다',()=>{
  const p=P({topic:'부동산'});
  expect(ensureAnalysisIntent('이재명 대통령의 부동산 정책 방향은?',p)).toMatchObject({analysis:true,goal:'meaning'});
  expect(ensureAnalysisIntent('그래서 대책을 내놓는데?',p)).toMatchObject({analysis:true});
  expect(ensureAnalysisIntent('실제 발언 원문만',p)).toMatchObject({analysis:false});
 });
 it('대표 발언의 단순 신발 농담을 제거하고 핵심 답변부터 배치한다',async()=>{
  const initial=P({topic:'부동산',analysis:true,goal:'meaning',evidenceTerms:['주택 공급','공공주택','전월세 대책']});
  const a=engine.execute('대책은?',initial,null)!;
  expect(a.analysisEvidence?.some(c=>/신발\(밑창\)|등산화를 바라보며/.test(c.excerpt))).toBe(false);
  const selected=a.analysisEvidence![0];
  vi.stubGlobal('location',{hostname:'localhost'});
  const replies=[{plan:initial},{sections:[{heading:'대책',text:'주택 공급과 관련한 방향을 밝혔다.',sources:[selected.n]}],evidenceOrder:[selected.n],researchTerms:[],followUps:[]}];
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify(replies.shift()||{}),{status:200})));
  try{
    const b=await aiToolAnswer('대책은?',null,{min:engine.index.minDate,max:engine.index.maxDate},async p=>engine.execute('대책은?',p,null),async()=>null);
    expect(b?.blocks[0]).toMatchObject({type:'heading',text:'핵심 답변'});
    expect(b?.blocks[1].type).toBe('paragraph');
    const shown=b?.blocks.filter(x=>x.type==='quotation'||x.type==='report')||[];
    expect(shown.length).toBe(1);
    expect(shown[0]).toMatchObject({text:selected.excerpt,cite:selected.n});
    expect(b?.aiUsage?.calls).toBe(2);
  }finally{vi.unstubAllGlobals();}
 });
 it('추가 취재는 같은 검색 조건에서만 실행하고 API 3회 이내로 마친다',async()=>{
  const initial=P({topic:'부동산',from:'2026-02-01',to:'2026-11-29',sources:'all',analysis:true,goal:'meaning',evidenceTerms:['주택 공급']});
  const first=engine.execute('대책은?',initial,null)!;
  const selected=first.analysisEvidence![0];
  const more=engine.execute('대책은?',{...initial,evidenceTerms:['공공주택','다주택']},null)!;
  const plans:unknown[]=[];
  vi.stubGlobal('location',{hostname:'localhost'});
  const replies=[{plan:initial},{sections:[{heading:'핵심',text:'주택 공급을 언급했다.',sources:[selected.n]}],evidenceOrder:[selected.n],researchTerms:['공공주택','다주택'],followUps:[]},{sections:[{heading:'핵심',text:'공공주택 정책과 공급 방향을 함께 검토한다.',sources:[selected.n]}],evidenceOrder:[selected.n],researchTerms:[],followUps:[]}];
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify(replies.shift()||{}),{status:200})));
  try{
    const a=await aiToolAnswer('대책은?',null,{min:engine.index.minDate,max:engine.index.maxDate},async p=>{plans.push(p);return plans.length===1?first:more;},async()=>null);
    expect(plans.length).toBe(2);expect(plans[1]).toMatchObject({topic:'부동산',from:'2026-02-01',to:'2026-11-29',sources:'all',operation:'search'});
    expect(a?.aiUsage?.calls).toBeLessThanOrEqual(3);
  }finally{vi.unstubAllGlobals();}
 });
});
