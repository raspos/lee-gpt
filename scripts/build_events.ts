/**
 * 발언 사건·개별 발언 데이터 생성 및 정책 신호 지표 재계산
 *
 * 실행: npx vite-node scripts/build_events.ts  (GitHub Actions에서 Python 파이프라인 다음, 빌드 전에 실행)
 *
 * 1) 검색 코퍼스 문단을 발언자 검증(src/engine/speakerValidator)으로 다시 걸러낸다.
 * 2) 같은 말을 전한 여러 출처를 하나의 개별 발언으로, 같은 회의·행사를 하나의 발언 사건으로 묶는다.
 * 3) 정책 신호(SIGNAL)의 정책별 건수를 '중복 제거된 대통령 발언 수'로 계산한다. 타임라인은 build_timeline_topics.ts가 별도 집계한다.
 *    이전 방식(문서 기준) 값은 legacy 항목으로 남겨 방법론 변경 전후를 비교할 수 있게 한다.
 * 4) 출처별 수집 현황·최신 갱신일·실패 기록을 공개용 파일로 정리한다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { validateCorpus } from '../src/engine/speakerValidator';
import { buildEvents, buildSegments } from '../src/engine/eventBuilder';
import { makeSignalRows, signalMetrics } from '../src/engine/signalMetrics';
import type { SearchParagraph, TrackerDataset } from '../src/types';

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public', 'data');
const RAW = path.join(ROOT, 'data', 'raw');
const read = (p: string) => JSON.parse(fs.readFileSync(p, 'utf-8'));

const corpus: { updated_at: string; paragraphs: SearchParagraph[] } = read(path.join(PUB, 'search_corpus.json'));
const signal = read(path.join(PUB, 'signal.json'));
const taxonomy = read(path.join(PUB, 'taxonomy.json'));
const transparency = read(path.join(PUB, 'data_transparency.json'));

const t0 = Date.now();
const { evidence, stats } = validateCorpus(corpus.paragraphs);
const { segments } = buildSegments(evidence);
const events = buildEvents(evidence, segments);
const evById = new Map(evidence.map((e) => [e.id, e]));
// The tracker starts with Python keyword candidates. Publish references only
// after the same attribution checks as the search index, including on CI rebuilds.
const trackerPath = path.join(PUB, 'tracker.json');
const tracker: TrackerDataset = read(trackerPath);
for (const policy of tracker.policies) {
  policy.related_speeches = policy.related_speeches.filter(speech => {
    const source = evById.get(speech.paragraph_id);
    return source && source.docId === speech.doc_id && source.p.url === speech.url && source.date === speech.speech_date;
  });
  for (const link of policy.related_followup_docs) {
    if (!link.explicit_citation) continue;
    const source = evById.get(link.speech_paragraph_id || '');
    if (!link.evidence || !source?.p.dir || source.kind === 'news' || source.docId !== link.speech_id ||
        source.p.url !== link.speech_url || source.p.text.trim() !== link.speech_excerpt?.trim()) {
      throw new Error('재검증이 필요한 정책 연결 ' + policy.policy_id + ' ' + link.doc_id);
    }
  }
  for (const d of policy.directives) {
    const source = evById.get(d.paragraph_id);
    if (!source?.p.dir || source.docId !== d.doc_id || source.p.url !== d.url ||
        source.date !== d.date || source.p.text.trim() !== d.text.trim()) {
      throw new Error('지시 근거 불일치 ' + d.paragraph_id);
    }
  }
}
// Count actual task members only. A keyword hit is neither a directive nor a repeat.
const reviewedIds = new Set(tracker.policies.flatMap(t => t.directives.map(d => d.paragraph_id)));
if (reviewedIds.size !== evidence.filter(e => e.p.dir).length ||
    reviewedIds.size !== tracker.summary.total_directive_paragraphs_in_corpus)
  throw new Error('지시 문단 집계와 추적 근거가 다릅니다. Python 집계부터 다시 실행하세요.');
fs.writeFileSync(trackerPath, JSON.stringify(tracker));
// Search and topic analysis need confirmed records only. Load the full review
// queue, including every candidate paragraph, on the tracker page itself.
const lookup = tracker.policies.filter(p => p.task_status === 'confirmed')
  .map(p => ({ ...p, directives: [], events: [], related_followup_docs: p.related_followup_docs.filter(d => d.explicit_citation) }));
fs.writeFileSync(path.join(PUB, 'tracker_lookup.json'), JSON.stringify({policies: lookup}));

const signalRows = makeSignalRows(segments, evById);
fs.writeFileSync(path.join(PUB, 'signal_evidence.json'), JSON.stringify(signalRows));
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
const exclusionBreakdown = Object.fromEntries(Object.entries(stats).filter(([k]) => k.startsWith('excluded_')));
const precheckPath = path.join(ROOT, 'data', 'processed', 'speaker_exclusions.json');
const precheck: { reason: string }[] | undefined = fs.existsSync(precheckPath) ? read(precheckPath) : undefined;
const prevalidationExclusions = precheck?.reduce<Record<string, number>>((counts, item) => {
  counts[item.reason] = (counts[item.reason] ?? 0) + 1;
  return counts;
}, {});
const xLatest = rawCounts.find(r => r.source === '대통령 공식 X')?.latest;
const boardLatest = rawCounts.find(r => r.source === '대통령실 공식 SNS 게시판')?.latest;
if (Object.values(exclusionBreakdown).reduce((a, b) => a + b, 0) !== corpus.paragraphs.length - evidence.length) {
  throw new Error('문단 검증 통계와 제외 사유별 합계가 일치하지 않습니다.');
}

const summary = {
  updated_at: maxDate,
  method:
    '공식 발언록·SNS·브리핑·언론 보도에서 발언 후보를 추린 뒤 문단별로 화자를 재검증합니다. 날짜 차이가 이틀 이내인 서로 다른 문서에서 인용문 또는 간접 인용을 두 글자씩 겹쳐 나눈 고유 조합 중 작은 집합의 60% 이상이 일치하면 한 발언으로 묶습니다. 같은 발언을 전하거나 같은 날 같은 회의명으로 확인된 공식 문서는 한 사건으로 묶습니다.',
  counts: {
    raw_documents_total: rawCounts.reduce((a, r) => a + r.documents, 0),
    corpus_paragraphs: corpus.paragraphs.length,
    documents_with_validated_remarks: docSeen.size,
    validated_paragraphs: evidence.length,
    excluded_paragraphs: corpus.paragraphs.length - evidence.length,
    exclusion_breakdown: exclusionBreakdown,
    prevalidation_exclusions: prevalidationExclusions,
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
    `공식 X 원본의 최신 자료일은 ${xLatest || '미확인'}, 대통령실 공식 SNS 게시판은 ${boardLatest || '미확인'}입니다. 게시판으로 일부 보완할 수 있지만 두 출처의 수록 범위는 다릅니다.`,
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
  segments: e.segments.map((s) => ({ text: s.text, q: s.quotable, a: s.attribution, kind: s.kind, cats: s.cats, dir: s.dir })),
  segmentCount: e.segments.length,
}));
fs.writeFileSync(path.join(PUB, 'events.json'), JSON.stringify({ updated_at: maxDate, summary, events: eventsOut }));

// ── 정책 신호 재계산 (중복 제거된 개별 발언 기준)
// A standalone rebuild must not retain earlier segment counts or overwrite the
// original document-level series with counts produced on a previous run.
const original = signal.methodology?.legacy_document_based;
function segInRange(a: string, b: string) {
  return segRep.filter(({ s }) => s.date >= a && s.date <= b);
}
const legacy: Record<string, unknown> = {};
for (const [key, period] of Object.entries<Record<string, any>>(signal.periods)) {
  const metrics = signalMetrics(signalRows, { start: period.start_date, end: period.end_date }, false, allCats);
  const cur = segInRange(period.start_date, period.end_date);
  const prev = metrics.comparable ? segInRange(metrics.prior.start, metrics.prior.end) : [];
  period.prev_start_date = metrics.prior.start;
  period.prev_end_date = metrics.prior.end;
  period.comparable = metrics.comparable;
  const curTotal = Math.max(cur.length, 1);
  const prevTotal = Math.max(prev.length, 1);
  legacy[key] = original?.periods?.[key] ?? {
    total_documents: period.total_documents,
    categories: period.categories.map((c: any) => ({ category: c.category, count: c.count, share_pct: c.share_pct })),
  };
  const count = (arr: typeof cur, cat: string) => arr.filter(({ s }) => s.cats.includes(cat)).length;
  const rows = allCats.map((cat) => {
    const old = period.categories.find((c: any) => c.category === cat) || {};
    const cnt = count(cur, cat);
    const pc = count(prev, cat);
    const share = Math.round((cnt / curTotal) * 1000) / 10;
    const prevShare = prev.length ? Math.round((pc / prevTotal) * 1000) / 10 : 0;
    const inCat = cur.filter(({ s }) => s.cats.includes(cat));
    const sample = inCat[inCat.length - 1]?.rep;
    return {
      ...old,
      category: cat,
      count: cnt,
      share_pct: share,
      prev_count: pc,
      prev_share_pct: prevShare,
      delta_share_pct: metrics.categories.find(item => item.label === cat)?.delta ?? null,
      directive_count: inCat.filter(({ s }) => s.dir).length,
      deadline_count: inCat.filter(({ rep }) => rep.p.dl.length > 0).length,
      org_mention_count: inCat.filter(({ rep }) => rep.p.orgs.length > 0).length,
      news_only_count: inCat.filter(({ s }) => !s.official).length,
      sample_doc: sample ? { doc_id: sample.docId, title: sample.p.title, speech_date: sample.date } : undefined,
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
  period.top_keywords = metrics.keywords.slice(0, 30).map(({label, items}) => ({ keyword: label, count: items.length }));
  period.directive_distribution = metrics.types.map(({label, items}) => ({
    type: label, count: items.length, sample_doc_id: items[0].docId,
    sample_title: evById.get(items[0].paragraphId)!.p.title, sample_date: items[0].date,
  }));
  period.cabinet_meetings = metrics.meetings.map(({label, items}) => {
    const first = items[0];
    const p = evById.get(first.paragraphId)!.p;
    return {
      doc_id: label, date: first.date, title: p.title, speech_type: p.type,
      categories: [...new Set(items.flatMap(row => row.cats))],
      keywords: [...new Set(items.flatMap(row => row.keywords))],
      directive_types: [...new Set(items.flatMap(row => row.types))],
      mentioned_orgs: [...new Set(items.flatMap(row => evById.get(row.paragraphId)!.p.orgs))],
      quote: first.quote, segment_count: items.length,
    };
  });
}
signal.directive_distribution = signal.periods.all.directive_distribution;
signal.cabinet_meetings = signal.periods.all.cabinet_meetings;
const legacyMonthly = original?.monthly_series ?? signal.monthly_series.map((m: any) => ({ month: m.month, total_docs: m.total_docs, counts: m.counts }));
signal.monthly_series = signal.monthly_series.map((m: any) => {
  const segs = segRep.filter(({ s }) => s.date.startsWith(m.month));
  const tot = Math.max(segs.length, 1);
  const counts: Record<string, number> = {};
  const shares: Record<string, number> = {};
  for (const cat of allCats) {
    counts[cat] = segs.filter(({ s }) => s.cats.includes(cat)).length;
    shares[cat] = Math.round((counts[cat] / tot) * 1000) / 10;
  }
  return { ...m, total_docs_legacy: m.total_docs_legacy ?? m.total_docs, total_docs: segs.length, directive_docs: segs.filter(({ s }) => s.dir).length, counts, shares };
});
signal.methodology = {
  unit: '중복 제거된 대통령 개별 발언',
  changed_at: maxDate,
  note: '정책별 건수와 비중은 문서 수가 아니라, 여러 출처가 전한 같은 발언을 하나로 묶은 대통령 발언 수로 계산합니다. 언론 보도로만 확인된 발언은 news_only_count로 따로 표시합니다.',
  legacy_document_based: { periods: legacy, monthly_series: legacyMonthly },
};
fs.writeFileSync(path.join(PUB, 'signal.json'), JSON.stringify(signal));

// ── 데이터 투명성 보강
transparency.event_based = summary;
fs.writeFileSync(path.join(PUB, 'data_transparency.json'), JSON.stringify(transparency));

console.log(JSON.stringify(summary.counts, null, 1));
console.log('recent30', JSON.stringify(summary.recent30));
