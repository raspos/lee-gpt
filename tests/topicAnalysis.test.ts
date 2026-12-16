import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createEngine } from '../src/engine';
import { classifyMainInput, CORE_TOPICS, resolveTopicDefinition } from '../src/engine/topicCatalog';
import { isPolicySubstantive, isThirdPartyClaimOnly, type TopicAnalysisReport, type TopicReportIndex } from '../src/engine/topicAnalysis';
import type { SearchParagraph, TrackedPolicy } from '../src/types';

const PUB = path.resolve(__dirname, '../public/data');
const corpus: { paragraphs: SearchParagraph[] } = JSON.parse(
  fs.readFileSync(path.join(PUB, 'search_corpus.json'), 'utf-8')
);
const tracker: { policies: TrackedPolicy[] } = JSON.parse(
  fs.readFileSync(path.join(PUB, 'tracker.json'), 'utf-8')
);
const prebuilt: TopicReportIndex = JSON.parse(
  fs.readFileSync(path.join(PUB, 'topic_analyses.json'), 'utf-8')
);

const engine = createEngine({
  paragraphs: corpus.paragraphs,
  trackers: tracker.policies,
  stats: [],
});

const validCorpusDocs = new Set(corpus.paragraphs.map((p) => p.doc_id));

function daysApart(a: string, b: string) {
  return Math.abs((Date.parse(a) - Date.parse(b)) / 86400000);
}

function checkFrequency(report: TopicAnalysisReport) {
  const comparison = report.analyses.fadeOut.comparison;
  expect(comparison?.scope).toBe('all');
  const { early, recent } = comparison!;
  expect(recent.days).toBe(90);
  expect(daysApart(early.end, recent.start)).toBe(1);
  expect(early.count + recent.count).toBe(report.stats.remarkCount);
  expect(early.total + recent.total).toBe(report.monthly.reduce((sum, month) => sum + month.totalAllTopics, 0));
  for (const period of [early, recent]) {
    const rows = report.timeline.filter(row => period.start <= row.date && row.date <= period.end);
    expect(period.count).toBe(rows.length);
    expect(period.days).toBe(daysApart(period.start, period.end) + 1);
    expect(period.per30d).toBe(Math.round(3000 * rows.length / period.days) / 100);
    expect(period.sharePct).toBe(Math.round(10000 * rows.length / period.total) / 100);
  }
}

it('자리별 발언 수와 순위는 대표 인용 후보가 아닌 전체 발언 목록과 일치한다', () => {
  for (const report of Object.values(prebuilt.topics)) {
    const totals = new Map<string, number>();
    for (const row of report.timeline) totals.set(row.contextCategory, (totals.get(row.contextCategory) || 0) + 1);
    const contexts = report.analyses.messageContext.contexts;
    expect(contexts.map(c => c.count)).toEqual([...totals.values()].sort((a, b) => b - a).slice(0, 4));
    for (const context of contexts) {
      expect(context.count).toBe(totals.get(context.contextName));
      expect(context.focusCount).toBeLessThanOrEqual(context.count);
    }
  }
});

describe('이재명GPT 3.0 주제 탐색 및 입력 분류', () => {
  it.each(['금리', '야당', '수능'])('새 주제와 대화 양쪽에서 짧은 검색어 그대로 찾기 (%s)', (term) => {
    const hit = classifyMainInput(term);
    expect(hit.mode).toBe('topic');
    if (hit.mode !== 'topic') return;
    const report = engine.topicReport(hit.topic.slug);
    expect(report.title).toBe(term);
    expect(report.timeline.length).toBeGreaterThan(0);
    expect(report.stats.remarkCount).toBe(report.timeline.length);
    expect(report.timeline.every(item => item.text.includes(term))).toBe(true);
    for (const prior of [null, engine.answer('부동산에 대해 뭐라고 했어?').context]) {
      const answer = engine.answer(term, prior);
      expect(answer.citations.length).toBeGreaterThan(0);
      expect(answer.citations.every(c => c.excerpt.includes(term))).toBe(true);
    }
  }, 30000);

  it('단일 주제어 입력 시 해당 주제 분석 페이지로 라우팅된다', () => {
    const r1 = classifyMainInput('부동산');
    expect(r1.mode).toBe('topic');
    if (r1.mode === 'topic') expect(r1.topic.slug).toBe('real-estate');

    const r2 = classifyMainInput('원전');
    expect(r2.mode).toBe('topic');
    if (r2.mode === 'topic') expect(r2.topic.slug).toBe('nuclear-power');

    const r3 = classifyMainInput('기본소득');
    expect(r3.mode).toBe('topic');
    if (r3.mode === 'topic') expect(r3.topic.slug).toBe('basic-income');

    const r4 = classifyMainInput('자유입력주제');
    expect(r4.mode).toBe('topic');
    if (r4.mode === 'topic') expect(r4.topic.isCustom).toBe(true);
  });

  it('자연어 질문은 기존 대화형 질문(ASK) 모드를 유지한다', () => {
    expect(classifyMainInput('부동산 발언을 취임 초기와 최근으로 비교해줘').mode).toBe('ask');
    expect(classifyMainInput('금융권의 이자 장사에 대해 뭐라고 했나요?').mode).toBe('ask');
    expect(classifyMainInput('미국과 중국 중 더 많이 언급한 나라는?').mode).toBe('ask');
  });

  it('기본소득과 기본사회, 원자력 발전과 재생에너지를 엄격히 구분한다', () => {
    const bi = resolveTopicDefinition('기본소득');
    const bs = resolveTopicDefinition('기본사회');
    expect(bi.slug).toBe('basic-income');
    expect(bs.slug).not.toBe('basic-income');

    const nuc = resolveTopicDefinition('원자력 발전');
    const ren = resolveTopicDefinition('재생에너지');
    expect(nuc.slug).toBe('nuclear-power');
    expect(ren.slug).toBe('renewable-energy');
  });
});

