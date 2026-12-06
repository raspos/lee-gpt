/**
 * 이재명GPT 3.2 주제별 5대 심층 분석 정적 JSON 사전 생성기
 *
 * - contentHash + pipelineVersion === '3.2' 일치 시 API 비용 0으로 재사용
 * - data/experiments/model_comparison_v32.json의 검증 완료 3대 주제 결과 자동 재사용
 * - 신규 발언 추가 시 assessDeltaSignificance()로 중요도·상충 여부를 판별해
 *   경미한 변경은 기존 3.2 분석 본문을 보존하고 통계/타임라인만 갱신,
 *   중요·상충 변경 시 채택된 3단계 파이프라인(Luna High -> Sol High -> 검증)으로 심층 재분석
 * - 비용 원장(data/ai_cost_ledger.json) 및 월간 예산(기본 50,000원) 관리
 */
import fs from 'node:fs';
import path from 'node:path';
import { resolveAiModelConfig } from '../src/engine/aiModelConfig';
import { auditTopicReport32 } from '../src/engine/analysisValidator';
import { buildSegments } from '../src/engine/eventBuilder';
import { buildIndex } from '../src/engine/resultReranker';
import { validateCorpus } from '../src/engine/speakerValidator';
import {
  buildTopicAnalysisReport,
  type TopicAnalysisReport,
  type TopicReportIndex,
} from '../src/engine/topicAnalysis';
import { CORE_TOPICS, type TopicDefinition } from '../src/engine/topicCatalog';
import type { SearchParagraph, TrackedPolicy } from '../src/types';
import { CostLedgerManager } from './lib/costLedger';
import {
  buildFullTopicDossier,
  runTopicAnalysisMode,
  type AnalysisMode,
} from './lib/deepPolicyAnalyzer';
import { loadOpenAiApiKey } from './lib/loadApiKey';

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public', 'data');
const OUT = path.join(PUB, 'topic_analyses.json');
const EXP_PATH = path.join(ROOT, 'data', 'experiments', 'model_comparison_v32.json');
const LEDGER_PATH = path.join(ROOT, 'data', 'ai_cost_ledger.json');

const ENRICH_AI = process.argv.includes('--enrich-ai') || process.env.ENRICH_TOPIC_AI === '1';
const FORCE_REFRESH = process.argv.includes('--force');
const ALLOW_OVER_BUDGET = process.argv.includes('--allow-over-budget');
const ONLY_ARG = process.argv.find((a) => a.startsWith('--only='));
const ONLY_SLUGS = ONLY_ARG ? new Set(ONLY_ARG.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean)) : null;

const CONFLICT_CUE_RE =
  /반면|다만|유보|전환|변경|폐지|수정|공론화|재검토|긴장|우려|한시|유예|완화|강화|지시|대책|매입|원스트라이크|폭락/;

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
}

export function assessDeltaSignificance(
  prev: TopicAnalysisReport,
  fresh: TopicAnalysisReport
): { significant: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const prevIds = new Set(prev.timeline.map((t) => t.id));
  const freshIds = new Set(fresh.timeline.map((t) => t.id));
  const added = fresh.timeline.filter((t) => !prevIds.has(t.id));
  const removedIds = new Set(prev.timeline.filter((t) => !freshIds.has(t.id)).map((t) => t.id));

  // 기존 5대 분석이 직접 인용하던 발언이 제거되었으면 재분석 필요
  const citedIds = [
    ...prev.analyses.policyShift.earlyQuotes.map((q) => q.id),
    ...prev.analyses.policyShift.recentQuotes.map((q) => q.id),
    ...(prev.analyses.policyShift.counterQuotes || []).map((q) => q.id),
    ...prev.analyses.consistency.principles.flatMap((p) => p.quotes.map((q) => q.id)),
    ...(prev.analyses.consistency.counterQuotes || []).map((q) => q.id),
    ...prev.analyses.messageContext.contexts.map((c) => c.quote.id),
    ...prev.analyses.fadeOut.items.flatMap((f) => (f.sampleQuote ? [f.sampleQuote.id] : [])),
    ...prev.analyses.wordsAndActions.items.flatMap((w) => (w.sourceQuote ? [w.sourceQuote.id] : [])),
  ];
  if (citedIds.some((id) => removedIds.has(id))) {
    reasons.push('기존 핵심 인용 발언 변경');
  }

  const prevSubtopics = new Set(prev.timeline.map((t) => t.subtopic));
  const newDirectiveCount = added.filter((t) => t.isDirective).length;
  const newSubtopics = [...new Set(added.map((t) => t.subtopic).filter((s) => !prevSubtopics.has(s)))];
  const conflictSignals = added.filter((t) => CONFLICT_CUE_RE.test(t.text)).length;

  if (newDirectiveCount > 0) reasons.push(`신규 지시 발언 ${newDirectiveCount}건`);
  if (newSubtopics.length > 0) reasons.push(`새 세부 의제(${newSubtopics.join(',')})`);
  if (conflictSignals >= 2 || (added.length >= 10 && conflictSignals >= 1)) {
    reasons.push(`정책 방향·수단 신호 ${conflictSignals}건`);
  }
  if (prev.analyses.wordsAndActions.items.length !== fresh.analyses.wordsAndActions.items.length) {
    reasons.push('정책 이행 추적 항목 변동');
  }

  return {
    significant: reasons.length > 0,
    reasons,
  };
}

