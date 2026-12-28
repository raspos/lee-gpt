import { previousRange, shiftDay, type DateRange, type SignalRow } from './signalMetrics';
import { policyText } from './policyTerms';
import type { SourceKind } from './types';

export const scopes = {
  all: '공식 자료와 뉴스', official: '공식 자료만', direct: '발언록과 SNS', speech: '공식 발언록',
  sns: '공식 SNS', briefing: '공식 브리핑', news: '뉴스 인용',
};
export type Scope = keyof typeof scopes;
export type WordOptions = { term: string; days: number; at?: string; source: Scope };
export const windows = [7, 30, 90, 180];
export type WordRow = Pick<SignalRow, 'id' | 'paragraphId' | 'date' | 'quote' | 'quotable' | 'docId' | 'official'> & { keywords?: string[] };
export type Span = [number, number];
export type Hit = { row: WordRow; spans: Span[] };
export type Period = DateRange & {
  rows: Hit[]; total: number; count: number; share: number | null; partial: boolean;
};

export function wordHash(options: Partial<WordOptions> = {}) {
  const params = new URLSearchParams();
  if (options.term) params.set('q', options.term);
  if (options.at) params.set('at', options.at);
  if (options.days) params.set('days', String(options.days));
  if (options.source && options.source !== 'all') params.set('source', options.source);
  return '#words' + (params.size ? '?' + params.toString() : '');
}

