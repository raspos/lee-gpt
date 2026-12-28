import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  companionWords, compareWords, neighbors, wordHash, wordMatcher, wordOptions,
  type Period, type WordOptions, type WordRow,
} from '../src/engine/wordUsage';

const options: WordOptions = { term: '금리', at: '2024-03-01', days: 7, source: 'all' };
function row(id: string, date: string, quote: string, patch: Partial<WordRow> = {}): WordRow {
  return { id, paragraphId: id + '-P01', docId: id, date, quote, official: true, quotable: true, ...patch };
}

describe('단어 사용 횟수와 인용 위치', () => {
  it('함께 나온 정책어는 인용문에서만 확인하고 한 문단에 반복해도 한 건으로 센다', () => {
    const rows = [
      row('a', '2024-02-28', '금리와 물가, 물가', { keywords: ['물가', '주택', '금리', '기준금리'] }),
      row('b', '2024-03-01', '기준금리와 물가', { keywords: ['주택'] }),
      row('c', '2024-03-02', '기준금리와 주택'),
      row('d', '2024-03-03', '금리와 주택', { quotable: false }),
    ];
    const { before, after } = compareWords(rows, options);
    const pairs = companionWords(rows, '금리', before, after);
    expect(pairs.map(p => [p.label, p.total])).toEqual([['물가', 2]]);
    expect(pairs[0].before.map(h => h.row.id)).toEqual(['a']);
    expect(pairs[0].after.map(h => h.row.id)).toEqual(['b']);
  });
  const excerpts = (term: string, quote: string) =>
    wordMatcher(term)(quote).map(([a, b]) => quote.slice(a, b));

  it('권한을 권하다의 활용이나 집권한과 구분하고 다른 일치는 유지한다', () => {
    expect(excerpts('권한', '공당으로서 깊이 생각해 보시기를 권한다')).toEqual([]);
    expect(excerpts('권한', '집권한 뒤 고유권한을 쓰길 권한다고 했다. 권한행사를 했다.')).toEqual(['권한', '권한']);
    expect(excerpts('권한다', '생각해 보시기를 권한다')).toEqual(['권한다']);
    expect(excerpts('권한', '권한대행에게 권한을 맡겼다.')).toEqual(['권한', '권한']);
  });

  it('같은 발언의 여러 일치를 모두 찾아 띄어쓰기와 원문 위치를 보존한다', () => {
    expect(excerpts('금리', '“기준금리와 금 리, 금리”')).toEqual(['금리', '금 리', '금리']);
    expect(excerpts('공공 기관', '🏠 공공기관과 공공  기관')).toEqual(['공공기관', '공공  기관']);
    expect(excerpts('금리', '“지원금” “리스크”')).toEqual([]);
    expect(excerpts('AI', 'AI 투자, ai와 AIR, OpenAI')).toEqual(['AI', 'ai']);
    expect(excerpts('영화', '민영화와 영화')).toEqual(['영화']);
    expect(excerpts('   ', '빈 표현')).toEqual([]);
  });

  it('전세계는 제외하고 같은 문장의 임대차 표현과 전셋값 표기를 보존한다', () => {
    const quote = '전세계와 전 세계, 전세 계약과 전세계약, 전셋값, 전세대출, 전세사기';
    expect(excerpts('전세', quote)).toEqual(['전세', '전세', '전셋', '전세', '전세']);
    expect(excerpts('전세', '전세기와 달리 전세 기간과 전세 대책')).toEqual(['전세', '전세']);
    expect(excerpts('전세계', '전세계와 전 세계')).toEqual(['전세계', '전 세계']);
  });
});

