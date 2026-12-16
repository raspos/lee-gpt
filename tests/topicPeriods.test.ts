import { describe, expect, it } from 'vitest';
import { createEngine } from '../src/engine';
import type { SearchParagraph } from '../src/types';

const regular = '기본소득 제도를 확대하기 위한 세부 계획을 마련하겠습니다.';
const solar = '태양광 수익을 주민에게 돌려주는 햇빛연금을 확대하겠습니다.';
const budget = '모든 국민에게 기본소득을 지급할 재원을 꼼꼼하게 점검하겠습니다.';

type Entry = [date: string, text: string, directive?: boolean, venue?: string];

function analyse(entries: Entry[], topic = '기본소득') {
  const paragraphs: SearchParagraph[] = entries.map(([date, text, dir = false, venue], n) => ({
    id: 't' + n + '-P01', doc_id: 't' + n, date, text, dir,
    speaker: '대통령 직접 발언', title: venue ?? '', event: '', quotes: [], cat: [], kw: [],
    ...(venue ? {
      type: venue, attribution: 'direct', source_type: 'president_speeches',
      src: '대통령실 연설문', url: 'https://www.president.go.kr/speeches/' + n,
    } : {
      type: '공식 SNS 메시지', attribution: 'sns_own', verified_x_comment: true,
      source_type: 'official_x', src: '대통령 공식 X (@Jaemyung_Lee)',
      url: 'https://x.com/Jaemyung_Lee/status/211708884929388174' + n,
    }),
    orgs: [], nums: [], dl: [], sub: [], dir_types: [],
  }));
  return createEngine({ paragraphs, trackers: [], stats: [] }).topicReport(topic).analyses;
}

function compare(entries: Entry[]) {
  return analyse(entries).policyShift;
}

describe('주제별 발언 비교 기간', () => {
  it('전체 발언 수와 주요 의제별 발언 수를 구분하고 해당 의제의 발언을 인용한다', () => {
    const shift = compare([
      ['2026-01-01', solar], ['2026-01-11', regular, true], ['2026-01-21', budget],
      ['2026-11-11', regular], ['2026-12-01', budget], ['2026-12-06', solar],
    ]);
    expect(shift.status).toBe('no_shift');
    expect(shift.periods).toEqual({
      early: { start: '2026-01-01', end: '2026-01-21', count: 3, focus: '기본소득 제도·재원', focusCount: 2, directives: 1 },
      recent: { start: '2026-11-11', end: '2026-12-06', count: 3, focus: '기본소득 제도·재원', focusCount: 2, directives: 0 },
    });
    expect(shift.dimensions[0].before).toContain('2건');
    expect(shift.dimensions[0].after).toContain('2건');
    expect(shift.earlyQuotes[0].date).not.toBe('2026-01-01');
    expect(shift.recentQuotes[0].date).not.toBe('2026-12-06');
  });

  it('짧은 기간을 둘로 나눌 때 같은 날짜의 발언은 한쪽에만 둔다', () => {
    const { periods } = compare([
      ['2026-10-01', regular], ['2026-11-04', solar], ['2026-11-04', regular], ['2026-12-10', budget],
    ]);
    expect(periods).toBeDefined();
    expect(periods!.early.end < periods!.recent.start).toBe(true);
    expect(periods!.early.count + periods!.recent.count).toBe(4);
  });

  it('하루의 발언을 시간 순으로 비교하지 않는다', () => {
    const shift = compare([['2026-10-01', regular], ['2026-10-01', solar]]);
    expect(shift.periods).toBeUndefined();
    expect(shift.recentQuotes).toEqual([]);
  });
});

describe('발언 장소별 주요 의제', () => {
  it('발언 전체와 주요 의제·지시 건수를 구분하고 같은 의제의 근거를 고른다', () => {
    const { messageContext } = analyse([
      ['2026-01-01', solar, true], ['2026-02-01', regular], ['2026-03-01', budget],
      ['2026-04-01', solar, false, '국무회의'],
    ]);
    const [sns, cabinet] = messageContext.contexts;
    expect(sns).toMatchObject({ contextName: '공식 SNS', count: 3, focusLabel: '기본소득 제도·재원', focusCount: 2, directiveCount: 1 });
    expect(sns.quote.text).toContain('기본소득');
    expect(cabinet).toMatchObject({ contextName: '국무회의', count: 1, focusCount: 1, directiveCount: 0 });
    expect(cabinet.quote.text).toContain('햇빛연금');
  });

  it('별도 세부 의제 분류가 없는 주제는 세부 의제 건수를 0으로 표시한다', () => {
    const { messageContext } = analyse([
      ['2026-01-01', '지방 간선도로의 유지와 보수를 위한 지원 방안을 준비하겠습니다.'],
      ['2026-02-01', '올해 간선도로 건설 예산을 충분히 확보해야 합니다.', false, '국무회의'],
    ], '간선도로');
    expect(messageContext.contexts).toHaveLength(2);
    for (const ctx of messageContext.contexts) {
      expect(ctx).toMatchObject({ count: 1, focusLabel: '간선도로', focusCount: 0 });
    }
  });
});
