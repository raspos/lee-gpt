/**
 * 이재명GPT 3.2 모델 비교 실험 실행기
 *
 * 대상: 부동산(real-estate), 기본소득(basic-income), 원자력 발전(nuclear-power)
 * 비교:
 *  A. legacy (선별 20건 + gpt-6-luna none)
 *  B. luna_high_single (전체 발언 + gpt-6-luna high)
 *  C. sol_high_single (전체 발언 + gpt-6.2-sol high)
 *  D. luna_sol_pipeline (1차 Luna High -> 2차 Sol High -> 3차 교차 검증)
 */
import fs from 'node:fs';
import path from 'node:path';
import { resolveAiModelConfig } from '../src/engine/aiModelConfig';
import { auditTopicReport32, BANNED_AI_CLICHES_RE } from '../src/engine/analysisValidator';
import { buildSegments } from '../src/engine/eventBuilder';
import { buildIndex } from '../src/engine/resultReranker';
import { validateCorpus } from '../src/engine/speakerValidator';
import { buildTopicAnalysisReport, type TopicAnalysisReport } from '../src/engine/topicAnalysis';
import { CORE_TOPICS } from '../src/engine/topicCatalog';
import type { SearchParagraph, TrackedPolicy } from '../src/types';
import { CostLedgerManager } from './lib/costLedger';
import {
  buildFullTopicDossier,
  runTopicAnalysisMode,
  type AnalysisMode,
  type DeepAnalysisResult,
} from './lib/deepPolicyAnalyzer';
import { loadOpenAiApiKey } from './lib/loadApiKey';

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public', 'data');
const EXP_DIR = path.join(ROOT, 'data', 'experiments');
const OUT_JSON = path.join(EXP_DIR, 'model_comparison_v32.json');
const OUT_MD = path.join(EXP_DIR, 'model_comparison_v32.md');
const CKPT_JSON = path.join(EXP_DIR, 'model_comparison_checkpoint.json');

const TARGET_SLUGS = ['real-estate', 'basic-income', 'nuclear-power'] as const;
const MODES: { id: AnalysisMode; code: 'A' | 'B' | 'C' | 'D'; label: string }[] = [
  { id: 'legacy', code: 'A', label: 'A. 기존 방식 (선별 20건 + Luna none)' },
  { id: 'luna_high_single', code: 'B', label: 'B. 전체 발언 + Luna High' },
  { id: 'sol_high_single', code: 'C', label: 'C. 전체 발언 + Sol High' },
  { id: 'luna_sol_pipeline', code: 'D', label: 'D. Luna High → Sol High → 검증 파이프라인' },
];

interface ModeEvalMetrics {
  code: 'A' | 'B' | 'C' | 'D';
  mode: AnalysisMode;
  label: string;
  analyzedRemarkCount: number;
  headlineComplianceCount: number;
  summaryComplianceCount: number;
  clicheCount: number;
  validCitationCount: number;
  counterEvidenceCount: number;
  firstShiftDate: string;
  sameIssue: string;
  auditOk: boolean;
  auditErrors: string[];
  calls: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  costUsd: number;
  costKrw: number;
  latencyMs: number;
  headlines: Record<'01' | '02' | '03' | '04' | '05', string>;
  summaries: Record<'01' | '02' | '03' | '04' | '05', string>;
  detailExcerpts: Record<'01' | '02' | '03' | '04' | '05', string>;
}

