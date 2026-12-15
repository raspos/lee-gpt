import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertAllowedModel,
  estimateUsageCost,
  normalizeReasoningEffort,
  resolveAiModelConfig,
} from '../src/engine/aiModelConfig';
import {
  auditTopicReport32,
  cleanJournalisticHeadline,
  cleanJournalisticSummary,
  rehydrateVerifiedQuotes,
  stripBannedCliches,
  type FullTopicRemarkRecord,
} from '../src/engine/analysisValidator';
import type { TopicAnalysisReport, TopicReportIndex } from '../src/engine/topicAnalysis';
import { CORE_TOPICS } from '../src/engine/topicCatalog';
import type { SearchParagraph } from '../src/types';
import { assessDeltaSignificance, canReuseTopicAnalyses, preserveAnalysesWithFreshStats } from '../scripts/build_topic_analyses';
import { CostLedgerManager } from '../scripts/lib/costLedger';
import { chunkDossierIfNeeded } from '../scripts/lib/deepPolicyAnalyzer';

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public', 'data');

describe('이재명GPT 3.2 모델 설정 · 가드 · 비용 계산', () => {
  it('기본 설정과 환경변수 오버라이드 및 Astra 차단을 검증한다', () => {
    const def = resolveAiModelConfig({});
    expect(def.primaryModel).toBe('gpt-6-luna');
    expect(def.primaryEffort).toBe('high');
    expect(def.deepModel).toBe('gpt-6.2-sol');
    expect(def.deepEffort).toBe('high');
    expect(def.verifyModel).toBe('gpt-6-luna');
    expect(def.qaModel).toBe('gpt-6-luna');
    expect(def.monthlyBudgetKrw).toBe(50000);

    const custom = resolveAiModelConfig({
      AI_PRIMARY_MODEL: 'gpt-6-luna',
      AI_VERIFY_MODEL: 'gpt-6.2-sol',
      AI_VERIFY_EFFORT: 'none',
      AI_MONTHLY_BUDGET_KRW: '40000',
    });
    expect(custom.verifyModel).toBe('gpt-6.2-sol');
    expect(custom.verifyEffort).toBe('low');
    expect(custom.monthlyBudgetKrw).toBe(40000);

    expect(() => assertAllowedModel('gpt-6-astra')).toThrow(/Astra/);
    expect(() => assertAllowedModel('gpt-6.2-astra')).toThrow(/Astra/);
    expect(normalizeReasoningEffort('gpt-6.2-sol', 'none')).toBe('low');
    expect(normalizeReasoningEffort('gpt-6-luna', 'none')).toBe('none');
  });

  it('Luna 및 Sol 모델 토큰 단가(캐시 할인 포함)를 정확히 산출한다', () => {
    const luna = estimateUsageCost('gpt-6-luna', {
      inputTokens: 1_000_000,
      cachedInputTokens: 500_000,
      outputTokens: 100_000,
    });
    // uncached 0.5M * 0.1 + cached 0.5M * 0.01 + output 0.1M * 0.5 = 0.05 + 0.005 + 0.05 = 0.105 USD
    expect(luna.costUsd).toBeCloseTo(0.105, 5);

    const sol = estimateUsageCost('gpt-6.2-sol', {
      inputTokens: 100_000,
      cachedInputTokens: 0,
      outputTokens: 10_000,
    });
    // 0.1M * 2.0 + 0.01M * 10.0 = 0.30 USD = 420 KRW
    expect(sol.costUsd).toBeCloseTo(0.3, 5);
    expect(sol.costKrw).toBe(420);
  });
});

