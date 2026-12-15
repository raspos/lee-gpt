import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isCabinetMeeting, makeSignalRows, previousRange, signalMetrics, type SignalRow } from '../src/engine/signalMetrics';
import { timelinePeriods, timelineSummary, barPixels, comparisonPeriods } from '../src/engine/timelineMetrics';
import { hasTerm } from '../src/engine/normalize';
import { validateCorpus } from '../src/engine/speakerValidator';
import { buildSegments } from '../src/engine/eventBuilder';
import type { SearchParagraph, TimelineEvent, TimelinesDataset, SignalDataset } from '../src/types';

const row = (id: string, date: string, official: boolean, types: string[]): SignalRow => ({
  id, docId: 'D' + id, paragraphId: 'D' + id + '-P01', date, official, types, dir: types.length > 0,
  cats: ['부동산', '경제'], cabinet: official, quote: '주택 공급', quotable: true, keywords: ['주택'],
});
const rows = [
  row('a', '2026-12-15', true, ['정책 시행', '입법 검토']),
  row('b', '2026-12-09', false, ['정책 시행']),
  row('c', '2026-12-08', true, ['입법 검토']),
  row('d', '2026-11-16', true, []),
  row('e', '2026-11-15', true, ['정책 시행']),
];
const fields = ['부동산', '경제'];
const filter = (start: string, official = false) => signalMetrics(rows, { start, end: '2026-12-15' }, official, fields);

describe('Policy signal evidence', () => {
  it('applies inclusive dates to directive types, cabinet materials, keywords and field lists', () => {
    const week = filter('2026-12-09');
    const month = filter('2026-11-16');
    const all = filter('2025-06-04');
    expect([week, month, all].map(m => m.directives.length)).toEqual([2, 3, 4]);
    expect([week, month, all].map(m => m.types.find(g => g.label === '정책 시행')!.items.length)).toEqual([2, 2, 3]);
    expect([week, month, all].map(m => m.types.find(g => g.label === '입법 검토')!.items.length)).toEqual([1, 2, 2]);
    expect([week, month, all].map(m => m.meetings.length)).toEqual([1, 3, 4]);
    expect(week.categories.map(c => c.share)).toEqual([100, 100]);
    expect(week.categories[0].items.map(r => r.id)).toEqual(['a','b']);
    expect(filter('2026-12-09', true).categories[0].items.map(r => r.id)).toEqual(['a']);
    expect(filter('2026-12-09', true).keywords[0].items.length).toEqual(1);
    expect(filter('2026-12-09', true).pairs[0].items.length).toEqual(1);
    expect(previousRange({ start: '2026-12-09', end: '2026-12-15' })).toEqual({start: '2026-12-02', end: '2026-12-08'});
    expect(all.comparable).toBe(false);
  });
  it('never trusts a legacy cabinet type alone', () => {
    const check = (title: string) => isCabinetMeeting({title, event: title, type: '국무회의 토론 및 지시'});
    expect(check('임광현 비서실장 주재 제56차 수석·보좌관 회의')).toBe(false);
    expect(check('제56차 수석보좌관 회의')).toBe(false);
    expect(check('제52회 국무회의 결과 관련 서면 브리핑')).toBe(true);
  });
  it('counts a directive type once per segment across two sources', () => {
    const base = {date: '2026-12-15', text: '집값과 주택 시장의 안정을 꼭 지켜야 합니다.', title: '제52회 국무회의',
      type: '국무회의 모두발언', src: '대통령실 연설문', kw: ['주택'], cat: fields, dir: true, dir_types: ['정책 시행']};
    const { evidence } = validateCorpus(['a', 'b'].map(doc_id => ({...base, id: doc_id + '-P01', doc_id} as SearchParagraph)));
    const { segments } = buildSegments(evidence);
    const actual = makeSignalRows(segments, new Map(evidence.map(e => [e.id, e])));
    expect(actual).toHaveLength(1);
    expect(actual[0].types).toEqual(['정책 시행']);
    expect(actual[0].cabinet).toBe(true);
  });
});

