import type { SegmentRecord } from './eventBuilder';
import type { ValidatedEvidence } from './types';
import type { SearchParagraph } from '../types';

/** A row is one deduplicated remark, never an entire document. */
export interface SignalRow {
  id: string;
  paragraphId: string;
  docId: string;
  date: string;
  official: boolean;
  dir: boolean;
  types: string[];
  cats: string[];
  keywords: string[];
  cabinet: boolean;
  quote: string;
  quotable: boolean;
}

export function isCabinetMeeting(p: Pick<SearchParagraph, 'title' | 'event' | 'type'> & { meeting_type?: string }) {
  const name = (p.title + ' ' + p.event).replace(/[\s·ㆍ]/g, '');
  // Older corpora used the same type for cabinet and senior staff meetings.
  if (/수석보좌관|수보회의|비서실장주재/.test(name)) return false;
  return p.meeting_type ? p.meeting_type === '국무회의' :
    p.type.startsWith('국무회의') && name.includes('국무회의');
}

export function makeSignalRows(segments: SegmentRecord[], byId: Map<string, ValidatedEvidence>): SignalRow[] {
  return segments.map(s => {
    const members = s.members.map(id => byId.get(id)!);
    const original = byId.get(s.rep)!;
    // A newspaper quote can outrank a paraphrase. The official-only view needs the official source.
    const rep = s.official && original.kind === 'news'
      ? members.filter(e => e.kind !== 'news').sort((a, b) => b.trust - a.trust)[0]
      : original;
    const types = [...new Set(members.filter(e => e.p.dir).flatMap(e => e.p.dir_types))];
    if (types.length > 1 && types.includes('기타 지시')) types.splice(types.indexOf('기타 지시'), 1);
    const direct = rep.quoteSentences.length > 0;
    return {
      id: s.id, paragraphId: rep.id, docId: rep.docId, date: s.date, official: s.official,
      dir: s.dir, types: s.dir && !types.length ? ['기타 지시'] : types,
      cats: [...new Set(s.cats)], keywords: [...new Set(rep.p.kw)],
      cabinet: (rep.kind === 'speech' || rep.kind === 'briefing') && isCabinetMeeting(rep.p),
      quote: direct ? rep.quoteSentences.map(q => '“' + q + '”').join(' ') : rep.reportSentences.join(' '),
      quotable: direct,
    };
  }).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

export interface DateRange { start: string; end: string }

export function shiftDay(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
}

/** Preceding range of exactly the same inclusive length. */
export function previousRange({ start, end }: DateRange): DateRange {
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  return { start: shiftDay(start, -days), end: shiftDay(start, -1) };
}

/** Reuse the exact same row arrays for a metric and its drilldown. */
export function groupRows<T>(rows: T[], labels: (row: T) => string[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    for (const label of new Set(labels(row))) {
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label)!.push(row);
    }
  }
  return [...groups].map(([label, items]) => ({ label, items }))
    .sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label, 'ko'));
}

export function signalMetrics(rows: SignalRow[], range: DateRange, officialOnly: boolean, fields: string[]) {
  const select = ({start, end}: DateRange) =>
    rows.filter(r => r.date >= start && r.date <= end && (!officialOnly || r.official));
  const current = select(range);
  const prior = previousRange(range);
  const prev = prior.start >= '2025-06-04' ? select(prior) : [];
  const directives = current.filter(r => r.dir);
  const categories = fields.map(label => {
    const items = current.filter(r => r.cats.includes(label));
    const share = current.length ? items.length * 100 / current.length : 0;
    const previousShare = prev.length ? prev.filter(r => r.cats.includes(label)).length * 100 / prev.length : null;
    return { label, items, share, delta: previousShare === null ? null : Number((share - previousShare).toFixed(1)) };
  }).sort((a, b) => b.items.length - a.items.length);
  const months = groupRows(current, row => [row.date.slice(0, 7)]).sort((a, b) => a.label.localeCompare(b.label));
  const keywords = groupRows(current, row => row.keywords);
  const types = groupRows(directives, row => row.types);
  const meetings = groupRows(current.filter(row => row.cabinet), row => [row.docId])
    .sort((a, b) => b.items[0].date.localeCompare(a.items[0].date));
  const pairs = groupRows(current, row => {
    const cats = [...row.cats].sort();
    return cats.flatMap((a, i) => cats.slice(i + 1).map(b => a + ' + ' + b));
  });
  return { current, directives, categories, months, keywords, types, meetings, pairs, prior, comparable: !!prev.length };
}
