/**
 * 발언 사건(Event) → 개별 발언(Segment) → 출처(Source) 구조
 *
 * - 개별 발언: 서로 다른 자료가 같은 말을 전한 경우(날짜 ±2일, 인용 문장 포함도 0.6 이상) 하나로 묶는다.
 *   대표 출처는 신뢰도가 가장 높은 자료(연설·회의 원문 > 공식 SNS > 브리핑 > 보도).
 * - 발언 사건: 같은 개별 발언을 공유하는 문서, 같은 날 같은 회의명(예: 제50회 국무회의)을 가진 공식 문서를 하나의 사건으로 묶는다.
 *   같은 행사에서 나온 서로 다른 정책 발언은 사건 안의 서로 다른 개별 발언으로 남는다.
 */
import type { SourceKind, ValidatedEvidence } from './types';
import { compact } from './normalize';

export interface SegmentRecord {
  id: string;
  date: string;
  /** 대표 근거 id */
  rep: string;
  members: string[];
  kinds: SourceKind[];
  official: boolean;
  cats: string[];
  dir: boolean;
}

export interface EventSource {
  docId: string;
  kind: SourceKind;
  date: string;
  title: string;
  url: string;
  src: string;
}

export interface EventRecord {
  id: string;
  date: string;
  title: string;
  type: '국무회의' | '수석보좌관회의' | '업무보고' | '기자회견' | '연설·간담회' | '공식 SNS' | '언론 보도';
  official: boolean;
  newsOnly: boolean;
  cats: string[];
  rep: EventSource;
  sources: EventSource[];
  segments: { id: string; text: string; kind: SourceKind; attribution: string; quotable: boolean; cats: string[]; dir: boolean }[];
}

const KIND_RANK: Record<SourceKind, number> = { speech: 4, sns: 3, briefing: 2, news: 1 };

function segText(e: ValidatedEvidence): string {
  return (e.quoteSentences.length ? e.quoteSentences : e.reportSentences).join(' ');
}

function bigramSet(s: string): Set<string> {
  const c = compact(s);
  const out = new Set<string>();
  for (let i = 0; i < c.length - 1; i++) out.add(c.slice(i, i + 2));
  return out;
}

function containmentSets(a: Set<string>, b: Set<string>): number {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  if (small.size === 0) return 0;
  let inter = 0;
  small.forEach((g) => {
    if (big.has(g)) inter++;
  });
  return inter / small.size;
}

function dayNum(d: string): number {
  return Math.floor(Date.parse(d) / 86400000);
}

/** 회의·행사 이름 정규화 (같은 날 공식 문서끼리 묶기 위한 키) */
export function eventKey(e: ValidatedEvidence): string {
  const t = (e.p.title || '').replace(/^\d{1,2}\/\d{1,2}\s*\([월화수목금토일]\)\s*/, '')
    .replace(/수석[\s·ㆍ‧・-]*보좌관/g, '수석보좌관');
  const m = t.match(/제\s?\d+\s?(회|차)\s?(임시\s?)?(국무회의|수석보좌관\s?회의|비상경제점검회의|대통령\s?주재\s?수석보좌관\s?회의)/);
  if (m) return compact(m[0]).replace('대통령주재', '');
  if (/수석보좌관\s*회의|수보회의|대수보/.test(t)) return '수석보좌관회의';
  if (/국무회의/.test(t)) return '국무회의';
  if (/업무보고/.test(t)) return compact(t.replace(/관련.*$/, '')).slice(0, 24);
  if (/시정연설/.test(t)) return '시정연설';
  if (/기자회견|기자간담회/.test(t)) return '기자회견';
  return '';
}

function eventType(es: ValidatedEvidence[], official: boolean, repKind: SourceKind): EventRecord['type'] {
  const titles = es.filter((e) => e.kind !== 'news').map((e) => `${e.p.title} ${e.p.type}`).join(' ');
  if (!official) return '언론 보도';
  if (repKind === 'sns') return '공식 SNS';
  if (/수석[\s·ㆍ‧・-]*보좌관\s*회의|수보회의|대수보/.test(titles)) return '수석보좌관회의';
  if (/국무회의/.test(titles)) return '국무회의';
  if (/업무보고/.test(titles)) return '업무보고';
  if (/기자회견|기자간담회|질의응답/.test(titles)) return '기자회견';
  if (es.every((e) => e.kind === 'sns')) return '공식 SNS';
  return '연설·간담회';
}