export function canReuseTopicAnalyses(report: TopicAnalysisReport, validDocIds: Set<string>): boolean {
  return report.timeline.every((item) => validDocIds.has(item.docId)) &&
    auditTopicReport32(report, validDocIds, { requireStrictLengths: report.pipelineVersion === '3.2' }).ok;
}

export function preserveAnalysesWithFreshStats(prev: TopicAnalysisReport, fresh: TopicAnalysisReport): TopicAnalysisReport {
  return {
    ...fresh,
    aiEnriched: prev.aiEnriched,
    pipelineVersion: prev.pipelineVersion,
    analysisMeta: prev.analysisMeta ? {
      ...prev.analysisMeta,
      // The deterministic delta assessment scans the complete refreshed timeline.
      // Keep generatedAt as the date of the AI prose, and record this scan separately.
      analyzedRemarkCount: fresh.timeline.length,
      refreshedAt: fresh.generatedAt,
    } : undefined,
    cardHeadline: prev.cardHeadline,
    analyses: {
      ...prev.analyses,
      // 수치/단계가 프로그램 계산에 종속된 부분은 최신화 유지
      fadeOut: {
        ...prev.analyses.fadeOut,
        items: fresh.analyses.fadeOut.items.length ? fresh.analyses.fadeOut.items : prev.analyses.fadeOut.items,
      },
      wordsAndActions: {
        ...prev.analyses.wordsAndActions,
        items: fresh.analyses.wordsAndActions.items,
      },
    },
  };
}

