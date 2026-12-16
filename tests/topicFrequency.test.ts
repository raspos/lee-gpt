import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildTopicFrequency, type TopicReportIndex } from '../src/engine/topicAnalysis';
import { refreshTopicFrequency } from '../scripts/build_topic_analyses';

const rows = (...dates: string[]) => dates.map(date => ({ date }));
const start = '2026-01-01';
const end = '2026-04-30';
const timeline = rows(start, '2026-01-30', '2026-01-31', end);
const segments = [...timeline, ...rows('2025-12-31', '2026-01-30', '2026-02-15', end, '2026-05-01')];

describe('주제 전체 언급 빈도', () => {
  it('경계일을 한 번씩만 포함하고 기간별 전체 발언 대비 비중과 30일당 횟수를 계산한다', () => {
    expect(buildTopicFrequency(timeline, segments, start, end)).toEqual({
      scope: 'all',
      early: { start, end: '2026-01-30', days: 30, count: 2, total: 3, per30d: 2, sharePct: 66.67 },
      recent: { start: '2026-01-31', end, days: 90, count: 2, total: 4, per30d: 0.67, sharePct: 50 },
    });
  });

  it('수집 자료가 있는 기간의 주제 언급 0건은 유효한 값으로 유지한다', () => {
    const result = buildTopicFrequency(rows(start), segments, start, end);
    expect(result?.recent).toMatchObject({ count: 0, total: 4, per30d: 0, sharePct: 0 });
    const emerging = buildTopicFrequency(rows(end), segments, start, end);
    expect(emerging?.early).toMatchObject({ count: 0, total: 3, per30d: 0, sharePct: 0 });
  });

  it('주제 발언이 없거나, 이전 기간이 없거나, 한 기간의 전체 자료가 없으면 비교하지 않는다', () => {
    expect(buildTopicFrequency([], segments, start, end)).toBeUndefined();
    expect(buildTopicFrequency(timeline, segments, '2026-01-31', end)).toBeUndefined();
    expect(buildTopicFrequency(rows(start), rows(start), start, end)).toBeUndefined();
    expect(buildTopicFrequency(rows(end), rows(end), start, end)).toBeUndefined();
  });

  it('캐시를 재사용해도 최신 기간과 분모를 적용하고 기존 해석은 유지한다', () => {
    const index: TopicReportIndex = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../public/data/topic_analyses.json'), 'utf8')
    );
    const cached = index.topics['real-estate'];
    const comparison = buildTopicFrequency(timeline, segments, start, end);
    const updated = refreshTopicFrequency(cached, {
      ...cached,
      analyses: {
        ...cached.analyses,
        fadeOut: { ...cached.analyses.fadeOut, comparison, periodNote: '새 비교 기간', summary: '새 분석' },
      },
    });
    expect(updated.analyses.fadeOut.comparison).toEqual(comparison);
    expect(updated.analyses.fadeOut.periodNote).toBe('새 비교 기간');
    expect(updated.analyses.fadeOut.summary).toBe(cached.analyses.fadeOut.summary);
    expect(updated.analysisMeta).toEqual(cached.analysisMeta);
  });
});
