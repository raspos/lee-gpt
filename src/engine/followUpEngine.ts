/**
 * 후속 질문 제안: 같은 주제 안에서만, 실제 근거가 있는 질문만 제안한다.
 */
import type { QueryPlan } from './queryIntent';
import type { TrackedPolicy } from '../types';

export function candidateFollowUps(plan: QueryPlan, trackers: TrackedPolicy[], spanDays: number): string[] {
  const out: string[] = [];
  const add = (q: string) => {
    const norm = q.replace(/\s/g, '');
    if (norm === plan.raw.replace(/\s/g, '') || norm === plan.resolved.replace(/\s/g, '')) return;
    if (!out.some((o) => o.replace(/\s/g, '') === norm)) out.push(q);
  };
  const topic = plan.concepts[0]?.label;
  if (!plan.wantsPast && (topic || plan.residualTerms.length) && !plan.dateFrom && !plan.dateTo) add('과거 발언도 보여줘');
  if (topic) {
    if (plan.intent !== 'implementation' && trackers.length) add('그래서 실제로 시행됐나요?');
    if (plan.intent !== 'recent') add(`${topic}에 대해 최근에는 뭐라고 했나요?`);
    if (plan.intent !== 'change' && spanDays > 90) add('이전 발언과 달라진 점은?');
  }
  for (const c of plan.concepts) for (const f of c.followUps || []) add(f);
  if (!topic && plan.orgs.length) {
    add(`${plan.orgs[0].org}에 최근 어떤 지시를 했나요?`);
  }
  return out;
}
