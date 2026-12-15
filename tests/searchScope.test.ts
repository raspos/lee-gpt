import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEngine } from '../src/engine';
import { planQuery, detectConcepts } from '../src/engine/queryIntent';
import { scoreEvidence } from '../src/engine/resultReranker';
import { pickDisplaySentences, selectEvidence } from '../src/engine/evidenceFilter';
import { countTerm } from '../src/engine/normalize';
import { queryHash, readSnapshot, snapshotHash, snapshotOf } from '../src/engine/shareAnswer';

const { paragraphs } = JSON.parse(readFileSync('public/data/search_corpus.json', 'utf8'));
const data = { paragraphs, trackers: [], stats: [] };
const engine = createEngine(data);
const initial = '2025년 7월에 부동산에 대해 뭐라고 했어?';
const followup = '이전 발언과 달라진 점은?';

describe('검색 범위와 공유 답변', () => {
  it('검색 상위 80개보다 순위가 낮은 두 끝점도 비교 근거로 보존한다', () => {
    const plan = planQuery('부동산 발언은 이전과 달라졌나요?', engine.index.maxDate);
    const [sample] = scoreEvidence(engine.index, plan);
    // Reproduce the July -> February reversal independently of tomorrow's data.
    const candidate = (i: number, date: string, relevance: number) => ({
      ...sample, relevance, final: relevance,
      ev: { ...sample.ev, id: 'para-' + i, docId: 'doc-' + i, date },
    });
    const ranked = Array.from({ length: 85 }, (_, i) => candidate(i, '2026-02-18', 100));
    ranked.push(candidate(85, '2025-07-01', 1), candidate(86, '2026-12-13', 1));
    const result = selectEvidence(ranked, plan);
    expect(result.bounds).toEqual({ first: '2025-07-01', latest: '2026-12-13' });
    expect(result.selected.map(s => s.ev.date)).toEqual(expect.arrayContaining(['2025-07-01', '2026-12-13']));
  });

  it('추천 후속 질문은 인용 표본을 자르기 전 모든 적합 문단의 최초·최신일을 표시한다', () => {
    const prior = engine.answer(initial);
    expect(prior.scope).toMatchObject({ from: '2025-07-01', to: '2025-07-31', sources: 'all' });
    expect(prior.citations.length).toBeGreaterThan(0);
    expect(prior.citations.every(c => c.date.startsWith('2025-07'))).toBe(true);
    expect(prior.followUps).toContain(followup);
    const result = engine.answer(followup, prior.context);
    const plan = planQuery(followup, engine.index.maxDate, prior.context);
    const dates = scoreEvidence(engine.index, plan)
      .filter(row => pickDisplaySentences(row.ev, row.matchedTerms).sentences.length)
      .map(row => row.ev.date).sort();
    expect(result.intent).toBe('change');
    expect(result.scope).toMatchObject({ from: engine.index.minDate, to: engine.index.maxDate,
      first: dates[0], latest: dates.at(-1), sources: 'all' });
    expect(prior.citations.every(c => dates[0] <= c.date && dates.at(-1)! >= c.date)).toBe(true);
    expect(dates[0] < '2025-07-01').toBe(true);
    expect(result.citations.map(c => c.date)).toEqual(expect.arrayContaining([dates[0], dates.at(-1)]));
    expect(engine.answer(result.resolvedQuery).scope).toEqual(result.scope);
  });

  it('공식 자료 필터는 후보, 대표 인용과 같은 발언의 보조 출처까지 적용한다', () => {
    const official = createEngine({ ...data, officialOnly: true });
    expect(official.index.evidence.some(e => e.kind === 'news')).toBe(false);
    const answer = official.answer(followup, official.answer(initial).context);
    expect(answer.scope?.sources).toBe('official');
    expect(answer.citations.length).toBeGreaterThan(0);
    for (const c of answer.citations) {
      for (const item of [c, ...c.alsoIn]) expect(item.url).not.toContain('yna.co.kr');
    }
  });

  it('전세계는 임대차 검색에서 제외하고 같은 문장의 실제 임대차 표현은 유지한다', () => {
    expect(countTerm('전세계에 드리워진 불확실성', '전세')).toBe(0);
    expect(detectConcepts('전세계에 대해').some(c => c.timelineSlug === 'rent')).toBe(false);
    for (const term of ['전셋값', '전세대출', '전세사기', '전세계약']) {
      expect(countTerm('전세계와 ' + term, '전세')).toBe(1);
    }
    expect(countTerm('전세계', '전세계')).toBe(1);
  });

  it('새 세션에서 주소만으로 본문·조건·순서 있는 근거를 재현하고 개인 기록을 제외한다', async () => {
    const answer = engine.answer(followup, engine.answer(initial).context);
    answer.context.aiHistory = [{ question: '비공개 질문 42', answer: '비공개 답변 42' }];
    const hash = await snapshotHash(answer);
    expect(hash.startsWith('answer/')).toBe(true);
    const view = await readSnapshot(hash);
    expect(view).toEqual(snapshotOf(answer));
    expect(view?.sources.map(s => s.evidenceId)).toEqual(answer.citations.map(c => c.evidenceId));
    expect(JSON.stringify(view)).not.toMatch(/비공개|aiHistory|lastAnswer|analysisState|2025년 7월에 부동산에 대해 뭐라고/);
    expect(queryHash(answer.resolvedQuery, true)).toMatch(/^ask\?q=.+&source=official$/);
    expect(await readSnapshot(hash.slice(0, -20))).toBeNull();
    const bad = { ...view, sources: [{ ...view!.sources[0], url: 'https://invalid.example/' }] };
    const badHash = 'answer/1u/' + Buffer.from(JSON.stringify(bad)).toString('base64url');
    expect(await readSnapshot(badHash)).toBeNull();
  });
});
