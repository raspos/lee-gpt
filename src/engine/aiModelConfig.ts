/**
 * 이재명GPT 3.2 AI 모델 및 추론 강도 설정 · 비용 산정 · Astra 차단 가드
 */

export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

export interface AiPipelineModelConfig {
  /** 1차 전수 발언 분석 모델 (기본: gpt-6-luna) */
  primaryModel: string;
  primaryEffort: ReasoningEffort;
  /** 2차 심층 취재 분석 모델 (기본: gpt-6.2-sol) */
  deepModel: string;
  deepEffort: ReasoningEffort;
  /** 3차 교차 검증 모델 (기본: gpt-6-luna 또는 gpt-6.2-sol) */
  verifyModel: string;
  verifyEffort: ReasoningEffort;
  /** 일반 사용자 추가 질문 모델 (기본: gpt-6-luna) */
  qaModel: string;
  qaPlanEffort: ReasoningEffort;
  qaAnalyzeEffort: ReasoningEffort;
  /** 예산 한도 및 환율 */
  monthlyBudgetKrw: number;
  usdKrwRate: number;
  maxSinglePassChars: number;
}

export interface TokenUsageCounts {
  inputTokens: number;
  cachedInputTokens?: number;
  outputTokens: number;
  reasoningTokens?: number;
}

export interface ModelPricingPerMillion {
  inputUsd: number;
  cachedInputUsd: number;
  outputUsd: number;
}

const VALID_EFFORTS = new Set<ReasoningEffort>(['none', 'minimal', 'low', 'medium', 'high', 'xhigh']);

/** Astra 계열 모델 사용 전면 금지 */
export function assertAllowedModel(model: string): string {
  const clean = String(model || '').trim();
  if (!clean) {
    throw new Error('AI 모델 ID가 비어 있습니다.');
  }
  if (/astra/i.test(clean)) {
    throw new Error(`허용되지 않는 모델(${clean})입니다. Astra 계열 모델은 사용하지 않습니다.`);
  }
  return clean;
}

/**
 * 모델별 지원 추론 강도 정규화:
 * - gpt-6.2-sol(및 sol 계열)은 reasoning.effort = 'none' 시 HTTP 400을 반환하므로 'low'로 자동 상향
 */
export function normalizeReasoningEffort(model: string, rawEffort?: string, fallback: ReasoningEffort = 'high'): ReasoningEffort {
  const candidate = String(rawEffort || fallback).trim().toLowerCase() as ReasoningEffort;
  const normalized: ReasoningEffort = VALID_EFFORTS.has(candidate) ? candidate : fallback;
  if (/sol/i.test(model) && normalized === 'none') {
    return 'low';
  }
  return normalized;
}

/** OpenAI GPT-6 Luna / GPT-6.2 Sol 공식 API 단가 (1M 토큰당 USD) */
export function getModelPricing(model: string): ModelPricingPerMillion {
  const m = assertAllowedModel(model).toLowerCase();
  if (m.includes('sol')) {
    return {
      inputUsd: 2.0,
      cachedInputUsd: 0.1,
      outputUsd: 10.0,
    };
  }
  // gpt-6-luna 및 luna 계열 기본 단가
  return {
    inputUsd: 0.1,
    cachedInputUsd: 0.01,
    outputUsd: 0.5,
  };
}

export function estimateUsageCost(
  model: string,
  usage: TokenUsageCounts,
  usdKrwRate = 1400
): { costUsd: number; costKrw: number } {
  const pricing = getModelPricing(model);
  const input = Math.max(0, Number(usage.inputTokens) || 0);
  const cached = Math.min(input, Math.max(0, Number(usage.cachedInputTokens) || 0));
  const uncached = Math.max(0, input - cached);
  const output = Math.max(0, Number(usage.outputTokens) || 0);

  const rawUsd =
    (uncached * pricing.inputUsd + cached * pricing.cachedInputUsd + output * pricing.outputUsd) / 1_000_000;
  const costUsd = Math.round(rawUsd * 1_000_000) / 1_000_000;
  const costKrw = Math.round(rawUsd * usdKrwRate * 100) / 100;
  return { costUsd, costKrw };
}

function defaultRuntimeEnv(): Record<string, string | undefined> {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env || {};
}

export function resolveAiModelConfig(
  env: Record<string, string | undefined> = defaultRuntimeEnv()
): AiPipelineModelConfig {
  const primaryModel = assertAllowedModel(env.AI_PRIMARY_MODEL || 'gpt-6-luna');
  const deepModel = assertAllowedModel(env.AI_DEEP_MODEL || 'gpt-6.2-sol');
  const verifyModel = assertAllowedModel(env.AI_VERIFY_MODEL || 'gpt-6-luna');
  const qaModel = assertAllowedModel(env.AI_QA_MODEL || 'gpt-6-luna');

  const budgetRaw = Number(env.AI_MONTHLY_BUDGET_KRW);
  const rateRaw = Number(env.AI_USD_KRW_RATE);
  const maxCharsRaw = Number(env.AI_MAX_SINGLE_PASS_CHARS);

  return {
    primaryModel,
    primaryEffort: normalizeReasoningEffort(primaryModel, env.AI_PRIMARY_EFFORT, 'high'),
    deepModel,
    deepEffort: normalizeReasoningEffort(deepModel, env.AI_DEEP_EFFORT, 'high'),
    verifyModel,
    verifyEffort: normalizeReasoningEffort(verifyModel, env.AI_VERIFY_EFFORT, 'high'),
    qaModel,
    qaPlanEffort: normalizeReasoningEffort(qaModel, env.AI_PLAN_EFFORT, 'none'),
    qaAnalyzeEffort: normalizeReasoningEffort(qaModel, env.AI_ANALYZE_EFFORT, 'low'),
    monthlyBudgetKrw: Number.isFinite(budgetRaw) && budgetRaw > 0 ? budgetRaw : 50_000,
    usdKrwRate: Number.isFinite(rateRaw) && rateRaw > 0 ? rateRaw : 1400,
    maxSinglePassChars: Number.isFinite(maxCharsRaw) && maxCharsRaw >= 20_000 ? maxCharsRaw : 180_000,
  };
}
