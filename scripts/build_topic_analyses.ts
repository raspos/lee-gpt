/**
 * 이재명GPT 3.0 주제별 5대 분석 정적 JSON 사전 생성기
 *
 * 흐름:
 * 검증된 코퍼스(search_corpus.json) + 정책 이행 추적(tracker.json)
 * → 발언자 검증 & 중복 병합(validateCorpus, buildSegments)
 * → 12대 핵심 주제별 집계·월별 빈도·대표 발언 타임라인·5대 분석 산출
 * → contentHash 비교 (데이터가 바뀌지 않은 주제는 기존 AI 분석을 재사용해 API 비용 0)
 * → 변경된 주제에 한해(ENRICH_TOPIC_AI=1 또는 --enrich-ai 지정 시) 기존 AI 게이트웨이로 5대 분석 헤드라인·해석 보강
 * → 근거 검증 후 public/data/topic_analyses.json 저장
 */
import fs from 'node:fs';
import path from 'node:path';
import { validateCorpus } from '../src/engine/speakerValidator';
import { buildSegments } from '../src/engine/eventBuilder';
import { CORE_TOPICS } from '../src/engine/topicCatalog';
import {
  buildTopicAnalysisReport,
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
    excerpt: q.text.slice(0, 550),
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
      consistencyPrinciples: report.analyses.consistency.principles.map((p) => `${p.principle}(${p.spanLabel})`),
      contexts: report.analyses.messageContext.contexts.map((c) => `${c.contextName}:${c.count}건(${c.focusLabel})`),
      fadeOutItems: report.analyses.fadeOut.items.map((f) => `${f.subtopic}(이전 ${f.earlyPer30d}/30일 → 최근 ${f.recentPer30d}/30일)`),
      trackerStages: report.analyses.wordsAndActions.items.map((w) => `${w.title}:${w.statusStage}`),
    },
  ];

  const question =
    `주제 ‘${report.title}’에 대해 제공된 실제 발언과 계산 수치만 근거로 5개 섹션의 데이터저널리즘 기사 분석을 작성하라. ` +
    `각 섹션의 heading은 반드시 다음 접두사로 시작하는 구체적 기사 헤드라인(35자 이내)으로 쓴다: ` +
    `1) "[01] ..." (말의 변화: 초기와 최근 비교, 입장 전환·보완·강조점 이동·환경 대응 구분), ` +
    `2) "[02] ..." (말의 일관성: 여러 시기에 유지된 핵심 원칙), ` +
    `3) "[03] ..." (말의 온도차: 회의·연설·SNS 등 자리에 따른 강조점 차이), ` +
    `4) "[04] ..." (사라진 말: 기간 보정 후 최근 감소한 의제, 없으면 없음을 명시), ` +
    `5) "[05] ..." (말과 행동: 발언·지시와 확인된 부처 후속 조치 연결 및 미확인 구분). ` +
    `각 text는 2~3문장(180~320자)의 중립적 취재 문체로 쓰며 정치적 평가·점수·추측·새 수치 생성 금지.`;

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
    const cleanHead = (h: string) => cleanAiText(h.replace(/^\[?\d{2}\]?\s*[:\-·]?\s*/, '')).slice(0, 60);
    const cleanBody = (t: string) => cleanAiText(t).slice(0, 600);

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
  const { segments } = buildSegments(evidence);
  const updatedAt = corpus.updated_at || evidence.reduce((m, e) => (e.date > m ? e.date : m), '2025-06-04');

  const topics: Record<string, TopicAnalysisReport> = {};
  let reusedCount = 0;
  let aiEnrichedCount = 0;

  for (const def of CORE_TOPICS) {
    const fresh = buildTopicAnalysisReport(def, evidence, segments, tracker.policies || [], updatedAt);
    const prev = previous?.topics?.[def.slug];

    // 데이터 해시가 동일하고 기존 분석이 있으면 그대로 재사용(AI 재호출 없음)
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
    } else if (prev && prev.contentHash === fresh.contentHash && prev.aiEnriched) {
      report = prev;
    }

    topics[def.slug] = report;
    console.log(`[topic-build] ${def.slug}: remarks=${report.stats.remarkCount}, docs=${report.stats.documentCount}, directives=${report.stats.directiveCount}, featured=${report.timeline.filter((t) => t.isFeatured).length}`);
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
  console.log(`[topic-analyses] wrote ${Object.keys(topics).length} core topics (${fs.statSync(OUT).size} bytes, reused=${reusedCount}, aiEnriched=${aiEnrichedCount})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