describe('이재명GPT 3.2 편집 검증 · 인용 복원 · 청크 분할 · 증분 재분석 · 예산 가드', () => {
  it('AI OFF에서도 원본이 사라진 캐시를 거부하고 갱신 통계와 분석 시각을 구분한다', () => {
    const report: TopicAnalysisReport = JSON.parse(fs.readFileSync(path.join(PUB, 'topic_analyses.json'), 'utf-8')).topics['real-estate'];
    const valid = new Set<string>(JSON.parse(fs.readFileSync(path.join(PUB, 'search_corpus.json'), 'utf-8')).paragraphs.map((p: SearchParagraph) => p.doc_id));
    expect(canReuseTopicAnalyses(report, valid)).toBe(true);
    const stale = structuredClone(report);
    stale.analyses.policyShift.earlyQuotes[0].docId = 'DOC-REMOVED';
    expect(canReuseTopicAnalyses(stale, valid)).toBe(false);
    const staleTimeline = structuredClone(report);
    staleTimeline.timeline[0].docId = 'DOC-REMOVED';
    expect(canReuseTopicAnalyses(staleTimeline, valid)).toBe(false);
    const fresh = { ...report, generatedAt: '2026-12-07T00:00:00Z', timeline: [...report.timeline, { ...report.timeline[0], id: 'NEW' }] };
    const archived: TopicAnalysisReport = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/experiments/model_comparison_v32.json'), 'utf-8')).topics['real-estate'].reports.luna_sol_pipeline;
    const merged = preserveAnalysesWithFreshStats(archived, fresh);
    expect(merged.analyses.fadeOut).toEqual(fresh.analyses.fadeOut);
    expect(merged.analyses.wordsAndActions).toEqual(fresh.analyses.wordsAndActions);
    expect(merged.analysisMeta!.analyzedRemarkCount).toBe(fresh.timeline.length);
    expect(merged.analysisMeta!.generatedAt).toBe(archived.analysisMeta!.generatedAt);
    expect(merged.analysisMeta!.refreshedAt).toBe(fresh.generatedAt);
  });
  it('날짜·수량 문두 숫자를 훼손하지 않고 [01] 태그와 금지 상투어만 제거한다', () => {
    expect(stripBannedCliches('11월 25일 공적주택 24만 호 목표를 제시했다.')).toBe('11월 25일 공적주택 24만 호 목표를 제시했다.');
    expect(stripBannedCliches('35개 군 확대 계획이 예산안에 반영됐다.')).toBe('35개 군 확대 계획이 예산안에 반영됐다.');
    expect(stripBannedCliches('[01] 10월 말~11월 초 농어촌 기본소득 확대')).toBe('10월 말~11월 초 농어촌 기본소득 확대');
    expect(stripBannedCliches('제공된 자료에 따르면 8월 30일 첫 지시가 확인된다.')).toBe('8월 30일 첫 지시가 확인된다.');

    expect(cleanJournalisticHeadline('[01] “8월 30일 급락 시 공공매입 지시”').length).toBeLessThanOrEqual(35);
    expect(cleanJournalisticSummary('가 '.repeat(90), 100, 150).length).toBeLessThanOrEqual(150);
  });

  it('원본 대조 복원 시 비정책/타인 주장/존재하지 않는 ID를 배제한다', () => {
    const topic = CORE_TOPICS.find((t) => t.slug === 'real-estate')!;
    const mk = (overrides: Partial<FullTopicRemarkRecord>): FullTopicRemarkRecord => ({
      rid: 'R001',
      id: 'S-DOC-1',
      docId: 'DOC-1',
      date: '2026-08-30',
      displayText: '집값 급락에 대비해 공공주택 매입 체계를 준비해야 합니다.',
      fullText: '집값 급락에 대비해 공공주택 매입 체계를 준비해야 합니다.',
      quotable: true,
      attributionLabel: '대통령 직접 발언',
      venue: '국무회의',
      contextCategory: '국무회의',
      sourceOrg: '대통령실',
      title: '제39회 국무회의',
      url: 'https://www.president.go.kr/1',
      subtopics: ['집값 하락·급락 대응'],
      primarySubtopic: '집값 하락·급락 대응',
      isDirective: true,
      policySubstantive: true,
      isThirdPartyOnly: false,
      ...overrides,
    });
    const map = new Map<string, FullTopicRemarkRecord>([
      ['R001', mk({})],
      ['R002', mk({ rid: 'R002', id: 'S-DOC-2', docId: 'DOC-2', policySubstantive: false, displayText: '신발(밑창)이 떨어졌네' })],
      ['R003', mk({ rid: 'R003', id: 'S-DOC-3', docId: 'DOC-3', isThirdPartyOnly: true, displayText: '일각에서 ~라고 주장합니다.' })],
    ]);
    const res = rehydrateVerifiedQuotes(['R001', 'R002', 'R003', 'R999'], map, topic);
    expect(res.length).toBe(1);
    expect(res[0].id).toBe('S-DOC-1');
    expect(res[0].text).toBe('집값 급락에 대비해 공공주택 매입 체계를 준비해야 합니다.');
  });

  it('대규모 주제를 시간순 청크로 손실 없이 분할하고 증분 변경 중요도와 예산을 통제한다', () => {
    const sampleRemarks: FullTopicRemarkRecord[] = Array.from({ length: 12 }, (_, idx) => ({
      rid: `R${String(idx + 1).padStart(3, '0')}`,
      id: `S-${idx + 1}`,
      docId: `DOC-${idx + 1}`,
      date: `2026-${String((idx % 12) + 1).padStart(2, '0')}-10`,
      displayText: '부동산 시장 안정을 위해 공적주택 공급을 지속 확대해야 합니다. '.repeat(3),
      fullText: '부동산 시장 안정을 위해 공적주택 공급을 지속 확대해야 합니다. '.repeat(3),
      quotable: true,
      attributionLabel: '대통령 직접 발언',
      venue: '국무회의',
      contextCategory: '국무회의',
      sourceOrg: '대통령실',
      title: '회의 발언',
      url: 'https://www.president.go.kr/x',
      subtopics: ['주택 공급·공적주택'],
      primarySubtopic: '주택 공급·공적주택',
      isDirective: false,
      policySubstantive: true,
      isThirdPartyOnly: false,
    }));

    const chunks = chunkDossierIfNeeded(sampleRemarks, 1800);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat().map((r) => r.rid)).toEqual(sampleRemarks.map((r) => r.rid));

    const prebuilt: TopicReportIndex = JSON.parse(fs.readFileSync(path.join(PUB, 'topic_analyses.json'), 'utf-8'));
    const base = prebuilt.topics['basic-income'];
    const minorFresh: TopicAnalysisReport = {
      ...base,
      timeline: [
        ...base.timeline,
        { ...base.timeline[0], id: 'S-MINOR-NEW', text: '기본소득 관련 행사에 참석했다.', isDirective: false },
      ],
    };
    expect(assessDeltaSignificance(base, minorFresh).significant).toBe(false);

    const majorFresh: TopicAnalysisReport = {
      ...base,
      timeline: [
        ...base.timeline,
        { ...base.timeline[0], id: 'S-MAJOR-NEW', text: '기본소득 지급 대상을 전면 전환해 확대 지시했다.', isDirective: true },
      ],
    };
    expect(assessDeltaSignificance(base, majorFresh).significant).toBe(true);

    const tmpLedger = path.join(os.tmpdir(), `lee-gpt-ledger-${Date.now()}.json`);
    const ledger = new CostLedgerManager(tmpLedger, 100, 1400);
    ledger.recordCall({
      slug: 'test',
      mode: 'luna_sol_pipeline',
      model: 'gpt-6.2-sol',
      stage: 'stage2',
      usage: { inputTokens: 30000, outputTokens: 2000 },
      latencyMs: 1000,
    });
    expect(ledger.getBudgetStatus().exceeded).toBe(true);
    try { fs.unlinkSync(tmpLedger); } catch {}
  });
});

