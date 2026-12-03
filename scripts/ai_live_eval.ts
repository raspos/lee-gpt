/**
 * 실제 API 대화 테스트: 배포된 AI 게이트웨이(plan_v2·analyze) + 로컬 데이터 엔진으로 앱과 같은 흐름을 실행한다.
 * 실행: npx vite-node scripts/ai_live_eval.ts [출력 파일]
 * 질문 원문은 결과 파일에만 남고 서버는 저장하지 않는다.
 */
import fs from 'node:fs';
import { createEngine } from '../src/engine';
import type { ComposedAnswer, ConversationContextState } from '../src/engine/types';

const API = process.env.LEE_AI_API || 'https://lee-gpt-ai.onrender.com/api/ai';
const realFetch = globalThis.fetch;
(globalThis as any).location = { hostname: 'localhost' };
globalThis.fetch = ((url: any, init?: any) => {
  const u = String(url).startsWith('/api/ai') ? API + String(url).slice('/api/ai'.length) : url;
  return realFetch(u, { ...init, headers: { ...(init?.headers || {}), Origin: 'https://leegpt.databrew.co.kr' } });
}) as typeof fetch;

const { aiToolAnswer } = await import('../src/aiClient');
const corpus = JSON.parse(fs.readFileSync('public/data/search_corpus.json', 'utf-8')).paragraphs;
const engine = createEngine({ paragraphs: corpus, trackers: JSON.parse(fs.readFileSync('public/data/tracker.json', 'utf-8')).policies, stats: [] });
const range = { min: engine.index.minDate, max: engine.index.maxDate };

const CONVERSATIONS: Record<string, string[]> = {
  A: ['미국과 중국 중 더 많이 언급한 나라는?', '일본까지 포함하면?', '월별로 보여줘.', '의미는?'],
  B: ['대통령이 가장 많이 언급한 경제 정책은?', '좀 더 세분화해줘.', '부동산만 자세히 분석해줘.', '최근 3개월은?'],
  C: ['부동산 발언을 취임 초기와 최근으로 비교해줘.', '주택가격으로 좁히면?', '의미는?', '주택 공급으로 바꾸면?'],
  D: ['지역 균형발전에 대한 구상은?', '과거 발언도 보여줘.', '최근 발언과 비교해줘.', '정책적으로 어떤 의미인가?'],
  E: ['부동산 월별 발언 빈도는?', '의미는?', '발언이 가장 많았던 달의 핵심 발언은?', '최근과 비교하면?'],
  F: ['부동산 월별 발언 빈도는?', '그래서 대책이 언제 나온대?', '의미는?'],
  // 같은 의미, 다른 표현
  A2: ['중국이랑 미국 중 어디를 더 자주 얘기했어?', '러시아도 넣어봐', '이걸 달마다 나눠서'],
  C2: ['취임 직후랑 요즘 부동산 얘기 비교', '집값만 놓고 보면?', '왜 이런 차이가 있을까?'],
};

const text = (a: ComposedAnswer) =>
  a.blocks
    .map((b) => {
      if (b.type === 'paragraph') return b.segments.map((s) => (s.t === 'text' ? s.text : `[${s.n}]`)).join('');
      if (b.type === 'heading') return `## ${b.text}`;
      if (b.type === 'table') return `[표] ${b.caption || ''}\n` + b.rows.slice(0, 12).map((r) => '  ' + r.join(' | ')).join('\n');
      if (b.type === 'chart') return `[차트] ${b.caption}: ` + b.points.map((p) => `${p.label} ${p.display}`).join(', ');
      if (b.type === 'quotation') return `> “${b.text}” [${b.cite}] (${b.meta})`;
      if (b.type === 'report') return `> (전언) ${b.text} [${b.cite}] (${b.meta})`;
      if (b.type === 'uncertainty_notice') return `! ${b.text}`;
      return '';
    })
    .join('\n');

const out: string[] = [];
const failures:string[]=[];
const totals: Record<string, { q: number; calls: number; input: number; output: number; ms: number }> = {};
const only = process.argv[3] ? process.argv[3].split(',') : Object.keys(CONVERSATIONS);
for (const name of only) {
  let prev: ConversationContextState | null = null;
  out.push(`\n################ 대화 ${name}`);
  for (const q of CONVERSATIONS[name]) {
    const t = Date.now();
    const exec = async (plan: unknown) => { const r = engine.execute(q, plan, prev); if (!r) out.push(`(실행 불가 계획: ${JSON.stringify(plan)})`); return r; };
    const local = async () => engine.answer(q, prev);
    const a = await aiToolAnswer(q, prev, range, exec, local);
    const ms = Date.now() - t;
    if (!a) {
      out.push(`\nQ: ${q}\n(응답 없음)`);
      if(name==='F')failures.push(q+': 응답 없음');
      continue;
    }
    const plan = a.context.analysisState?.plan;
    const u = a.aiUsage!;
    const kind = plan ? `${plan.operation}${plan.analysis ? '+analysis' : ''}` : 'fallback';
    const k = totals[kind] || (totals[kind] = { q: 0, calls: 0, input: 0, output: 0, ms: 0 });
    k.q++; k.calls += u.calls; k.input += u.inputTokens; k.output += u.outputTokens; k.ms += ms;
    out.push(`\nQ: ${q}\n계획: ${JSON.stringify(plan)}\n호출 ${u.calls}회 · 입력 ${u.inputTokens} · 출력 ${u.outputTokens} 토큰 · 캐시 ${u.cached} · ${ms}ms\n${text(a)}\n-- 후속: ${a.followUps.join(' / ')}`);
    if(name==='F'){
      const plain=text(a);const quote=a.blocks.filter(b=>b.type==='quotation'||b.type==='report');
      if(!plan||!/(부동산|주택|주거)/.test(plan.topic))failures.push(q+': topic lost');
      if(u.calls>3)failures.push(q+': call budget exceeded');
      if(quote.some(b=>/신발\(밑창\)|등산화를 바라보며/.test(b.text)))failures.push(q+': irrelevant quote');
      if(q.includes('월별')&&!a.blocks.some(b=>b.type==='chart'))failures.push(q+': chart missing');
      if(!q.includes('월별')&&(!a.blocks.some(b=>b.type==='heading'&&b.text==='핵심 답변')||a.blocks.some(b=>b.type==='uncertainty_notice')))failures.push(q+': grounded AI answer missing');
      if(q.includes('언제')&&!/발표|시행|일정|준비|시점/.test(plain))failures.push(q+': timing not addressed');
    }
    prev = a.context;
  }
}
out.push('\n################ 질문 유형별 합계\n' + Object.entries(totals).map(([k, v]) => `${k}: 질문 ${v.q} · 평균 호출 ${(v.calls / v.q).toFixed(1)} · 평균 입력 ${Math.round(v.input / v.q)} · 평균 출력 ${Math.round(v.output / v.q)} · 평균 ${Math.round(v.ms / v.q)}ms`).join('\n'));
fs.writeFileSync(process.argv[2] || 'scratch_eval/ai_live.txt', out.join('\n'));
console.log(out[out.length - 1]);

if(failures.length){console.error(failures.join('\n'));process.exitCode=1;}