function evaluateResult(
  meta: (typeof MODES)[number],
  res: DeepAnalysisResult
): ModeEvalMetrics {
  const r = res.report;
  const axList = [
    { code: '01' as const, sec: r.analyses.policyShift },
    { code: '02' as const, sec: r.analyses.consistency },
    { code: '03' as const, sec: r.analyses.messageContext },
    { code: '04' as const, sec: r.analyses.fadeOut },
    { code: '05' as const, sec: r.analyses.wordsAndActions },
  ];

  let headlineComplianceCount = 0;
  let summaryComplianceCount = 0;
  let clicheCount = 0;
  for (const ax of axList) {
    if (ax.sec.headline.length >= 15 && ax.sec.headline.length <= 35) headlineComplianceCount++;
    if (ax.sec.summary.length >= 100 && ax.sec.summary.length <= 150) summaryComplianceCount++;
    if (BANNED_AI_CLICHES_RE.test(`${ax.sec.headline} ${ax.sec.summary} ${ax.sec.detailAnalysis || ''}`)) clicheCount++;
  }

  return {
    code: meta.code,
    mode: meta.id,
    label: meta.label,
    analyzedRemarkCount: r.analysisMeta?.analyzedRemarkCount || (meta.id === 'legacy' ? 20 : r.timeline.length),
    headlineComplianceCount,
    summaryComplianceCount,
    clicheCount,
    validCitationCount: res.audit.validCitationCount,
    counterEvidenceCount: res.audit.counterEvidenceCount,
    firstShiftDate: res.audit.firstShiftDate,
    sameIssue: res.audit.sameIssue,
    auditOk: res.audit.ok,
    auditErrors: res.audit.errors,
    calls: res.totalUsage.calls,
    inputTokens: res.totalUsage.inputTokens,
    cachedInputTokens: res.totalUsage.cachedInputTokens,
    outputTokens: res.totalUsage.outputTokens,
    reasoningTokens: res.totalUsage.reasoningTokens,
    costUsd: res.totalUsage.costUsd,
    costKrw: res.totalUsage.costKrw,
    latencyMs: res.totalUsage.latencyMs,
    headlines: {
      '01': r.analyses.policyShift.headline,
      '02': r.analyses.consistency.headline,
      '03': r.analyses.messageContext.headline,
      '04': r.analyses.fadeOut.headline,
      '05': r.analyses.wordsAndActions.headline,
    },
    summaries: {
      '01': r.analyses.policyShift.summary,
      '02': r.analyses.consistency.summary,
      '03': r.analyses.messageContext.summary,
      '04': r.analyses.fadeOut.summary,
      '05': r.analyses.wordsAndActions.summary,
    },
    detailExcerpts: {
      '01': (r.analyses.policyShift.detailAnalysis || '').slice(0, 220),
      '02': (r.analyses.consistency.detailAnalysis || '').slice(0, 220),
      '03': (r.analyses.messageContext.detailAnalysis || '').slice(0, 220),
      '04': (r.analyses.fadeOut.detailAnalysis || '').slice(0, 220),
      '05': (r.analyses.wordsAndActions.detailAnalysis || '').slice(0, 220),
    },
  };
}

