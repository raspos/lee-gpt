/**
 * 발언 사건·개별 발언 데이터 생성 및 정책 신호 지표 재계산
 *
 * 실행: npx vite-node scripts/build_events.ts  (GitHub Actions에서 Python 파이프라인 다음, 빌드 전에 실행)
 *
 * 1) 검색 코퍼스 문단을 발언자 검증(src/engine/speakerValidator)으로 다시 걸러낸다.
 * 2) 같은 말을 전한 여러 출처를 하나의 개별 발언으로, 같은 회의·행사를 하나의 발언 사건으로 묶는다.
 * 3) 정책 신호(SIGNAL)·타임라인(TIMELINE)의 정책별 건수를 '문서 수'가 아니라 '중복 제거된 대통령 발언 수'로 다시 계산한다.
 *    이전 방식(문서 기준) 값은 legacy 항목으로 남겨 방법론 변경 전후를 비교할 수 있게 한다.
 * 4) 출처별 수집 현황·최신 갱신일·실패 기록을 공개용 파일로 정리한다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { validateCorpus } from '../src/engine/speakerValidator';
import { buildEvents, buildSegments } from '../src/engine/eventBuilder';
import type { SearchParagraph } from '../src/types';

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public', 'data');
const RAW = path.join(ROOT, 'data', 'raw');
const read = (p: string) => JSON.parse(fs.readFileSync(p, 'utf-8'));

const corpus: { updated_at: string; paragraphs: SearchParagraph[] } = read(path.join(PUB, 'search_corpus.json'));
const signal = read(path.join(PUB, 'signal.json'));
const timelines = read(path.join(PUB, 'timelines.json'));
const taxonomy = read(path.join(PUB, 'taxonomy.json'));
const transparency = read(path.join(PUB, 'data_transparency.json'));

const t0 = Date.now();
const { evidence, stats } = validateCorpus(corpus.paragraphs);
const { segments } = buildSegments(evidence);
const events = buildEvents(evidence, segments);
const evById = new Map(evidence.map((e) => [e.id, e]));
console.log(`validated ${evidence.length}/${corpus.paragraphs.length}, segments ${segments.length}, events ${events.length} (${Date.now() - t0}ms)`);

const allCats: string[] = taxonomy.categories.map((c: { major: string }) => c.major);
const maxDate = evidence.reduce((m, e) => (e.date > m ? e.date : m), '0000-00-00');

// ── 원본 출처별 문서 수 (수집 단계)
const rawFiles: Record<string, string> = {
  'president_speeches.json': '대통령실 연설문',
  'koreakr_speeches.json': '정책브리핑 연설문',
  'president_briefings.json': '대통령실 브리핑',
  'president_sns_board.json': '대통령실 공식 SNS 게시판',
  'official_x_posts.json': '대통령 공식 X',
  'yonhap_news.json': '연합뉴스 (2차 출처)',
};
const rawCounts: { source: string; documents: number; latest: string }[] = [];
for (const [f, label] of Object.entries(rawFiles)) {
  const p = path.join(RAW, f);
  if (!fs.existsSync(p)) continue;
  const arr: { speech_date?: string }[] = read(p);
  rawCounts.push({ source: label, documents: arr.length, latest: arr.reduce((m, x) => ((x.speech_date || '') > m ? x.speech_date || '' : m), '') });
}
const collectionLog = fs.existsSync(path.join(RAW, '_collection_log.json')) ? read(path.join(RAW, '_collection_log.json')) : {};

// ── 개별 발언 단위 집계
const KIND_KO: Record<string, string> = { speech: '연설·회의 발언 원문', sns: '공식 SNS', briefing: '대통령실 브리핑', news: '연합뉴스 보도' };
const segRep = segments.map((s) => ({ s, rep: evById.get(s.rep)! }));
const officialSegs = segments.filter((s) => s.official).length;
const newsOnlySegs = segments.length - officialSegs;
const directSegs = segRep.filter(({ rep }) => rep.attribution === 'direct' || rep.attribution === 'sns_own').length;

const byMonth = new Map<string, { month: string; documents: number; news_documents: number; segments_official: number; segments_news_only: number }>();
const docSeen = new Set<string>();
for (const e of evidence) {
  if (docSeen.has(e.docId)) continue;
  docSeen.add(e.docId);
  const m = e.date.slice(0, 7);
  const row = byMonth.get(m) || { month: m, documents: 0, news_documents: 0, segments_official: 0, segments_news_only: 0 };
  row.documents++;
  if (e.kind === 'news') row.news_documents++;
  byMonth.set(m, row);
}
for (const s of segments) {
  const m = s.date.slice(0, 7);
  const row = byMonth.get(m) || { month: m, documents: 0, news_documents: 0, segments_official: 0, segments_news_only: 0 };
  if (s.official) row.segments_official++;
  else row.segments_news_only++;
  byMonth.set(m, row);
}

const since = (days: number) => new Date(Date.parse(maxDate) - (days - 1) * 86400000).toISOString().slice(0, 10);
const recent30 = since(30);
const recentDocs = new Map<string, string>();
for (const e of evidence) if (e.date >= recent30) recentDocs.set(e.docId, e.kind);
const recentSegs = segments.filter((s) => s.date >= recent30);
const recentByKind: Record<string, number> = {};
recentDocs.forEach((k) => (recentByKind[KIND_KO[k]] = (recentByKind[KIND_KO[k]] || 0) + 1));

const summary = {
  updated_at: maxDate,
  method:
    '공식 원문·브리핑·SNS·보도에 실린 대통령 발언을 문단 단위로 발언자 검증한 뒤, 날짜 ±2일 안에서 인용 문장이 60% 이상 겹치는 자료를 같은 발언으로 묶었습니다. 같은 발언을 공유하거나 같은 날 같은 회의명을 가진 문서는 하나의 발언 사건으로 묶었습니다.',
  counts: {
    raw_documents_total: rawCounts.reduce((a, r) => a + r.documents, 0),
    corpus_paragraphs: corpus.paragraphs.length,
    documents_with_validated_remarks: docSeen.size,
    validated_paragraphs: evidence.length,
    excluded_paragraphs: corpus.paragraphs.length - evidence.length,
    exclusion_breakdown: Object.fromEntries(Object.entries(stats).filter(([k]) => k.startsWith('excluded_'))),
    segments_total: segments.length,
    segments_official: officialSegs,
    segments_news_only: newsOnlySegs,
    segments_direct: directSegs,
    official_coverage_pct: Math.round((officialSegs / Math.max(segments.length, 1)) * 1000) / 10,
    events_total: events.length,
    events_official: events.filter((e) => e.official).length,
    events_news_only: events.filter((e) => e.newsOnly).length,
    video_transcripts: 0,
  },
  raw_by_source: rawCounts,
  recent30: {
    from: recent30,
    to: maxDate,
    documents_by_kind: recentByKind,
    segments_official: recentSegs.filter((s) => s.official).length,
    segments_news_only: recentSegs.filter((s) => !s.official).length,
  },
  by_month: Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month)),
  collection_log: collectionLog,
  limitations: [
    'KTV·대통령실 유튜브 영상 자막은 아직 수집하지 않았습니다(영상 자막 확보 0건). 영상 시점 이동 기능은 자막을 확보한 뒤 제공합니다.',
    '대통령 공식 X 게시물은 별도 아카이브 파일로만 갱신되어 2026년 10월 11일 이후 게시물은 대통령실 공식 SNS 게시판 자료로 보완합니다.',
    '같은 발언 판별은 문장 겹침 기준의 자동 판정이므로, 표현을 크게 바꿔 전한 보도는 별도 발언으로 남을 수 있습니다.',
  ],
};

// ── 아카이브용 발언 사건 (가볍게)
const eventsOut = events.map((e) => ({
  id: e.id,
  date: e.date,
  title: e.title,
  type: e.type,
  official: e.official,
  cats: e.cats,
  rep: { docId: e.rep.docId, kind: e.rep.kind, url: e.rep.url, title: e.rep.title },
  sources: e.sources.map((s) => ({ docId: s.docId, kind: s.kind, url: s.url, date: s.date, title: s.title })),
  segments: e.segments.slice(0, 6).map((s) => ({ text: s.text, q: s.quotable, a: s.attribution, cats: s.cats, dir: s.dir })),
  segmentCount: e.segments.length,
}));
// 서비스가 참조할 데이터 버전 (브라우저 캐시 무효화 + 화면의 '자료 기준일')
import crypto from 'node:crypto';
const corpusHash = crypto.createHash('sha1').update(fs.readFileSync(path.join(PUB, 'search_corpus.json'))).digest('hex').slice(0, 12);
const futureDated = evidence.filter((e) => e.date > new Date(Date.now() + 86400000).toISOString().slice(0, 10)).length;
fs.writeFileSync(
  path.join(PUB, 'version.json'),
  JSON.stringify({ data_until: maxDate, built_at: new Date().toISOString(), corpus_hash: corpusHash, paragraphs: corpus.paragraphs.length, future_dated_excluded: futureDated })
);
fs.writeFileSync(path.join(PUB, 'events.json'), JSON.stringify({ updated_at: maxDate, summary, events: eventsOut }));

// ── 정책 신호 재계산 (중복 제거된 개별 발언 기준)
// 같은 파일에 두 번 적용하지 않는다 (Python 파이프라인이 매번 문서 기준 원본을 새로 만든다)
if (signal.methodology) {
  console.log('signal.json은 이미 발언 기준으로 재계산돼 있어 지표 재계산을 건너뜁니다.');
  fs.writeFileSync(path.join(PUB, 'data_transparency.json'), JSON.stringify({ ...transparency, event_based: summary }));
  process.exit(0);
}
function segInRange(a: string, b: string) {
  return segRep.filter(({ s }) => s.date >= a && s.date <= b);
}
const legacy: Record<string, unknown> = {};
for (const [key, period] of Object.entries<Record<string, any>>(signal.periods)) {
  const cur = segInRange(period.start_date, period.end_date);
  const prev = key === 'all' ? [] : segInRange(period.prev_start_date, period.prev_end_date);
  const curTotal = Math.max(cur.length, 1);
  const prevTotal = Math.max(prev.length, 1);
  legacy[key] = {
    total_documents: period.total_documents,
    categories: period.categories.map((c: any) => ({ category: c.category, count: c.count, share_pct: c.share_pct })),
  };
  const count = (arr: typeof cur, cat: string) => arr.filter(({ s }) => s.cats.includes(cat)).length;
  const rows = allCats.map((cat) => {
    const old = period.categories.find((c: any) => c.category === cat) || {};
    const cnt = count(cur, cat);
    const pc = count(prev, cat);
    const share = Math.round((cnt / curTotal) * 1000) / 10;
    const prevShare = prev.length ? Math.round((pc / prevTotal) * 1000) / 10 : share;
    const inCat = cur.filter(({ s }) => s.cats.includes(cat));
    const sample = inCat[0]?.rep;
    return {
      ...old,
      category: cat,
      count: cnt,
      share_pct: share,
      prev_count: pc,
      prev_share_pct: prevShare,
      delta_share_pct: prev.length ? Math.round((share - prevShare) * 10) / 10 : 0,
      directive_count: inCat.filter(({ s }) => s.dir).length,
      deadline_count: inCat.filter(({ rep }) => rep.p.dl.length > 0).length,
      org_mention_count: inCat.filter(({ rep }) => rep.p.orgs.length > 0).length,
      news_only_count: inCat.filter(({ s }) => !s.official).length,
      sample_doc: sample ? { doc_id: sample.docId, title: sample.p.title, speech_date: sample.date } : old.sample_doc,
    };
  });
  rows.sort((a, b) => b.count - a.count);
  period.categories = rows;
  period.total_documents_legacy = period.total_documents;
  period.total_segments = cur.length;
  period.total_directives = cur.filter(({ s }) => s.dir).length;
  period.total_with_deadlines = cur.filter(({ rep }) => rep.p.dl.length > 0).length;
  period.total_with_orgs = cur.filter(({ rep }) => rep.p.orgs.length > 0).length;
  period.total_with_numbers = cur.filter(({ rep }) => rep.p.nums.length > 0).length;
  period.total_news_only_segments = cur.filter(({ s }) => !s.official).length;
}
const legacyMonthly = signal.monthly_series.map((m: any) => ({ month: m.month, total_docs: m.total_docs, counts: m.counts }));
signal.monthly_series = signal.monthly_series.map((m: any) => {
  const segs = segRep.filter(({ s }) => s.date.startsWith(m.month));
  const tot = Math.max(segs.length, 1);
  const counts: Record<string, number> = {};
  const shares: Record<string, number> = {};
  for (const cat of allCats) {
    counts[cat] = segs.filter(({ s }) => s.cats.includes(cat)).length;
    shares[cat] = Math.round((counts[cat] / tot) * 1000) / 10;
  }
  return { ...m, total_docs_legacy: m.total_docs, total_docs: segs.length, directive_docs: segs.filter(({ s }) => s.dir).length, counts, shares };
});
signal.methodology = {
  unit: '중복 제거된 대통령 개별 발언',
  changed_at: maxDate,
  note: '정책별 건수와 비중은 문서 수가 아니라, 여러 출처가 전한 같은 발언을 하나로 묶은 대통령 발언 수로 계산합니다. 언론 보도로만 확인된 발언은 news_only_count로 따로 표시합니다.',
  legacy_document_based: { periods: legacy, monthly_series: legacyMonthly },
};
fs.writeFileSync(path.join(PUB, 'signal.json'), JSON.stringify(signal));

// ── 타임라인 분야별 건수 재계산
for (const d of timelines.domains) {
  const segs = segRep.filter(({ s }) => s.cats.some((c) => d.majors.includes(c)));
  d.total_speeches_legacy = d.total_speeches;
  d.total_speeches = segs.length;
  d.directive_speeches = segs.filter(({ s }) => s.dir).length;
  const mf = new Map<string, number>();
  for (const { s } of segs) mf.set(s.date.slice(0, 7), (mf.get(s.date.slice(0, 7)) || 0) + 1);
  d.monthly_frequency = Array.from(mf.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, count]) => ({ month, count }));
}
timelines.methodology = signal.methodology.note;
fs.writeFileSync(path.join(PUB, 'timelines.json'), JSON.stringify(timelines));

// ── 데이터 투명성 보강
transparency.event_based = summary;
fs.writeFileSync(path.join(PUB, 'data_transparency.json'), JSON.stringify(transparency));

console.log(JSON.stringify(summary.counts, null, 1));
console.log('recent30', JSON.stringify(summary.recent30));
