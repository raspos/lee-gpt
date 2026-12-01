/**
 * 이재명GPT 3.2 주제 분석 AI 토큰 · 비용 원장 및 월간 예산 가드
 *
 * - 모델별 입력 · 캐시 · 출력 · 추론 토큰을 기록한다.
 * - 주제별 비용과 YYYY-MM 월간 누적 비용(기본 한도 50,000원/월)을 추적한다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { estimateUsageCost, type TokenUsageCounts } from '../../src/engine/aiModelConfig';

export interface TokenBucket {
  calls: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  costUsd: number;
  costKrw: number;
}

export interface TopicCostSummary extends TokenBucket {
  lastMode: string;
  lastRunAt: string;
  lastCostUsd: number;
  lastCostKrw: number;
}

export interface MonthlyCostSummary extends TokenBucket {
  budgetKrw: number;
  budgetUtilizationPct: number;
}

export interface AiCostLedger {
  schema: 1;
  updatedAt: string;
  monthlyBudgetKrw: number;
  usdKrwRate: number;
  monthly: Record<string, MonthlyCostSummary>;
  byModel: Record<string, TokenBucket>;
  byTopic: Record<string, TopicCostSummary>;
  runs: {
    timestamp: string;
    month: string;
    slug: string;
    mode: string;
    model: string;
    stage: string;
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    reasoningTokens: number;
    costUsd: number;
    costKrw: number;
    latencyMs: number;
  }[];
}

function emptyBucket(): TokenBucket {
  return {
    calls: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    costUsd: 0,
    costKrw: 0,
  };
}

function addIntoBucket(bucket: TokenBucket, usage: TokenUsageCounts, costUsd: number, costKrw: number) {
  bucket.calls += 1;
  bucket.inputTokens += Math.max(0, usage.inputTokens || 0);
  bucket.cachedInputTokens += Math.max(0, usage.cachedInputTokens || 0);
  bucket.outputTokens += Math.max(0, usage.outputTokens || 0);
  bucket.reasoningTokens += Math.max(0, usage.reasoningTokens || 0);
  bucket.costUsd = Math.round((bucket.costUsd + costUsd) * 1_000_000) / 1_000_000;
  bucket.costKrw = Math.round((bucket.costKrw + costKrw) * 100) / 100;
}

export class CostLedgerManager {
  readonly filePath: string;
  readonly ledger: AiCostLedger;

  constructor(
    filePath: string,
    monthlyBudgetKrw = 50_000,
    usdKrwRate = 1400
  ) {
    this.filePath = filePath;
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as AiCostLedger;
        if (parsed && parsed.schema === 1) {
          this.ledger = {
            ...parsed,
            monthlyBudgetKrw,
            usdKrwRate,
            monthly: parsed.monthly || {},
            byModel: parsed.byModel || {},
            byTopic: parsed.byTopic || {},
            runs: Array.isArray(parsed.runs) ? parsed.runs : [],
          };
          return;
        }
      } catch {
        // 손상 시 새 원장 초기화
      }
    }
    this.ledger = {
      schema: 1,
      updatedAt: new Date().toISOString(),
      monthlyBudgetKrw,
      usdKrwRate,
      monthly: {},
      byModel: {},
      byTopic: {},
      runs: [],
    };
  }

  currentMonthKey(date = new Date()): string {
    return date.toISOString().slice(0, 7);
  }

  getMonthlySpentKrw(month = this.currentMonthKey()): number {
    return this.ledger.monthly[month]?.costKrw || 0;
  }

  getBudgetStatus(month = this.currentMonthKey()): {
    spentKrw: number;
    budgetKrw: number;
    remainingKrw: number;
    utilizationPct: number;
    nearLimit: boolean;
    exceeded: boolean;
  } {
    const spentKrw = this.getMonthlySpentKrw(month);
    const budgetKrw = this.ledger.monthlyBudgetKrw;
    const remainingKrw = Math.max(0, Math.round((budgetKrw - spentKrw) * 100) / 100);
    const utilizationPct = budgetKrw > 0 ? Math.round((spentKrw / budgetKrw) * 10000) / 100 : 100;
    return {
      spentKrw,
      budgetKrw,
      remainingKrw,
      utilizationPct,
      nearLimit: utilizationPct >= 80,
      exceeded: spentKrw >= budgetKrw,
    };
  }

  recordCall(entry: {
    slug: string;
    mode: string;
    model: string;
    stage: string;
    usage: TokenUsageCounts;
    latencyMs: number;
    month?: string;
  }): { costUsd: number; costKrw: number } {
    const now = new Date();
    const month = entry.month || this.currentMonthKey(now);
    const { costUsd, costKrw } = estimateUsageCost(entry.model, entry.usage, this.ledger.usdKrwRate);

    const mBucket =
      this.ledger.monthly[month] ||
      (this.ledger.monthly[month] = {
        ...emptyBucket(),
        budgetKrw: this.ledger.monthlyBudgetKrw,
        budgetUtilizationPct: 0,
      });
    addIntoBucket(mBucket, entry.usage, costUsd, costKrw);
    mBucket.budgetKrw = this.ledger.monthlyBudgetKrw;
    mBucket.budgetUtilizationPct =
      this.ledger.monthlyBudgetKrw > 0
        ? Math.round((mBucket.costKrw / this.ledger.monthlyBudgetKrw) * 10000) / 100
        : 0;

    const modelBucket = this.ledger.byModel[entry.model] || (this.ledger.byModel[entry.model] = emptyBucket());
    addIntoBucket(modelBucket, entry.usage, costUsd, costKrw);

    const prevTopic = this.ledger.byTopic[entry.slug];
    const topicBucket =
      prevTopic ||
      (this.ledger.byTopic[entry.slug] = {
        ...emptyBucket(),
        lastMode: entry.mode,
        lastRunAt: now.toISOString(),
        lastCostUsd: 0,
        lastCostKrw: 0,
      });
    addIntoBucket(topicBucket, entry.usage, costUsd, costKrw);
    topicBucket.lastMode = entry.mode;
    topicBucket.lastRunAt = now.toISOString();

    this.ledger.runs.push({
      timestamp: now.toISOString(),
      month,
      slug: entry.slug,
      mode: entry.mode,
      model: entry.model,
      stage: entry.stage,
      inputTokens: entry.usage.inputTokens || 0,
      cachedInputTokens: entry.usage.cachedInputTokens || 0,
      outputTokens: entry.usage.outputTokens || 0,
      reasoningTokens: entry.usage.reasoningTokens || 0,
      costUsd,
      costKrw,
      latencyMs: entry.latencyMs,
    });
    if (this.ledger.runs.length > 400) {
      this.ledger.runs = this.ledger.runs.slice(-400);
    }

    this.ledger.updatedAt = now.toISOString();
    return { costUsd, costKrw };
  }

  recordTopicTotal(slug: string, mode: string, totalCostUsd: number, totalCostKrw: number) {
    const t =
      this.ledger.byTopic[slug] ||
      (this.ledger.byTopic[slug] = {
        ...emptyBucket(),
        lastMode: mode,
        lastRunAt: new Date().toISOString(),
        lastCostUsd: 0,
        lastCostKrw: 0,
      });
    t.lastMode = mode;
    t.lastRunAt = new Date().toISOString();
    t.lastCostUsd = Math.round(totalCostUsd * 1_000_000) / 1_000_000;
    t.lastCostKrw = Math.round(totalCostKrw * 100) / 100;
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.ledger, null, 2), 'utf-8');
    fs.renameSync(tmp, this.filePath);
  }
}
