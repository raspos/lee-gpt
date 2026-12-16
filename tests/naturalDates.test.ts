import { describe, expect, it } from 'vitest';
import { detectDateRange, planQuery } from '../src/engine/queryIntent';
import { stripDateTerms } from '../src/engine/naturalDates';

const asOf = '2026-12-16';

describe('자료 기준일에 따른 자연어 날짜 필터', () => {
  it.each([
    ['작년 7월에', '2025-07-01', '2025-07-31'],
    ['지난해 7월 1일에는', '2025-07-01', '2025-07-01'],
    ['올 6월', '2026-06-01', '2026-06-30'],
    ['올해', '2026-01-01', asOf],
    ['지난달은', '2026-11-01', '2026-11-30'],
    ['이번 달', '2026-12-01', asOf],
    ['지난주', '2026-12-07', '2026-12-13'],
    ['이번 주는', '2026-12-14', asOf],
    ['지난 분기', '2026-07-01', '2026-09-30'],
    ['이번분기', '2026-10-01', asOf],
    ['작년 3분기', '2025-07-01', '2025-09-30'],
    ['지난해 하반기', '2025-07-01', '2025-12-31'],
    ['최근 한달', '2026-11-17', asOf],
    ['최근 한 달간', '2026-11-17', asOf],
    ['최근 두 달 동안', '2026-10-18', asOf],
    ['최근 2개월', '2026-10-18', asOf],
    ['최근 2주', '2026-12-03', asOf],
    ['최근 30일은', '2026-11-17', asOf],
    ['최근 1일', asOf, asOf],
    ['7월부터 9월까지', '2026-07-01', '2026-09-30'],
    ['작년 7월부터 올해 9월까지는', '2025-07-01', '2026-09-30'],
    ['2025년 7~9월', '2025-07-01', '2025-09-30'],
    ['2025년 7월 1~31일', '2025-07-01', '2025-07-31'],
    ['2025년 7월 1일부터 31일까지', '2025-07-01', '2025-07-31'],
    ['2025년 12월 31일부터 2026년 1월 2일까지', '2025-12-31', '2026-01-02'],
    ['2025.7.1~7.31', '2025-07-01', '2025-07-31'],
    ['2025. 7. 1. ~ 7. 31.', '2025-07-01', '2025-07-31'],
    ['2025/07/02', '2025-07-02', '2025-07-02'],
    ['2025-07-01 ~ 2025-07-31', '2025-07-01', '2025-07-31'],
    ['2025-07', '2025-07-01', '2025-07-31'],
    ['2024년부터 2025년까지', '2024-01-01', '2025-12-31'],
    ['2024~2025년', '2024-01-01', '2025-12-31'],
    ['2024년 2월 29일', '2024-02-29', '2024-02-29'],
    ['2025년 7월부터', '2025-07-01', asOf],
  ])('%s', (q, from, to) => {
    expect(detectDateRange(q + ' 금리 발언', asOf)).toMatchObject({ from, to });
    expect(stripDateTerms(q + ' 금리').replace(/[.\s]/g, '')).toBe('금리');
  });
  it('연초에도 자료의 최신일을 기준으로 주·월·분기를 계산한다', () => {
    const cut = '2026-01-01';
    expect(detectDateRange('이번 주', cut)).toMatchObject({ from: '2025-12-29', to: cut });
    expect(detectDateRange('지난달', cut)).toMatchObject({ from: '2025-12-01', to: '2025-12-31' });
    expect(detectDateRange('지난분기', cut)).toMatchObject({ from: '2025-10-01', to: '2025-12-31' });
    expect(detectDateRange('7월', cut)).toMatchObject({ from: '2025-07-01', to: '2025-07-31' });
  });
  it.each(['2025년 13월', '2025.02.29', '2026-00-03', '2025년 2월 30일', '2026년 1월 0일',
    '2026년 5분기', '2025.7.1~7.32', '2025년 9월부터 7월까지', '최근 0일'])('%s은 유효한 기간이 아니다', q => {
    const result = detectDateRange(q, asOf);
    expect(result.error).toBeTruthy();
    expect(result.from).toBeUndefined();
    expect(result.to).toBeUndefined();
  });
  it.each(['주 4.5일제', '금리 3.5%', '지난 주택 대책', '이번 달러 환율', '지난주말',
    '처음과 최근 비교', '작년 7월과 올해 7월 비교'])('%s을 단일 기간으로 오인하지 않는다', q => {
    expect(detectDateRange(q, asOf)).toEqual({});
  });
  it.each(['작년에는?', '지난달은?', '이번 주에는?', '지난 분기엔?', '최근 두 달간은?', '2025.7.1~7.31은?'])(
    '후속 질문 %s의 조사와 날짜가 잔여 검색어로 남지 않는다', q => {
      const plan = planQuery(q, asOf, {
        conceptIds: ['housing'], terms: [], orgs: [], topicLabel: '부동산',
        intent: 'direct_quote', resolvedQuery: '부동산 발언', evidenceIds: [],
      });
      expect(plan.usedContext).toBe(true);
      expect(plan.residualTerms).toEqual([]);
      expect(plan.dateFrom).toBeTruthy();
      expect(plan.dateTo).toBeTruthy();
    });
});
