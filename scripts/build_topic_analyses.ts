/**
 * 이재명GPT 3.0 주제별 5대 분석 정적 JSON 사전 생성기
 *
 * - 기존 검색 엔진(`buildIndex`, `scoreEvidence`, `buildSegments`)과 동일한 기준으로 집계
 * - contentHash 비교로 변경되지 않은 주제는 기존 AI 분석을 재사용해 API 비용 0 유지
 * - --enrich-ai 시 기사형 헤드라인(<= 32자)과 핵심 분석(100~148자)만 간결하게 생성·검증
 */
import fs from 'node:fs';
import path from 'node:path';
import { validateCorpus } from '../src/engine/speakerValidator';
import { buildSegments } from '../src/engine/eventBuilder';
import { buildIndex } from '../src/engine/resultReranker';
import { CORE_TOPICS } from '../src/engine/topicCatalog';
import {
  buildTopicAnalysisReport,
  trimConciseSummary,
  type TopicAnalysisReport,
  type TopicEvidenceQuote,
  type TopicReportIndex,
} from '../src/engine/topicAnalysis';
import { cleanAiText } from '../src/engine/metricFollowup';
import type { SearchParagraph, TrackedPolicy } from '../src/types';

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public', 'data');
const OUT = path.join(PUB, 'topic_analyses.json');

const API_URL = process.env.LEE_AI_API || 'https://lee-gpt-ai.onrender.com/api/ai';
const ENRICH_AI = process.argv.includes('--enrich-ai') || process.env.ENRICH_TOPIC_AI === '1';
const FORCE_REFRESH = process.argv.includes('--force');

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
}

function collectEvidenceForAi(report: TopicAnalysisReport): { n: number; date: string; kind: string; attribution: string; title: string; excerpt: string }[] {
  const seen = new Set<string>();
  const quotes: TopicEvidenceQuote[] = [];
  const push = (q?: TopicEvidenceQuote) => {
    if (!q || seen.has(q.id)) return;
    seen.add(q.id);
    quotes.push(q);
  };
  report.analyses.policyShift.earlyQuotes.forEach(push);
  report.analyses.policyShift.recentQuotes.forEach(push);
  report.analyses.consistency.principles.forEach((p) => p.quotes.forEach(push));
  report.analyses.messageContext.contexts.forEach((c) => push(c.quote));
  report.analyses.fadeOut.items.forEach((i) => push(i.sampleQuote));
  report.analyses.wordsAndActions.items.forEach((i) => push(i.sourceQuote));
  for (const t of report.timeline.filter((x) => x.isFeatured)) {
    if (quotes.length >= 20) break;
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    quotes.push({
      id: t.id,
      docId: t.docId,
      date: t.date,
      text: t.text,
      quotable: t.quotable,
      attributionLabel: t.attributionLabel,
      venue: t.venue,
      sourceOrg: t.sourceOrg,
      title: t.title,
      url: t.url,
    });
  }
  return quotes.slice(0, 20).map((q, idx) => ({
    n: idx + 1,
    date: q.date,
    kind: q.venue || q.sourceOrg,
    attribution: q.attributionLabel,
    title: q.title.slice(0, 140),
    excerpt: q.text.slice(0, 500),
  }));
}