describe('이재명GPT 3.0 부동산 분석 품질 회귀 테스트', () => {
  const re = prebuilt.topics['real-estate'];

  it('최신 코퍼스의 검색 월별 집계와 주제 분석의 전체·월별 건수가 일치한다', () => {
    const answer = engine.execute('부동산 월별 발언 빈도', {
      operation: 'trend', topic: '부동산', focus: '', entities: [], granularity: 'monthly',
      from: '', to: '', periods: [], sources: 'all', goal: 'show', analysis: false,
    }, null)!;
    const facts = answer.context.analysisState!.facts as { total: number; months: { m: string; n: number }[] };
    expect(facts.total).toBeGreaterThan(0);
    expect(re.stats.remarkCount).toBe(facts.total);
    expect(re.monthly.reduce((acc, m) => acc + m.count, 0)).toBe(facts.total);
    expect(re.monthly.map((m) => ({ m: m.month, n: m.count }))).toEqual(facts.months);
  });

  it('부동산 PF 유동성 공급 발언(DOC-20250626-2811)을 주택 공급·공적주택으로 분류하지 않는다', () => {
    const pf = re.timeline.find((t) => t.docId === 'DOC-20250626-2811');
    if (pf) {
      expect(pf.subtopic).not.toBe('주택 공급·공적주택');
      expect(pf.subtopic).toBe('부동산 PF·건설경기 관리');
    }
  });

  it('반론 없는 타인의 주장("일각에서 다주택이 임대물건을 공급하는데")을 대표 발언이나 5대 근거에 쓰지 않는다', () => {
    const featuredTexts = re.timeline.filter((t) => t.isFeatured).map((t) => t.text);
    const quoteTexts = [
      ...re.analyses.policyShift.earlyQuotes,
      ...re.analyses.policyShift.recentQuotes,
      ...re.analyses.consistency.principles.flatMap((p) => p.quotes),
      ...re.analyses.messageContext.contexts.map((c) => c.quote),
    ].map((q) => q.text);
    for (const t of [...featuredTexts, ...quoteTexts]) {
      expect(t).not.toMatch(/일각에서 다주택이 임대물건을 공급하는데/);
    }
  });

  it('베트남 신도시 협력 발언(한·베트남 공동언론발표문)을 국내 공적주택 이행 근거로 연결하지 않는다', () => {
    expect(re.timeline.some((t) => /베트남/.test(t.title))).toBe(false);
    for (const item of re.analyses.wordsAndActions.items) {
      if (item.sourceQuote) {
        expect(item.sourceQuote.title).not.toMatch(/베트남/);
      }
    }
  });

  it('대표 발언 타임라인(4~5건)에 최신 주요 발언의 2일 이내 발언이 포함된다', () => {
    const featured = re.timeline.filter((t) => t.isFeatured);
    expect(featured.length).toBeGreaterThanOrEqual(4);
    expect(featured.length).toBeLessThanOrEqual(5);
    const topic = resolveTopicDefinition('부동산');
    const eligible = re.timeline.filter((t) => isPolicySubstantive(t.text, t.quotable) &&
      !isThirdPartyClaimOnly(t.text) && !topic.exclude?.some((ex) => t.title.includes(ex) || t.text.includes(ex)));
    expect(eligible.length).toBeGreaterThan(0);
    expect(daysApart(featured[featured.length - 1].date, eligible[eligible.length - 1].date)).toBeLessThanOrEqual(2);
  });
});