function writeAnalysesFile(topics: Record<string, TopicAnalysisReport>, updatedAt: string) {
  const ordered: Record<string, TopicAnalysisReport> = {};
  for (const def of CORE_TOPICS) {
    if (topics[def.slug]) ordered[def.slug] = topics[def.slug];
  }
  const output: TopicReportIndex = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    updatedAt,
    topics: ordered,
  };
  const tmp = `${OUT}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(output));
  fs.renameSync(tmp, OUT);
}

async function main() {
  const corpus = readJson<{ updated_at: string; paragraphs: SearchParagraph[] }>(path.join(PUB, 'search_corpus.json'));
  const tracker = readJson<{ policies: TrackedPolicy[] }>(path.join(PUB, 'tracker.json'));
  const previous: TopicReportIndex | null = fs.existsSync(OUT) ? readJson<TopicReportIndex>(OUT) : null;
  const experiment: {
    recommendedMode?: AnalysisMode;
    topics?: Record<string, { reports?: Record<string, TopicAnalysisReport> }>;
  } | null = fs.existsSync(EXP_PATH) ? readJson(EXP_PATH) : null;

  const validDocIds = new Set(corpus.paragraphs.map((p) => p.doc_id));
  const { evidence } = validateCorpus(corpus.paragraphs || []);
  const index = buildIndex(evidence);
  const segmentsData = buildSegments(evidence);
  const updatedAt = corpus.updated_at || index.maxDate;

  const config = resolveAiModelConfig();
  const chosenMode: AnalysisMode =
    (process.env.AI_TOPIC_MODE as AnalysisMode | undefined) || experiment?.recommendedMode || 'luna_sol_pipeline';
  const apiKey = ENRICH_AI ? loadOpenAiApiKey(ROOT) : '';
  const ledger = new CostLedgerManager(LEDGER_PATH, config.monthlyBudgetKrw, config.usdKrwRate);

  const topics: Record<string, TopicAnalysisReport> = {};
  const freshBySlug = new Map<string, TopicAnalysisReport>();
  const defBySlug = new Map<string, TopicDefinition>(CORE_TOPICS.map((d) => [d.slug, d]));

  let reusedCount = 0;
  let reusedExpCount = 0;
  let preservedCount = 0;
  let aiEnrichedCount = 0;
  const pendingAiSlugs: string[] = [];

  for (const def of CORE_TOPICS) {
    const fresh = buildTopicAnalysisReport(def, index, segmentsData, tracker.policies || [], updatedAt);
    freshBySlug.set(def.slug, fresh);
    const prev = previous?.topics?.[def.slug];
    const expReport = experiment?.topics?.[def.slug]?.reports?.[chosenMode];
    const prevOk = !!prev && canReuseTopicAnalyses(prev, validDocIds);

    // 1. 기존 3.2 캐시 적중 확인 (강제 새로고침 아닐 때)
    if (!FORCE_REFRESH && (!ONLY_SLUGS || !ONLY_SLUGS.has(def.slug)) && prev && prev.contentHash === fresh.contentHash) {
      if (prevOk) {
        topics[def.slug] = prev;
        reusedCount++;
        console.log(`[topic-cache] reused ${def.slug} (${fresh.stats.remarkCount}건, hash=${fresh.contentHash}, ai=${prev.aiEnriched}, v=${prev.pipelineVersion || '3.0'})`);
        continue;
      }
    }

    // 2. 비교 실험에서 이미 생성·검증된 동일 해시 3.2 리포트 재사용
    if (
      !FORCE_REFRESH &&
      (!ONLY_SLUGS || !ONLY_SLUGS.has(def.slug)) &&
      expReport &&
      expReport.contentHash === fresh.contentHash &&
      expReport.pipelineVersion === '3.2' &&
      auditTopicReport32(expReport, validDocIds, { requireStrictLengths: true }).ok
    ) {
      topics[def.slug] = expReport;
      reusedExpCount++;
      console.log(`[topic-exp] reused ${def.slug} (${chosenMode}, hash=${fresh.contentHash})`);
      continue;
    }

    // 3. 증분 변경 시 경미한 변동인지 판별
    if (prev && prev.pipelineVersion === '3.2' && prev.aiEnriched && !FORCE_REFRESH) {
      const delta = assessDeltaSignificance(prev, fresh);
      if (prevOk && (!delta.significant || !ENRICH_AI || !apiKey)) {
        topics[def.slug] = preserveAnalysesWithFreshStats(prev, fresh);
        preservedCount++;
        console.log(
          `[topic-delta] kept 3.2 analyses for ${def.slug} (significant=${delta.significant}, reasons=${delta.reasons.join(';') || 'none'})`
        );
        continue;
      }
    }

    // 4. CI 등 AI 미활성화 상태에서는 기존 호환 처리 또는 심층 분석 큐 등록
    if (!ENRICH_AI || !apiKey) {
      if (prev && prevOk && prev.contentHash === fresh.contentHash && prev.aiEnriched) {
        topics[def.slug] = prev;
        reusedCount++;
      } else {
        topics[def.slug] = prev?.aiEnriched && prevOk ? preserveAnalysesWithFreshStats(prev, fresh) : fresh;
      }
      console.log(`[topic-build] ${def.slug}: remarks=${fresh.stats.remarkCount}, docs=${fresh.stats.documentCount}, directives=${fresh.stats.directiveCount}`);
      continue;
    }

    if (ONLY_SLUGS && !ONLY_SLUGS.has(def.slug)) {
      topics[def.slug] = prev && prevOk ? prev : fresh;
      continue;
    }

    topics[def.slug] = prev && prevOk ? prev : fresh;
    pendingAiSlugs.push(def.slug);
  }

  // 배치 3개씩 병렬 3.2 심층 분석 실행 + 즉시 중간 저장
  const BATCH = 3;
  for (let i = 0; i < pendingAiSlugs.length; i += BATCH) {
    const budget = ledger.getBudgetStatus();
    if (budget.exceeded && !ALLOW_OVER_BUDGET) {
      console.warn(`[budget-guard] 월 예산(${budget.budgetKrw}원) 초과로 나머지 심층 분석을 건너뜁니다. (누적 ${budget.spentKrw}원)`);
      break;
    }
    const batch = pendingAiSlugs.slice(i, i + BATCH);
    console.log(`\n[topic-3.2] Running batch [${batch.join(', ')}] (mode=${chosenMode}, monthSpent=${budget.spentKrw}원/${budget.budgetKrw}원)`);
    await Promise.all(
      batch.map(async (slug) => {
        const def = defBySlug.get(slug)!;
        const fresh = freshBySlug.get(slug)!;
        const dossier = buildFullTopicDossier(def, fresh, index, segmentsData, tracker.policies || []);
        const result = await runTopicAnalysisMode({
          mode: chosenMode,
          dossier,
          apiKey,
          config,
          ledger,
          validDocIds,
        });
        ledger.recordTopicTotal(slug, chosenMode, result.totalUsage.costUsd, result.totalUsage.costKrw);
        topics[slug] = result.report;
        aiEnrichedCount++;
        console.log(
          `  -> ${slug}: remarks=${fresh.stats.remarkCount}, calls=${result.totalUsage.calls}, in=${result.totalUsage.inputTokens}, out=${result.totalUsage.outputTokens}, cost=${result.totalUsage.costKrw}원, auditOk=${result.audit.ok}${result.audit.errors.length ? ' [' + result.audit.errors.join(' | ') + ']' : ''}, headline="${result.report.analyses.policyShift.headline}"`
        );
      })
    );
    writeAnalysesFile(topics, updatedAt);
    ledger.save();
  }

  writeAnalysesFile(topics, updatedAt);
  if (ENRICH_AI && apiKey) ledger.save();
  console.log(
    `[topic-analyses] wrote ${Object.keys(topics).length} core topics (${fs.statSync(OUT).size} bytes, reused=${reusedCount}, expReused=${reusedExpCount}, deltaPreserved=${preservedCount}, aiEnriched=${aiEnrichedCount})`
  );
}

if (!process.env.VITEST) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