describe('이재명GPT 3.2 생산 데이터(12대 주제) 및 비교 실험 무결성 검증', () => {
  const corpus: { paragraphs: SearchParagraph[] } = JSON.parse(fs.readFileSync(path.join(PUB, 'search_corpus.json'), 'utf-8'));
  const validDocIds = new Set(corpus.paragraphs.map((p) => p.doc_id));
  const prebuilt: TopicReportIndex = JSON.parse(fs.readFileSync(path.join(PUB, 'topic_analyses.json'), 'utf-8'));

  it('12대 주제의 근거·발언 수·월별 합계와 생성 방식별 편집 규격을 검증한다', () => {
    for (const def of CORE_TOPICS) {
      const rep = prebuilt.topics[def.slug];
      expect(rep, `${def.slug} missing`).toBeTruthy();
      expect(rep.stats.remarkCount).toBe(rep.timeline.length);
      expect(new Set(rep.timeline.map(t => t.id)).size).toBe(rep.timeline.length);
      expect(rep.monthly.reduce((n, m) => n + m.count, 0)).toBe(rep.timeline.length);
      expect(rep.timeline.every(t => validDocIds.has(t.docId))).toBe(true);
      if (rep.aiEnriched) {
        expect(rep.pipelineVersion).toBe('3.2');
        expect(rep.analysisMeta?.analyzedRemarkCount).toBe(rep.timeline.length);
      } else {
        expect(rep.analysisMeta).toBeUndefined();
        expect(rep.analyses.fadeOut.periodNote).toContain('최근');
      }
      const audit = auditTopicReport32(rep, validDocIds, { requireStrictLengths: rep.aiEnriched });
      expect(audit.errors, `${def.slug}: ${audit.errors.join(' | ')}`).toEqual([]);
    }

    const joke = prebuilt.topics['real-estate'].timeline.find((t) => t.id === 'S-DOC-20261129-0004-P06');
    if (joke) {
      expect(joke.subtopic).not.toBe('집값 하락·급락 대응');
      expect(joke.isFeatured).toBe(false);
    }
  });

  it('3대 핵심 주제 × 4종 모델 비교 실험 결과 및 토큰·비용 지표가 저장되어 있다', () => {
    const expPath = path.join(ROOT, 'data', 'experiments', 'model_comparison_v32.json');
    expect(fs.existsSync(expPath)).toBe(true);
    const exp = JSON.parse(fs.readFileSync(expPath, 'utf-8'));
    for (const slug of ['real-estate', 'basic-income', 'nuclear-power']) {
      expect(exp.topics[slug]).toBeTruthy();
      const ai = exp.topics[slug].reports.luna_sol_pipeline;
      expect(ai.aiEnriched).toBe(true);
      expect(ai.pipelineVersion).toBe('3.2');
      expect(ai.analysisMeta.analyzedRemarkCount).toBe(ai.timeline.length);
      expect(auditTopicReport32(ai, undefined, { requireStrictLengths: true }).errors).toEqual([]);
      for (const mode of ['legacy', 'luna_high_single', 'sol_high_single', 'luna_sol_pipeline']) {
        expect(exp.topics[slug].modes[mode]).toBeTruthy();
        expect(exp.topics[slug].modes[mode].costKrw).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