class UnionFind {
  parent = new Map<string, string>();
  find(x: string): string {
    let p = this.parent.get(x) ?? x;
    if (p !== x) {
      p = this.find(p);
      this.parent.set(x, p);
    }
    return p;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

export function buildSegments(evidence: ValidatedEvidence[]): { segments: SegmentRecord[]; segmentOf: Map<string, string> } {
  const sorted = [...evidence].sort((a, b) => a.date.localeCompare(b.date) || b.trust - a.trust);
  const segs: { rec: SegmentRecord; set: Set<string>; day: number; docs: Set<string> }[] = [];
  const segmentOf = new Map<string, string>();
  let windowStart = 0;
  for (const e of sorted) {
    const t = segText(e);
    const set = bigramSet(t);
    const d = dayNum(e.date);
    while (windowStart < segs.length && segs[windowStart].day < d - 2) windowStart++;
    let hit: (typeof segs)[number] | null = null;
    if (set.size >= 6) {
      for (let i = segs.length - 1; i >= windowStart; i--) {
        const s = segs[i];
        if (s.docs.has(e.docId)) continue; // 같은 문서의 다른 문단은 서로 다른 발언
        if (containmentSets(set, s.set) >= 0.6) {
          hit = s;
          break;
        }
      }
    }
    if (hit) {
      hit.rec.members.push(e.id);
      if (!hit.rec.kinds.includes(e.kind)) hit.rec.kinds.push(e.kind);
      hit.docs.add(e.docId);
      for (const c of e.p.cat) if (!hit.rec.cats.includes(c)) hit.rec.cats.push(c);
      hit.rec.dir = hit.rec.dir || e.p.dir;
      if (e.kind !== 'news') hit.rec.official = true;
      segmentOf.set(e.id, hit.rec.id);
    } else {
      const rec: SegmentRecord = {
        id: `S-${e.id}`,
        date: e.date,
        rep: e.id,
        members: [e.id],
        kinds: [e.kind],
        official: e.kind !== 'news',
        cats: [...e.p.cat],
        dir: e.p.dir,
      };
      segs.push({ rec, set, day: d, docs: new Set([e.docId]) });
      segmentOf.set(e.id, rec.id);
    }
  }
  // 대표 근거: 신뢰도 최고
  const byId = new Map(evidence.map((e) => [e.id, e]));
  for (const s of segs) {
    let best = byId.get(s.rec.rep)!;
    for (const m of s.rec.members) {
      const e = byId.get(m)!;
      if (KIND_RANK[e.kind] > KIND_RANK[best.kind] || (e.kind === best.kind && e.trust > best.trust)) best = e;
    }
    s.rec.rep = best.id;
    s.rec.date = best.kind === 'news' ? s.rec.date : best.date;
  }
  return { segments: segs.map((s) => s.rec), segmentOf };
}

export function buildEvents(evidence: ValidatedEvidence[], segments: SegmentRecord[]): EventRecord[] {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const uf = new UnionFind();
  const docsOf = new Map<string, ValidatedEvidence[]>();
  for (const e of evidence) {
    const arr = docsOf.get(e.docId);
    if (arr) arr.push(e);
    else docsOf.set(e.docId, [e]);
    uf.find(e.docId);
  }
  // 1) 같은 발언을 공유하는 문서 묶기
  for (const s of segments) {
    const docs = Array.from(new Set(s.members.map((m) => byId.get(m)!.docId)));
    for (let i = 1; i < docs.length; i++) uf.union(docs[0], docs[i]);
  }
  // 2) 같은 날 같은 회의명의 공식 문서 묶기
  const keyMap = new Map<string, string>();
  docsOf.forEach((es, docId) => {
    const e = es[0];
    if (e.kind === 'news' || e.kind === 'sns') return;
    const k = eventKey(e);
    if (!k) return;
    const key = `${e.date}|${k}`;
    const prev = keyMap.get(key);
    if (prev) uf.union(prev, docId);
    else keyMap.set(key, docId);
  });

  const groups = new Map<string, string[]>();
  docsOf.forEach((_es, docId) => {
    const r = uf.find(docId);
    const arr = groups.get(r);
    if (arr) arr.push(docId);
    else groups.set(r, [docId]);
  });

  const segByRep = new Map<string, SegmentRecord>();
  const segOfEvidence = new Map<string, SegmentRecord>();
  for (const s of segments) {
    segByRep.set(s.rep, s);
    for (const m of s.members) segOfEvidence.set(m, s);
  }

  const events: EventRecord[] = [];
  groups.forEach((docIds) => {
    const es = docIds.flatMap((d) => docsOf.get(d)!);
    const official = es.some((e) => e.kind !== 'news');
    const sources: EventSource[] = docIds.map((d) => {
      const e = docsOf.get(d)![0];
      return { docId: d, kind: e.kind, date: e.date, title: e.p.title, url: e.p.url, src: e.p.src };
    });
    sources.sort((a, b) => KIND_RANK[b.kind] - KIND_RANK[a.kind] || a.date.localeCompare(b.date));
    const rep = sources[0];
    const officialDates = sources.filter((s) => s.kind !== 'news').map((s) => s.date).sort();
    const date = officialDates[0] || sources.map((s) => s.date).sort()[0];
    const segIds = new Set<string>();
    const segs: EventRecord['segments'] = [];
    // 사건 안의 개별 발언 (중복 제거)
    const ordered = [...es].sort((a, b) => b.trust - a.trust);
    for (const e of ordered) {
      const s = segOfEvidence.get(e.id);
      if (!s || segIds.has(s.id)) continue;
      segIds.add(s.id);
      const repEv = byId.get(s.rep)!;
      const text = segText(repEv);
      segs.push({
        id: s.id,
        text: text.length > 180 ? `${text.slice(0, 178)}…` : text,
        attribution: repEv.attribution,
        kind: repEv.kind,
        quotable: repEv.quoteSentences.length > 0,
        cats: s.cats,
        dir: s.dir,
      });
    }
    const cats = Array.from(new Set(segs.flatMap((s) => s.cats)));
    const repEv = docsOf.get(rep.docId)![0];
    let title = rep.title;
    if (rep.kind === 'briefing') title = repEv.venue.replace(/\s*관련 브리핑$/, '');
    else if (rep.kind === 'speech') title = repEv.venue.replace(/[「」]/g, '');
    else if (rep.kind === 'sns') title = '공식 SNS 게시물';
    events.push({
      id: `E-${rep.docId}`,
      date,
      title,
      type: eventType(es, official, rep.kind),
      official,
      newsOnly: !official,
      cats,
      rep,
      sources,
      segments: segs,
    });
  });
  events.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  return events;
}