describe('이재명GPT 3.0 사전 생성 12대 핵심 주제 검증 (간결성·정확성·AI OFF 완결성)', () => {
  it('12대 핵심 주제가 모두 사전 생성 JSON에 수록되어 있다', () => {
    expect(Object.keys(prebuilt.topics).length).toBe(12);
    for (const def of CORE_TOPICS) {
      expect(prebuilt.topics[def.slug]).toBeTruthy();
    }
  });

  for (const def of CORE_TOPICS) {
    it(`${def.title} (${def.slug}): 월별 합계 일치 · 시간순 · 최신 대표 발언 · 155자 이하 요약`, () => {
      const report = prebuilt.topics[def.slug];
      expect(report).toBeTruthy();
      expect(report.contentHash.length).toBeGreaterThanOrEqual(8);

      const monthlySum = report.monthly.reduce((acc, m) => acc + m.count, 0);
      expect(monthlySum).toBe(report.stats.remarkCount);
      expect(report.stats.remarkCount).toBe(report.timeline.length);
      expect(report.stats.remarkCount).toBeGreaterThan(0);
      checkFrequency(report);

      for (let i = 1; i < report.timeline.length; i++) {
        expect(report.timeline[i].date >= report.timeline[i - 1].date).toBe(true);
      }
      for (const item of report.timeline) {
        expect(item.date >= '2025-06-04').toBe(true);
        expect(item.url).toMatch(/^https:\/\//);
        expect(validCorpusDocs.has(item.docId)).toBe(true);
      }

      const featured = report.timeline.filter((t) => t.isFeatured);
      expect(featured.length).toBeGreaterThanOrEqual(Math.min(4, report.timeline.length));
      expect(featured.length).toBeLessThanOrEqual(5);
      for (const f of featured) {
        expect(f.text).not.toMatch(/등산화를 바라보며|신발\(밑창\)|어쩌면 해피엔딩/);
      }
      // 대표 발언 중 최소 1건은 해당 주제의 최신 발언과 30일 이내
      const latestItem = featured[featured.length - 1];
      expect(daysApart(latestItem.date, report.stats.latestDate)).toBeLessThanOrEqual(30);

      const { policyShift, consistency, messageContext, fadeOut, wordsAndActions } = report.analyses;
      for (const sec of [policyShift, consistency, messageContext, fadeOut, wordsAndActions]) {
        expect(sec.headline.length).toBeGreaterThan(5);
        expect(sec.summary.length).toBeGreaterThan(20);
        expect(sec.summary.length).toBeLessThanOrEqual(155);
        expect(`${sec.headline} ${sec.summary}`).not.toMatch(/일관성\s*점수|일관성\s*\d+점|등급\s*[A-F]/);
      }

      const allQuotes = [
        ...policyShift.earlyQuotes,
        ...policyShift.recentQuotes,
        ...consistency.principles.flatMap((p) => p.quotes),
        ...messageContext.contexts.map((c) => c.quote),
        ...fadeOut.items.flatMap((f) => (f.sampleQuote ? [f.sampleQuote] : [])),
        ...wordsAndActions.items.flatMap((w) => (w.sourceQuote ? [w.sourceQuote] : [])),
      ];
      for (const q of allQuotes) {
        expect(validCorpusDocs.has(q.docId)).toBe(true);
        expect(q.date >= '2025-06-04').toBe(true);
        expect(q.url).toMatch(/^https:\/\//);
      }
    });
  }
});

describe('이재명GPT 3.0 자유 입력 주제 동적 분석 및 자료 부족 처리', () => {
  it('현재 코퍼스에 없는 트래커 연결은 대통령 발언으로 인용하지 않는다', () => {
    const staleTrackers = structuredClone(tracker.policies);
    for (const policy of staleTrackers) {
      for (const quote of policy.related_speeches || []) quote.doc_id = 'DOC-REMOVED';
    }
    const report = createEngine({ paragraphs: corpus.paragraphs, trackers: staleTrackers, stats: [] }).topicReport('부동산');
    const quotes = report.analyses.wordsAndActions.items.flatMap((item) => item.sourceQuote ? [item.sourceQuote] : []);
    expect(quotes.length).toBeGreaterThan(0);
    for (const quote of quotes) expect(validCorpusDocs.has(quote.docId)).toBe(true);
  });
  it('사전 등록 외 주제(저출생, 골프)도 실시간 5대 분석을 생성한다', () => {
    const lowBirth = engine.topicReport('저출생');
    expect(lowBirth.stats.remarkCount).toBeGreaterThan(0);
    expect(lowBirth.monthly.reduce((s, m) => s + m.count, 0)).toBe(lowBirth.stats.remarkCount);

    const golf = engine.topicReport('골프');
    expect(golf.stats.remarkCount).toBeGreaterThan(0);
    expect(golf.isCustom).toBe(true);
    checkFrequency(lowBirth);
    checkFrequency(golf);
  });

  it('자료가 없는 주제는 근거 부족을 명확히 표시하고 발언을 지어내지 않는다', () => {
    const empty = engine.topicReport('화성 이주 세금');
    expect(empty.stats.remarkCount).toBe(0);
    expect(empty.timeline.length).toBe(0);
    expect(empty.analyses.policyShift.status).toBe('insufficient');
    expect(empty.analyses.consistency.status).toBe('insufficient');
    expect(empty.analyses.messageContext.status).toBe('insufficient');
    expect(empty.analyses.fadeOut.status).toBe('insufficient');
    expect(empty.analyses.fadeOut.comparison).toBeUndefined();
    expect(empty.analyses.wordsAndActions.status).toBe('unverified');
  });
});