describe('같은 기간과 출처로 비교', () => {
  const rows = [
    row('past', '2024-02-22', '금리'),
    row('a', '2024-02-23', '기준금리와 금리'),
    row('b', '2024-02-29', '물가', { official: false }),
    row('c', '2024-03-01', '금리와 금리', { official: false }),
    row('d', '2024-03-02', '금리'),
    row('e', '2024-03-07', '금리'),
    row('indirect', '2024-03-07', '금리 인하를 당부했다고 전했다', { quotable: false }),
    row('empty', '2024-03-07', '   '),
    row('future', '2024-03-08', '물가'),
  ];
  const kinds = new Map([
    ['a', 'speech'], ['b', 'news'], ['c', 'news'], ['d', 'sns'], ['e', 'briefing'],
  ] as const);

  it('기준일은 뒤 기간에만 넣고 간접인용과 빈 문단을 분모에서도 뺀다', () => {
    const { before, after, delta, months } = compareWords(rows, options, kinds);
    expect(before).toMatchObject({ start: '2024-02-23', end: '2024-02-29', total: 2, count: 2, share: 50 });
    expect(after).toMatchObject({ start: '2024-03-01', end: '2024-03-07', total: 3, count: 4, share: 100 });
    expect(before.rows.map(h => h.row.id)).toEqual(['a']);
    expect(after.rows.map(h => h.row.id)).toEqual(['e', 'd', 'c']);
    expect(delta).toBe(50);
    expect(months.map(m => [m.end, m.total, m.count])).toEqual([
      ['2024-02-29', 3, 3], ['2024-03-31', 4, 4],
    ]);
  });

  it('출처를 바꿔도 기준일은 같고 기간별 전체 문단과 근거가 함께 바뀐다', () => {
    const select = (source: WordOptions['source']) => compareWords(rows, { ...options, source }, kinds);
    const news = select('news');
    expect(news.before).toMatchObject({ total: 1, count: 0, share: 0 });
    expect(news.after).toMatchObject({ total: 1, count: 2, share: 100 });
    expect(news.delta).toBe(100);
    const official = select('official');
    expect(official.before).toMatchObject({ total: 1, count: 2, share: 100 });
    expect(official.after.rows.map(h => h.row.id)).toEqual(['e', 'd']);
    expect(select('speech').after).toMatchObject({ total: 0, count: 0, share: null });
    expect(select('speech').delta).toBeNull();
    expect(select('sns').after.rows.map(h => h.row.id)).toEqual(['d']);
    expect(select('briefing').after.rows.map(h => h.row.id)).toEqual(['e']);
    const latest = compareWords(rows, { ...options, at: undefined, source: 'news' }, kinds);
    expect(latest.after).toMatchObject({ start: '2024-03-02', end: '2024-03-08', total: 0 });
  });

  it('수집 경계를 넘긴 기간이나 비교 자료가 없는 경우 변화량을 단정하지 않는다', () => {
    expect(() => compareWords([], options)).toThrow();
    const partial = compareWords(rows.slice(1, -1), { ...options, at: '2024-03-02' });
    expect(partial.after.partial).toBe(true);
    expect(partial.delta).toBeNull();
    const gap = compareWords([row('a', '2026-01-31', '금리'), row('b', '2026-03-01', '금리')], options);
    expect(gap.months[1]).toMatchObject({ start: '2026-02-01', end: '2026-02-28', total: 0, share: null });
    expect(gap.delta).toBeNull();
  });
});

describe('공유 주소와 앞뒤 문맥', () => {
  it('검색어와 날짜·기간·출처를 복원하고 잘못된 값을 안전하게 처리한다', () => {
    const params = { ...options, term: 'R&D + #공공 기관?', days: 90, source: 'sns' as const };
    expect(wordOptions(wordHash(params))).toEqual(params);
    expect(wordOptions('#words?q=금리&at=2026-02-29&days=-1&source=constructor')).toMatchObject({
      term: '금리', at: undefined, days: 30, source: 'all',
    });
    expect(wordOptions(wordHash({ at: '2024-02-29' })).at).toBe('2024-02-29');
  });

  it('앞뒤 한 문단만 보고, 다른 자료·날짜·간접인용·누락 문단을 건너뛰지 않는다', () => {
    const part = (n: number, patch: Partial<WordRow> = {}) =>
      row(String(n), options.at!, '문단 ' + n, { docId: 'D', paragraphId: 'D-P0' + n, ...patch });
    const context = (...others: WordRow[]) => neighbors(part(3), new Map(others.map(p => [p.paragraphId, p])));
    expect(context(part(2), part(4))).toEqual({ previous: '문단 2', next: '문단 4' });
    expect(context(part(1), part(5))).toEqual({ previous: undefined, next: undefined });
    expect(context(part(2, { quotable: false }), part(4, { docId: 'other' }))).toEqual({
      previous: undefined, next: undefined,
    });
    expect(context(part(2, { date: '2024-02-29' }), part(4))).toEqual({ previous: undefined, next: '문단 4' });
  });
});

it('공개 자료의 두 기간별 분모·횟수·문단 목록을 원문에서 독립적으로 대조한다', () => {
  const read = (file: string) => JSON.parse(readFileSync(new URL('../public/data/' + file, import.meta.url), 'utf8'));
  const rows: WordRow[] = read('signal_evidence.json');
  const docs: { doc_id: string }[] = read('docs_meta.json').documents;
  const ids = new Set(docs.map(d => d.doc_id));
  expect(new Set(rows.map(r => r.id)).size).toBe(rows.length);
  expect(rows.every(r => ids.has(r.docId))).toBe(true);
  const max = rows.map(r => r.date).sort().at(-1)!;
  const day = (offset: number) => new Date(Date.parse(max) + offset * 86400000).toISOString().slice(0, 10);
  for (const source of ['all', 'official'] as const) {
    const { before, after, months, all } = compareWords(rows, { term: '권한', days: 30, source });
    const base = rows.filter(r => r.quotable && r.quote.trim() && (source === 'all' || r.official));
    const check = (period: Period, start: string, end: string) => {
      const included = base.filter(r => start <= r.date && r.date <= end);
      const uses = (q: string) => q.match(/(?<![집석복])권\s*한(?![다답])/g)?.length ?? 0;
      const hits = included.filter(r => uses(r.quote));
      const count = hits.reduce((n, r) => n + uses(r.quote), 0);
      expect(period).toMatchObject({ start, end, count, total: included.length });
      expect(period.rows.map(h => h.row.id).sort()).toEqual(hits.map(r => r.id).sort());
      if (included.length) expect(period.share).toBeCloseTo(100 * hits.length / included.length);
      else expect(period.share).toBeNull();
    };
    check(before, day(-59), day(-30));
    check(after, day(-29), max);
    expect(all.total).toBe(base.length);
    expect(months.reduce((n, m) => n + m.total, 0)).toBe(base.length);
    expect(months.reduce((n, m) => n + m.count, 0)).toBe(all.count);
  }
});
