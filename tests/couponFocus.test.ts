import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEngine } from '../src/engine';
import type { SearchParagraph } from '../src/types';

const { paragraphs } = JSON.parse(readFileSync('public/data/search_corpus.json', 'utf8')) as { paragraphs: SearchParagraph[] };
const sample = paragraphs.filter(p =>
  /소비\s*쿠폰|민생\s*회복\s*지원금/.test(p.text) || p.date === '2025-06-27');
const engine = createEngine({ paragraphs: sample, trackers: [], stats: [] });
const query = '민생회복 소비쿠폰으로 좁히면?';
const plan = {
  operation: 'search', topic: '재정정책', focus: '민생회복 소비쿠폰',
  sources: 'all', analysis: true, goal: 'meaning',
  aliases: ['추경', '회복', '골목상권', '소비쿠폰'], evidenceTerms: ['추경'],
};
const run = (overrides = {}) => engine.execute(query, { ...plan, ...overrides }, null)!;
const coupon = /소비\s*쿠폰|민생\s*회복\s*지원금/;

describe('재정정책에서 민생회복 소비쿠폰으로 범위 좁히기', () => {
  it('추경 일반론을 빼고 실제 편성·지급 지침과 이후 언급을 인용한다', () => {
    const answer = run();
    expect(answer.citations).toEqual(expect.arrayContaining([
      expect.objectContaining({ date: '2025-06-26', quotable: true, excerpt: expect.stringContaining('편성') }),
      expect.objectContaining({ date: '2025-07-05', quotable: false, excerpt: expect.stringContaining('혼선') }),
    ]));
    expect(answer.analysisEvidence!.some(c => c.date > '2025-07-05')).toBe(true);
    for (const c of answer.analysisEvidence!) {
      expect(c.date).not.toBe('2025-06-27');
      for (const line of c.excerpt.split('\n')) expect(line).toMatch(coupon);
    }
  });

  it('띄어쓰기·별칭·독립 검색·월별 추세의 집계 대상이 일치한다', () => {
    const total = run().context.analysisState!.facts.total;
    for (const options of [
      { focus: '민생 회복 소비 쿠폰' }, { focus: '민생회복지원금' }, { focus: query },
      { topic: '소비 쿠폰', focus: '' }, { operation: 'trend' },
    ]) {
      const answer = run(options);
      expect(answer.context.analysisState!.facts.total).toBe(total);
      expect(answer.analysisEvidence!.every(c => coupon.test(c.excerpt))).toBe(true);
    }
  });

  it('기간과 직접 작성·발언 필터를 적용하고 근거가 없으면 넓히지 않는다', () => {
    const period = { from: '2025-06-20', to: '2025-07-05' };
    const official = run({ ...period, sources: 'official' });
    expect(official.analysisEvidence!.map(c => c.date)).toEqual(expect.arrayContaining(['2025-06-20', '2025-07-05']));
    expect(official.analysisEvidence!.every(c => c.date >= period.from && c.date <= period.to)).toBe(true);
    const direct = run({ ...period, sources: 'direct' });
    expect(direct.analysisEvidence!.some(c => c.date === '2025-06-26')).toBe(true);
    expect(direct.analysisEvidence!.every(c => c.quotable && !c.attributionLabel.includes('브리핑'))).toBe(true);
    const other = { from: '2025-06-27', to: '2025-06-27' };
    expect(run(other).noEvidence).toBe(true);
    expect(run({ ...other, focus: '' }).noEvidence).toBe(false);
  });
});