describe('Timeline', () => {
  it('keeps independent remarks in the same document and respects comparison bounds', () => {
    const events = rows.map(r => ({ doc_id: 'one', segment_id: r.id, speech_date: r.date,
      is_directive: r.dir, keywords: r.keywords, quote: r.quote, quotable: r.quotable } as TimelineEvent));
    const range = timelinePeriods('2026-12-15')['30d_vs_prev'][1];
    const summary = timelineSummary(events, range);
    expect(summary.rows.map(e => e.segment_id)).toEqual(['a', 'b', 'c', 'd']);
    expect(summary.directives).toHaveLength(3);
    expect(comparisonPeriods(events,'2026-12-15')['30d_vs_prev'].count_b).toBe(summary.rows.length);
    expect([0, 1, 101].map(n => barPixels(n, 101))).toEqual([0, 2, 108]);
  });
  it('distinguishes lease terms in the same sentence as 전세계', () => {
    expect(hasTerm('전세계 어디에 거주하든', '전세')).toBe(false);
    for (const word of ['전셋값', '전세사기', '전세대출', '전세계약']) {
      expect(hasTerm('전세계에서 ' + word + ' 문제', '전세')).toBe(true);
    }
  });
});

describe('Published metrics and evidence lists', () => {
  const read = (name: string) => JSON.parse(readFileSync(new URL('../public/data/' + name, import.meta.url), 'utf8'));
  it('keeps each saved period in sync with the evidence behind the numbers', () => {
    const signal: SignalDataset = read('signal.json');
    const rows: SignalRow[] = read('signal_evidence.json');
    expect(new Set(rows.map(r => r.id)).size).toBe(rows.length);
    for (const period of Object.values(signal.periods)) {
      const range = { start: period.start_date, end: period.end_date };
      const fields = period.categories.map(c => c.category);
      const result = signalMetrics(rows, range, false, fields);
      expect(period.total_segments).toBe(result.current.length);
      expect(period.total_directives).toBe(result.directives.length);
      for (const category of period.categories) {
        expect(category.count).toBe(result.categories.find(c => c.label === category.category)!.items.length);
      }
      const saved = period as typeof period & Pick<SignalDataset, 'directive_distribution' | 'cabinet_meetings'>;
      expect(Object.fromEntries(saved.directive_distribution.map(d => [d.type, d.count]))).toEqual(
        Object.fromEntries(result.types.map(t => [t.label, t.items.length]))
      );
      for (const meeting of saved.cabinet_meetings) {
        expect(meeting.date >= range.start && meeting.date <= range.end).toBe(true);
        expect(meeting.title).not.toMatch(/비서실장 주재|수석[·ㆍ\s]*보좌관/);
        expect(result.meetings.some(m => m.label === meeting.doc_id)).toBe(true);
      }
    }
  });
  it('uses all unique remarks for headline, chart, period comparison and list across every topic', () => {
    const timeline: TimelinesDataset = read('timelines.json');
    for (const domain of timeline.domains) {
      const events = domain.events;
      expect(new Set(events.map(e => e.segment_id)).size).toBe(domain.total_speeches);
      expect(events).toHaveLength(domain.total_speeches);
      expect(events.filter(e => e.is_directive)).toHaveLength(domain.directive_speeches);
      expect(events.some(e => e.official && e.url.includes('yna.co.kr'))).toBe(false);
      expect(domain.monthly_frequency.reduce((n, m) => n + m.count, 0)).toBe(events.length);
      expect(comparisonPeriods(events, timeline.updated_at)).toEqual(domain.comparisons);
      if (domain.slug === 'real-estate') {
        expect(events.some(e => /전세계 어디에 거주하든|전세계에 드리워진 불확실성/.test(e.quote))).toBe(false);
      }
    }
  });
});