async function enrichWithAi(report: TopicAnalysisReport): Promise<TopicAnalysisReport> {
  const evidence = collectEvidenceForAi(report);
  if (evidence.length < 2) return report;

  const metrics = [
    {
      topic: report.title,
      remarkCount: report.stats.remarkCount,
      directiveCount: report.stats.directiveCount,
      period: report.stats.periodLabel,
      shiftChangeType: report.analyses.policyShift.changeType,
      consistencyStatus: report.analyses.consistency.status,
      consistencyPrinciples: report.analyses.consistency.principles.map((p) => `${p.principle}(${p.spanLabel})`),
      contexts: report.analyses.messageContext.contexts.map((c) => `${c.contextName}:${c.count}건(${c.focusLabel})`),
      fadeOutItems: report.analyses.fadeOut.items.map((f) => `${f.subtopic}(이전 ${f.earlyPer30d}/30일→최근 ${f.recentPer30d}/30일)`),
      trackerStages: report.analyses.wordsAndActions.items.map((w) => `${w.title}:${w.statusStage}`),
    },
  ];

  const question =
    `주제 ‘${report.title}’에 대해 제공된 실제 발언과 검증된 명제 지표만 근거로 5개 기사형 핵심 발견을 작성하라. ` +
    `원칙: 타인의 반론 없는 주장("일각에서는 ~라고 주장")이나 부동산 PF·외교 의제를 국내 주택공급·이행으로 오인하지 말고, 단순 단어 반복이 아니라 정책 목표·수단·대상이 일치할 때만 일관성을 인정한다. ` +
    `각 섹션 heading은 반드시 28자 이내의 선명한 기사 헤드라인으로 작성하고 다음 접두사를 붙인다: ` +
    `"[01] ..." (말의 변화: 초기와 최근의 목표·수단·강조점 변화 또는 미확인), ` +
    `"[02] ..." (말의 일관성: 여러 시기 유지된 대상+수단+방향), ` +
    `"[03] ..." (말의 온도차: 반드시 SNS·연설·국무회의·기자회견 등 자리별 강조 차이 설명), ` +
    `"[04] ..." (사라진 말: 기간 보정 후 감소 의제 유무), ` +
    `"[05] ..." (말과 행동: 발언·지시와 부처 이행·미확인 구분). ` +
    `각 text는 핵심 발견만 담은 **공백 포함 100~140자** (2문장 이내)로 극도로 간결하게 쓰고, 반복적 면책 문구나 일반론·점수·추측은 쓰지 마라.`;

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://raspos.github.io' },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        task: 'analyze',
        operation: 'compare_periods',
        goal: 'change',
        question,
        topic: report.title,
        resolved: `${report.title} 5대 일관성·변화 분석`,
        period: { from: report.stats.firstDate, to: report.stats.latestDate, total: report.stats.remarkCount },
        history: [],
        evidence,
        metrics,
        allowResearch: false,
      }),
    });
    if (!res.ok) {
      console.warn(`[topic-ai] ${report.slug}: HTTP ${res.status}`);
      return report;
    }
    const data = (await res.json()) as { sections?: { heading: string; text: string; sources: number[] }[] };
    const sections = Array.isArray(data.sections) ? data.sections : [];
    if (sections.length < 3) return report;

    const findSec = (code: string, idx: number) =>
      sections.find((s) => s.heading.includes(`[${code}]`) || s.heading.startsWith(code)) || sections[idx];
    const cleanHead = (h: string) => cleanAiText(h.replace(/^\[?\d{2}\]?\s*[:\-·]?\s*/, '')).slice(0, 36);
    const cleanBody = (t: string) => trimConciseSummary(cleanAiText(t), 148);

    const s01 = findSec('01', 0);
    const s02 = findSec('02', 1);
    const s03 = findSec('03', 2);
    const s04 = findSec('04', 3);
    const s05 = findSec('05', 4);

    const updated: TopicAnalysisReport = {
      ...report,
      aiEnriched: true,
      analyses: {
        policyShift: {
          ...report.analyses.policyShift,
          headline: s01 && cleanHead(s01.heading).length >= 8 ? cleanHead(s01.heading) : report.analyses.policyShift.headline,
          summary: s01 && cleanBody(s01.text).length >= 30 ? cleanBody(s01.text) : report.analyses.policyShift.summary,
        },
        consistency: {
          ...report.analyses.consistency,
          headline: s02 && cleanHead(s02.heading).length >= 8 ? cleanHead(s02.heading) : report.analyses.consistency.headline,
          summary: s02 && cleanBody(s02.text).length >= 30 ? cleanBody(s02.text) : report.analyses.consistency.summary,
        },
        messageContext: {
          ...report.analyses.messageContext,
          headline: s03 && cleanHead(s03.heading).length >= 8 ? cleanHead(s03.heading) : report.analyses.messageContext.headline,
          summary: s03 && cleanBody(s03.text).length >= 30 ? cleanBody(s03.text) : report.analyses.messageContext.summary,
        },
        fadeOut: {
          ...report.analyses.fadeOut,
          headline: s04 && cleanHead(s04.heading).length >= 8 ? cleanHead(s04.heading) : report.analyses.fadeOut.headline,
          summary: s04 && cleanBody(s04.text).length >= 30 ? cleanBody(s04.text) : report.analyses.fadeOut.summary,
        },
        wordsAndActions: {
          ...report.analyses.wordsAndActions,
          headline: s05 && cleanHead(s05.heading).length >= 8 ? cleanHead(s05.heading) : report.analyses.wordsAndActions.headline,
          summary: s05 && cleanBody(s05.text).length >= 30 ? cleanBody(s05.text) : report.analyses.wordsAndActions.summary,
        },
      },
    };
    updated.cardHeadline = updated.analyses.policyShift.headline;
    console.log(`[topic-ai] enriched ${report.slug}: ${updated.cardHeadline}`);
    return updated;
  } catch (err) {
    console.warn(`[topic-ai] ${report.slug} failed:`, err instanceof Error ? err.message : String(err));
    return report;
  }
}

async function main() {
  const corpus = readJson<{ updated_at: string; paragraphs: SearchParagraph[] }>(path.join(PUB, 'search_corpus.json'));
  const tracker = readJson<{ policies: TrackedPolicy[] }>(path.join(PUB, 'tracker.json'));
  const previous: TopicReportIndex | null = fs.existsSync(OUT) ? readJson<TopicReportIndex>(OUT) : null;

  const { evidence } = validateCorpus(corpus.paragraphs || []);
  const index = buildIndex(evidence);
  const segmentsData = buildSegments(evidence);
  const updatedAt = corpus.updated_at || index.maxDate;

  const topics: Record<string, TopicAnalysisReport> = {};
  let reusedCount = 0;
  let aiEnrichedCount = 0;

  for (const def of CORE_TOPICS) {
    const fresh = buildTopicAnalysisReport(def, index, segmentsData, tracker.policies || [], updatedAt);
    const prev = previous?.topics?.[def.slug];

    if (!FORCE_REFRESH && prev && prev.contentHash === fresh.contentHash && (prev.aiEnriched || !ENRICH_AI)) {
      topics[def.slug] = prev;
      reusedCount++;
      console.log(`[topic-cache] reused ${def.slug} (${fresh.stats.remarkCount}건, hash=${fresh.contentHash}, ai=${prev.aiEnriched})`);
      continue;
    }

    let report = fresh;
    if (ENRICH_AI) {
      report = await enrichWithAi(fresh);
      if (report.aiEnriched) aiEnrichedCount++;
    }

    topics[def.slug] = report;
    console.log(
      `[topic-build] ${def.slug}: remarks=${report.stats.remarkCount}, docs=${report.stats.documentCount}, directives=${report.stats.directiveCount}, featured=${report.timeline.filter((t) => t.isFeatured).length}`
    );
  }

  const output: TopicReportIndex = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    updatedAt,
    topics,
  };

  const tmp = `${OUT}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(output));
  fs.renameSync(tmp, OUT);
  console.log(
    `[topic-analyses] wrote ${Object.keys(topics).length} core topics (${fs.statSync(OUT).size} bytes, reused=${reusedCount}, aiEnriched=${aiEnrichedCount})`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