export function wordOptions(hash: string): WordOptions {
  const params = new URLSearchParams(hash.split('?')[1]);
  const term = (params.get('q') || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const at = params.get('at') || '';
  const days = Number(params.get('days'));
  const source = params.get('source') as Scope;
  return {
    term: term || '권한',
    at: /^20\d\d-\d\d-\d\d$/.test(at) && Number.isFinite(Date.parse(at)) && shiftDay(at, 0) === at ? at : undefined,
    days: windows.includes(days) ? days : 30,
    source: Object.prototype.hasOwnProperty.call(scopes, source) ? source : 'all',
  };
}

// Keep original offsets even for spaced expressions and the 전셋값 spelling.
// Quotation marks inserted by makeSignalRows keep distinct sentences separate.
const fold = (s: string) => s.replace(/[A-Z]/g, c => c.toLowerCase());
export function wordMatcher(term: string) {
  const needle = fold(term).replace(/\s/g, '');
  const latin = /^[a-z]+$/.test(needle);
  return (quote: string): Span[] => {
    if (!needle) return [];
    const search = fold(needle === '전세' ? policyText(quote) : quote).replace(/\s/g, '');
    const spans: Span[] = [];
    if (!search.includes(needle)) return spans;
    const offsets: number[] = [];
    for (let i = 0; i < quote.length; i++) if (!/\s/.test(quote[i])) offsets.push(i);
    for (let i = search.indexOf(needle); i >= 0;) {
      const end = i + needle.length;
      const startOffset = offsets[i], endOffset = offsets[end - 1] + 1;
      const insideEnglish = latin && (/[A-Za-z]/.test(quote[startOffset - 1] || '') ||
        /[A-Za-z]/.test(quote[endOffset] || ''));
      // Check each occurrence, not the whole quotation. A speaker can
      // recommend something (권한다) while also discussing authority (권한).
      const excluded = (needle === '영화' && quote[startOffset - 1] === '민') ||
        (needle === '권한' && (/[집석복]/.test(quote[startOffset - 1] || '') ||
          /^[다답]/.test(quote.slice(endOffset))));
      if (!insideEnglish && !excluded) spans.push([startOffset, endOffset]);
      i = search.indexOf(needle, insideEnglish || excluded ? i + 1 : end);
    }
    return spans;
  };
}

function monthRange(month: string): DateRange {
  const start = month + '-01';
  const next = shiftDay(start, 32).slice(0, 7) + '-01';
  return { start, end: shiftDay(next, -1) };
}

export function compareWords(
  rows: WordRow[], options: WordOptions,
  kinds: ReadonlyMap<string, SourceKind | 'unknown'> = new Map(),
) {
  const { term, days, source } = options;
  const match = wordMatcher(term);
  const eligible: WordRow[] = [];
  const matches: Hit[] = [];
  let min = '', max = '';
  // Keep the same calendar when the source changes, including empty periods.
  for (const row of rows) {
    if (!min || row.date < min) min = row.date;
    if (row.date > max) max = row.date;
    if (!row.quotable || !row.quote.trim()) continue;
    const kind = kinds.get(row.docId);
    if (source === 'official' && !row.official) continue;
    if (source === 'direct' && kind !== 'speech' && kind !== 'sns') continue;
    if (source !== 'all' && source !== 'official' && source !== 'direct' && kind !== source) continue;
    eligible.push(row);
    const spans = match(row.quote);
    if (spans.length) matches.push({ row, spans });
  }
  if (!min || !max) throw new Error('발언 자료가 없습니다.');
  matches.sort((a, b) => b.row.date.localeCompare(a.row.date) || a.row.id.localeCompare(b.row.id));
  const period = ({ start, end }: DateRange): Period => {
    const total = eligible.filter(row => row.date >= start && row.date <= end).length;
    const hits = matches.filter(({ row }) => row.date >= start && row.date <= end);
    return {
      start, end, rows: hits, total, count: hits.reduce((n, h) => n + h.spans.length, 0),
      share: total ? 100 * hits.length / total : null,
      partial: start < min || end > max,
    };
  };
  const at = options.at || shiftDay(max, 1 - days);
  const after = period({ start: at, end: shiftDay(at, days - 1) });
  const before = period(previousRange(after));
  const delta = before.partial || after.partial || before.share == null || after.share == null
    ? null : after.share - before.share;
  const months: Period[] = [];
  for (let month = min.slice(0, 7); month <= max.slice(0, 7);) {
    const range = monthRange(month);
    months.push(period(range));
    month = shiftDay(range.end, 1).slice(0, 7);
  }
  return { before, after, delta, months, all: period({ start: min, end: max }) };
}

// Keywords are a vocabulary only. Check the direct quotation again so a
// label from a heading, indirect passage or overlapping substring cannot count.
export function companionWords(rows: WordRow[], term: string, before: Period, after: Period) {
  const compact = (s: string) => fold(s).replace(/\s/g, '');
  const query = compact(term);
  const labels = new Set(rows.flatMap(row => row.keywords || []));
  const periods = [before, after].map(p => p.rows.map(hit => ({
    hit, text: compact(hit.row.quote),
  })));
  const out: { label: string; before: Hit[]; after: Hit[]; total: number }[] = [];
  for (const label of labels) {
    const key = compact(label);
    if (key.length < 2 || query.includes(key) || key.includes(query)) continue;
    const matches = wordMatcher(label);
    const [a, b] = periods.map(items => items.filter(({ hit, text }) =>
      (text.includes(key) || (key === '전세' && text.includes('전셋값'))) &&
      matches(hit.row.quote).some(([start, end]) =>
        hit.spans.every(([left, right]) => end <= left || start >= right)
      )).map(({ hit }) => hit));
    const total = a.length + b.length;
    if (total >= 2) out.push({ label, before: a, after: b, total });
  }
  return out.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'ko')).slice(0, 6);
}

// Only adjacent, verified paragraphs from the very same source. A missing
// paragraph must never be bridged by the next hit, article or event.
export function neighbors(row: WordRow, byParagraph: ReadonlyMap<string, WordRow>) {
  const m = /^(.*-P)(\d+)$/.exec(row.paragraphId);
  function adjacent(offset: number) {
    if (!m) return;
    const n = Number(m[2]) + offset;
    const other = byParagraph.get(m[1] + String(n).padStart(2, '0'));
    if (other?.quotable && other.docId === row.docId && other.date === row.date) return other.quote;
  }
  return { previous: adjacent(-1), next: adjacent(1) };
}