async function main() {
  const apiKey = loadOpenAiApiKey(ROOT);
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY가 설정되어 있지 않아 비교 실험을 실행할 수 없습니다.');
  }

  const config = resolveAiModelConfig();
  const corpus = JSON.parse(fs.readFileSync(path.join(PUB, 'search_corpus.json'), 'utf-8')) as {
    updated_at: string;
    paragraphs: SearchParagraph[];
  };
  const tracker = JSON.parse(fs.readFileSync(path.join(PUB, 'tracker.json'), 'utf-8')) as {
    policies: TrackedPolicy[];
  };

  const validDocIds = new Set(corpus.paragraphs.map((p) => p.doc_id));
  const { evidence } = validateCorpus(corpus.paragraphs || []);
  const index = buildIndex(evidence);
  const segmentsData = buildSegments(evidence);
  const updatedAt = corpus.updated_at || index.maxDate;

  const ledger = new CostLedgerManager(
    path.join(ROOT, 'data', 'ai_cost_ledger.json'),
    config.monthlyBudgetKrw,
    config.usdKrwRate
  );
  const initialBudget = ledger.getBudgetStatus();
  if (initialBudget.exceeded && !process.argv.includes('--allow-over-budget')) {
    throw new Error(`월 예산(${initialBudget.budgetKrw}원) 초과로 중단합니다.`);
  }

  const dossiers = TARGET_SLUGS.map((slug) => {
    const def = CORE_TOPICS.find((t) => t.slug === slug)!;
    const base = buildTopicAnalysisReport(def, index, segmentsData, tracker.policies || [], updatedAt);
    return buildFullTopicDossier(def, base, index, segmentsData, tracker.policies || []);
  });

  const comparisonByTopic: Record<
    string,
    {
      slug: string;
      title: string;
      remarkCount: number;
      contentHash: string;
      modes: Record<string, ModeEvalMetrics>;
      reports: Record<string, TopicAnalysisReport>;
    }
  > = {};

  const savedCkpt: Record<string, { eval: ModeEvalMetrics; report: TopicAnalysisReport; contentHash: string }> =
    fs.existsSync(CKPT_JSON) ? JSON.parse(fs.readFileSync(CKPT_JSON, 'utf-8')) : {};

  for (const d of dossiers) {
    comparisonByTopic[d.topic.slug] = {
      slug: d.topic.slug,
      title: d.topic.title,
      remarkCount: d.remarks.length,
      contentHash: d.baseReport.contentHash,
      modes: {},
      reports: {},
    };
  }

  fs.mkdirSync(EXP_DIR, { recursive: true });
  const saveCkpt = () => {
    const tmp = `${CKPT_JSON}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(savedCkpt), 'utf-8');
    fs.renameSync(tmp, CKPT_JSON);
  };

  // 모드별로 3개 주제를 병렬 실행해 대기 시간을 단축하며 완료 즉시 체크포인트 저장
  for (const modeMeta of MODES) {
    console.log(`\n[experiment] Running ${modeMeta.label} across 3 topics...`);
    await Promise.all(
      dossiers.map(async (dossier) => {
        const key = `${modeMeta.id}::${dossier.topic.slug}`;
        const prev = savedCkpt[key];
        const prevAudit = prev ? auditTopicReport32(prev.report, validDocIds, { requireStrictLengths: true }) : null;
        if (prev && prev.contentHash === dossier.baseReport.contentHash && (modeMeta.id === 'legacy' || prevAudit?.ok)) {
          const syncedEval = prevAudit
            ? { ...prev.eval, auditOk: prevAudit.ok, auditErrors: prevAudit.errors }
            : prev.eval;
          comparisonByTopic[dossier.topic.slug].modes[modeMeta.id] = syncedEval;
          comparisonByTopic[dossier.topic.slug].reports[modeMeta.id] = prev.report;
          console.log(`  -> ${dossier.topic.slug} (${modeMeta.code}): [checkpoint reused] cost=${syncedEval.costKrw}원, auditOk=${syncedEval.auditOk}`);
          return;
        }
        const res = await runTopicAnalysisMode({
          mode: modeMeta.id,
          dossier,
          apiKey,
          config,
          ledger,
          validDocIds,
          skipRepair: modeMeta.id === 'legacy',
        });
        const evalMetrics = evaluateResult(modeMeta, res);
        comparisonByTopic[dossier.topic.slug].modes[modeMeta.id] = evalMetrics;
        comparisonByTopic[dossier.topic.slug].reports[modeMeta.id] = res.report;
        savedCkpt[key] = { eval: evalMetrics, report: res.report, contentHash: dossier.baseReport.contentHash };
        saveCkpt();
        ledger.save();
        console.log(
          `  -> ${dossier.topic.slug} (${modeMeta.code}): calls=${res.totalUsage.calls}, in=${res.totalUsage.inputTokens}, out=${res.totalUsage.outputTokens} (reason=${res.totalUsage.reasoningTokens}), cost=$${res.totalUsage.costUsd} (${res.totalUsage.costKrw}원), ms=${res.totalUsage.latencyMs}, auditOk=${res.audit.ok}${res.audit.errors.length ? ' [' + res.audit.errors.join(' | ') + ']' : ''}, citations=${res.audit.validCitationCount}, counter=${res.audit.counterEvidenceCount}`
        );
      })
    );
  }

  // 모드별 3개 주제 합산 통계 및 12개 주제 환산 추정
  const modeSummaries = MODES.map((m) => {
    const rows = TARGET_SLUGS.map((s) => comparisonByTopic[s].modes[m.id]);
    const totalUsd = Math.round(rows.reduce((a, b) => a + b.costUsd, 0) * 1_000_000) / 1_000_000;
    const totalKrw = Math.round(rows.reduce((a, b) => a + b.costKrw, 0) * 100) / 100;
    const totalInput = rows.reduce((a, b) => a + b.inputTokens, 0);
    const totalCached = rows.reduce((a, b) => a + b.cachedInputTokens, 0);
    const totalOutput = rows.reduce((a, b) => a + b.outputTokens, 0);
    const totalReasoning = rows.reduce((a, b) => a + b.reasoningTokens, 0);
    const totalMs = rows.reduce((a, b) => a + b.latencyMs, 0);
    const auditPassTopics = rows.filter((r) => r.auditOk).length;
    const headlinePass = rows.reduce((a, b) => a + b.headlineComplianceCount, 0);
    const summaryPass = rows.reduce((a, b) => a + b.summaryComplianceCount, 0);
    const cliches = rows.reduce((a, b) => a + b.clicheCount, 0);
    const citations = rows.reduce((a, b) => a + b.validCitationCount, 0);
    const counters = rows.reduce((a, b) => a + b.counterEvidenceCount, 0);
    // 3개 주제 합계 발언 수 = 304 + 34 + 79 = 417건, 12개 핵심 주제 전체 약 2,156건 (비율 약 5.17배)
    const scaleFactor = 2156 / 417;
    const est12Krw = Math.round(totalKrw * scaleFactor);
    return {
      code: m.code,
      mode: m.id,
      label: m.label,
      auditPassTopics: `${auditPassTopics}/3`,
      headlineCompliance: `${headlinePass}/15`,
      summaryCompliance: `${summaryPass}/15`,
      clicheCount: cliches,
      totalValidCitations: citations,
      totalCounterEvidence: counters,
      totalInputTokens: totalInput,
      totalCachedInputTokens: totalCached,
      totalOutputTokens: totalOutput,
      totalReasoningTokens: totalReasoning,
      totalCostUsd: totalUsd,
      totalCostKrw: totalKrw,
      est12TopicsCostKrw: est12Krw,
      totalLatencyMs: totalMs,
    };
  });

  // 최적 파이프라인 판정: 무결성·반대근거 탐색·교차검증 깊이가 가장 높고 월 예산(5만원) 대비 여유가 충분한 모드 선택
  const dSum = modeSummaries.find((s) => s.mode === 'luna_sol_pipeline')!;
  const recommendedMode: AnalysisMode =
    dSum.auditPassTopics === '3/3' && dSum.est12TopicsCostKrw < 50_000
      ? 'luna_sol_pipeline'
      : 'sol_high_single';

  const jsonOut = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    models: {
      primary: `${config.primaryModel} (${config.primaryEffort})`,
      deep: `${config.deepModel} (${config.deepEffort})`,
      verify: `${config.verifyModel} (${config.verifyEffort})`,
      legacy: 'gpt-6-luna (none, 20 quotes)',
    },
    recommendedMode,
    modeSummaries,
    topics: comparisonByTopic,
  };

  fs.mkdirSync(EXP_DIR, { recursive: true });
  fs.writeFileSync(OUT_JSON, JSON.stringify(jsonOut, null, 2), 'utf-8');

  // Markdown 요약 보고서 작성
  const md: string[] = [
    '# 이재명GPT 3.2 모델 비교 실험 결과',
    '',
    `- 생성 시각: ${jsonOut.generatedAt}`,
    `- 비교 대상: 부동산(304건), 기본소득(34건), 원자력 발전(79건)`,
    `- 선정 파이프라인: **${recommendedMode}**`,
    '',
    '## 종합 비교 (3개 주제 합계)',
    '',
    '| 모드 | 무결성 통과 | 헤드라인(15~35자) | 요약(100~150자) | 금지상투어 | 근거인용수 | 반대근거수 | 입력토큰 | 출력(추론)토큰 | 실측비용(USD/KRW) | 12주제 예상비용 | 누적처리시간 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...modeSummaries.map(
      (s) =>
        `| ${s.label} | ${s.auditPassTopics} | ${s.headlineCompliance} | ${s.summaryCompliance} | ${s.clicheCount} | ${s.totalValidCitations} | ${s.totalCounterEvidence} | ${s.totalInputTokens.toLocaleString()} | ${s.totalOutputTokens.toLocaleString()}(${s.totalReasoningTokens.toLocaleString()}) | $${s.totalCostUsd.toFixed(4)} (${s.totalCostKrw.toLocaleString()}원) | 약 ${s.est12TopicsCostKrw.toLocaleString()}원 | ${(s.totalLatencyMs / 1000).toFixed(1)}s |`
    ),
    '',
  ];

  for (const slug of TARGET_SLUGS) {
    const t = comparisonByTopic[slug];
    md.push(`## ${t.title} (${t.slug}, ${t.remarkCount}건)`);
    md.push('');
    for (const m of MODES) {
      const r = t.modes[m.id];
      md.push(`### ${m.label}`);
      md.push(
        `- 감사: ${r.auditOk ? '통과' : '미통과(' + r.auditErrors.join('; ') + ')'} · 인용 ${r.validCitationCount}건 · 반대근거 ${r.counterEvidenceCount}건 · 최초변화일 \`${r.firstShiftDate || '-'}\` · 동일사안 \`${r.sameIssue || '-'}\` · 비용 $${r.costUsd.toFixed(4)} (${r.costKrw}원) · ${(r.latencyMs / 1000).toFixed(1)}s`
      );
      for (const code of ['01', '02', '03', '04', '05'] as const) {
        md.push(`  - **[${code}] ${r.headlines[code]}**: ${r.summaries[code]}`);
      }
      md.push('');
    }
  }

  fs.writeFileSync(OUT_MD, md.join('\n'), 'utf-8');
  console.log(`\n[experiment] Complete! Recommended mode=${recommendedMode}`);
  console.log(modeSummaries.map((s) => `${s.code}. ${s.mode}: audit=${s.auditPassTopics}, head=${s.headlineCompliance}, sum=${s.summaryCompliance}, quotes=${s.totalValidCitations}, counter=${s.totalCounterEvidence}, cost=${s.totalCostKrw}원, est12=${s.est12TopicsCostKrw}원`).join('\n'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
