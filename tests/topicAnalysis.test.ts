import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createEngine } from '../src/engine';
import { classifyMainInput, CORE_TOPICS, resolveTopicDefinition } from '../src/engine/topicCatalog';
import type { TopicReportIndex } from '../src/engine/topicAnalysis';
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

describe('이재명GPT 3.0 주제 탐색 및 입력 분류', () => {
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

describe('이재명GPT 3.0 사전 생성 12대 핵심 주제 검증 (AI OFF 완결성)', () => {
  it('12대 핵심 주제가 모두 사전 생성 JSON에 수록되어 있다', () => {
    expect(Object.keys(prebuilt.topics).length).toBe(12);
    for (const def of CORE_TOPICS) {
      expect(prebuilt.topics[def.slug]).toBeTruthy();
    }
  });

  for (const def of CORE_TOPICS) {
    it(`${def.title} (${def.slug}): 월별 합계 일치 · 시간순 정렬 · 원문 검증 · 5대 분석 완결`, () => {
      const report = prebuilt.topics[def.slug];
      expect(report).toBeTruthy();
      expect(report.contentHash.length).toBeGreaterThanOrEqual(8);

      // 1) 월별 발언 빈도 합계 === 전체 관련 발언 수
      const monthlySum = report.monthly.reduce((acc, m) => acc + m.count, 0);
      expect(monthlySum).toBe(report.stats.remarkCount);
      expect(report.stats.remarkCount).toBe(report.timeline.length);
      expect(report.stats.remarkCount).toBeGreaterThan(0);

      // 2) 타임라인 시간순 정렬 (초기 -> 최근) 및 취임일 이후 제한
      for (let i = 1; i < report.timeline.length; i++) {
        expect(report.timeline[i].date >= report.timeline[i - 1].date).toBe(true);
      }
      for (const item of report.timeline) {
        expect(item.date >= '2025-06-04').toBe(true);
        expect(item.url).toMatch(/^https:\/\//);
        expect(validCorpusDocs.has(item.docId)).toBe(true);
        // 정책과 무관한 신발 농담·토니상 노이즈 배제
        expect(item.text).not.toMatch(/등산화를 바라보며|신발\(밑창\)|어쩌면 해피엔딩/);
      }

      // 3) 대표 발언 6~12건 균형 선정 확인
      const featuredCount = report.timeline.filter((t) => t.isFeatured).length;
      expect(featuredCount).toBeGreaterThanOrEqual(Math.min(6, report.timeline.length));
      expect(featuredCount).toBeLessThanOrEqual(12);

      // 4) 5대 핵심 분석 헤드라인·본문·근거 검증 및 임의 점수 금지
      const { policyShift, consistency, messageContext, fadeOut, wordsAndActions } = report.analyses;
      for (const sec of [policyShift, consistency, messageContext, fadeOut, wordsAndActions]) {
        expect(sec.headline.length).toBeGreaterThan(5);
        expect(sec.summary.length).toBeGreaterThan(20);
        expect(`${sec.headline} ${sec.summary}`).not.toMatch(/일관성\s*점수|일관성\s*\d+점|등급\s*[A-F]/);
      }

      // 5) 모든 인용 근거가 실제 코퍼스 문서 ID를 가리킨다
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
  it('사전 등록 외 주제(저출생, 골프)도 실시간 5대 분석을 생성한다', () => {
    const lowBirth = engine.topicReport('저출생');
    expect(lowBirth.stats.remarkCount).toBeGreaterThan(0);
    expect(lowBirth.monthly.reduce((s, m) => s + m.count, 0)).toBe(lowBirth.stats.remarkCount);

    const golf = engine.topicReport('골프');
    expect(golf.stats.remarkCount).toBeGreaterThan(0);
    expect(golf.isCustom).toBe(true);
  });

  it('자료가 없는 주제는 근거 부족을 명확히 표시하고 발언을 지어내지 않는다', () => {
    const empty = engine.topicReport('화성 이주 세금');
    expect(empty.stats.remarkCount).toBe(0);
    expect(empty.timeline.length).toBe(0);
    expect(empty.analyses.policyShift.status).toBe('insufficient');
    expect(empty.analyses.consistency.status).toBe('insufficient');
    expect(empty.analyses.messageContext.status).toBe('insufficient');
    expect(empty.analyses.fadeOut.status).toBe('insufficient');
    expect(empty.analyses.wordsAndActions.status).toBe('unverified');
  });
});
