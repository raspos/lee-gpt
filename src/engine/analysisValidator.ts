/**
 * 이재명GPT 3.2 분석 결과 무결성·편집 원칙·원문 대조 검증기
 *
 * - 헤드라인(15~35자), 핵심 분석(100~150자), AI 상투어 배제, 원본 발언 대조 복원을 담당한다.
 */
import type { TopicAnalysisReport, TopicEvidenceQuote } from './topicAnalysis';
import type { TopicDefinition } from './topicCatalog';

export const BANNED_AI_CLICHE_PATTERNS: readonly RegExp[] = [
  /제공된\s*자료에\s*따르면/g,
  /제공된\s*지표에서는/g,
  /여러\s*시기에\s*걸쳐\s*확인됩니다/g,
  /정책적\s*함의를\s*내포합니다/g,
  /종합적으로\s*고려할\s*필요가\s*있습니다/g,
  /일관성\s*점수\s*\d+점/g,
  /등급\s*[A-F]/g,
];

export const BANNED_AI_CLICHES_RE =
  /제공된\s*자료에\s*따르면|제공된\s*지표에서는|여러\s*시기에\s*걸쳐\s*확인됩니다|정책적\s*함의를\s*내포합니다|종합적으로\s*고려할\s*필요가\s*있습니다|일관성\s*점수|등급\s*[A-F]/;

export interface FullTopicRemarkRecord {
  rid: string;
  id: string;
  docId: string;
  date: string;
  displayText: string;
  fullText: string;
  quotable: boolean;
  attributionLabel: string;
  venue: string;
  contextCategory: string;
  sourceOrg: string;
  title: string;
  url: string;
  subtopics: string[];
  primarySubtopic: string;
  isDirective: boolean;
  policySubstantive: boolean;
  isThirdPartyOnly: boolean;
}

export function stripBannedCliches(text: string): string {
  let out = String(text || '');
  out = out.replace(/^(?:\[\d{2}\]\s*[:\-·.)]?\s*|\d{2}\s*[:\-·.)]\s+)/, '');
  out = out.replace(/\[\d+(?:,\s*\d+)*\]/g, '');
  out = out.replace(/\bR\d{3,4}\b/g, '');
  out = out.replace(/\bS-DOC-\d{8}-\d+-[A-Z]\d+\b/g, '');
  for (const re of BANNED_AI_CLICHE_PATTERNS) {
    out = out.replace(re, '');
  }
  return out
    .replace(/\s+([.,!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,\s·:-]+/, '')
    .trim();
}

export function cleanJournalisticHeadline(raw: string, maxLen = 35): string {
  let clean = stripBannedCliches(raw)
    .replace(/\*\*|__/g, '')
    .replace(/^["'“‘]+|["'”’]+$/g, '')
    .replace(/[.。]+$/g, '')
    .trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen).replace(/\s+\S*$/, '').trim();
  return sliced.length >= 15 ? sliced : clean.slice(0, maxLen).trim();
}

export function cleanJournalisticSummary(raw: string, minLen = 100, maxLen = 150): string {
  let clean = stripBannedCliches(raw).replace(/\*\*|__/g, '').trim();
  if (clean.length <= maxLen) return clean;

  const sentences = clean.split(/(?<=[.?!다요])\s+/).filter(Boolean);
  let acc = '';
  for (const s of sentences) {
    const cand = acc ? `${acc} ${s}` : s;
    if (cand.length <= maxLen) acc = cand;
    else break;
  }
  if (acc.length >= minLen && acc.length <= maxLen) return acc;

  const cut = clean.slice(0, maxLen - 1).replace(/\s+\S*$/, '').trim();
  if (cut.length >= minLen) {
    return /[.?!]$/.test(cut) ? cut : `${cut}.`;
  }
  const hard = clean.slice(0, maxLen - 1).trim();
  return /[.?!]$/.test(hard) ? hard : `${hard}.`;
}

export function cleanDetailAnalysis(raw: string, maxLen = 460): string {
  const clean = stripBannedCliches(raw).replace(/\*\*|__/g, '').trim();
  if (clean.length <= maxLen) return clean;
  const sentences = clean.split(/(?<=[.?!다요])\s+/).filter(Boolean);
  let acc = '';
  for (const s of sentences) {
    const cand = acc ? `${acc} ${s}` : s;
    if (cand.length <= maxLen) acc = cand;
    else break;
  }
  return acc.length >= 120 ? acc : `${clean.slice(0, maxLen - 1).replace(/\s+\S*$/, '').trim()}.`;
}

/**
 * AI가 반환한 발언 ID(R001 또는 segId)를 원본 발언 저장소에서 조회해 원문을 복원한다.
 * 비정책/타인주장/제외어 문건은 배제한다.
 */
export function rehydrateVerifiedQuotes(
  refs: readonly string[] | undefined,
  byKey: Map<string, FullTopicRemarkRecord>,
  topic: TopicDefinition,
  labelMap?: Record<string, string>,
  maxCount = 4
): TopicEvidenceQuote[] {
  const out: TopicEvidenceQuote[] = [];
  const seenSeg = new Set<string>();
  const seenDoc = new Set<string>();
  for (const rawRef of refs || []) {
    const key = String(rawRef || '').trim();
    if (!key) continue;
    const rec = byKey.get(key);
    if (!rec) continue;
    if (seenSeg.has(rec.id)) continue;
    if (!rec.policySubstantive || rec.isThirdPartyOnly) continue;
    if (topic.exclude?.some((ex) => rec.title.includes(ex) || rec.displayText.includes(ex))) continue;
    // 같은 문서의 중복 문장은 여유가 없을 때 외에는 가급적 피한다
    if (seenDoc.has(rec.docId) && out.length >= 1) continue;
    seenSeg.add(rec.id);
    seenDoc.add(rec.docId);
    out.push({
      id: rec.id,
      docId: rec.docId,
      date: rec.date,
      text: rec.displayText,
      quotable: rec.quotable,
      attributionLabel: rec.attributionLabel,
      venue: rec.venue,
      sourceOrg: rec.sourceOrg,
      title: rec.title,
      url: rec.url,
      label: labelMap?.[rec.rid] || labelMap?.[rec.id] || rec.primarySubtopic,
    });
    if (out.length >= maxCount) break;
  }
  return out;
}

export interface AuditResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

/** 3.2 기준 5대 분석 무결성 검증 */
export function auditTopicReport32(
  report: TopicAnalysisReport,
  validDocIds?: Set<string>,
  options?: { requireStrictLengths?: boolean }
): AuditResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const strict = options?.requireStrictLengths ?? report.pipelineVersion === '3.2';

  const axes = [
    { code: '01', data: report.analyses.policyShift },
    { code: '02', data: report.analyses.consistency },
    { code: '03', data: report.analyses.messageContext },
    { code: '04', data: report.analyses.fadeOut },
    { code: '05', data: report.analyses.wordsAndActions },
  ] as const;

  for (const ax of axes) {
    const headLen = ax.data.headline.trim().length;
    const sumLen = ax.data.summary.trim().length;
    const combined = `${ax.data.headline} ${ax.data.summary} ${ax.data.detailAnalysis || ''}`;

    if (BANNED_AI_CLICHES_RE.test(combined)) {
      errors.push(`[${report.slug}:${ax.code}] 금지 상투어 포함`);
    }
    if (
      /^(?:월\s*(?:\d{1,2}\s*일|초|중순|말)|개\s*(?:군|시|구|분기|국)|년\s|일\s)/.test(ax.data.headline.trim()) ||
      /^(?:월\s*(?:\d{1,2}\s*일|초|중순|말)|개\s*(?:군|시|구|분기|국)|년\s|일\s)/.test(ax.data.summary.trim())
    ) {
      errors.push(`[${report.slug}:${ax.code}] 문두 숫자 누락(날짜/수량 절단)`);
    }
    if (strict) {
      if (headLen < 15 || headLen > 35) {
        errors.push(`[${report.slug}:${ax.code}] 헤드라인 길이 위반 (${headLen}자: ${ax.data.headline})`);
      }
      if (sumLen < 100 || sumLen > 150) {
        errors.push(`[${report.slug}:${ax.code}] 핵심 분석 길이 위반 (${sumLen}자)`);
      }
    } else {
      if (headLen < 6 || headLen > 45) warnings.push(`[${report.slug}:${ax.code}] 헤드라인 길이(${headLen}자)`);
      if (sumLen < 25 || sumLen > 155) errors.push(`[${report.slug}:${ax.code}] 핵심 분석 길이 위반 (${sumLen}자)`);
    }
  }

  // 날짜·원문 존재 여부 점검
  const allQuotes: TopicEvidenceQuote[] = [
    ...report.analyses.policyShift.earlyQuotes,
    ...report.analyses.policyShift.recentQuotes,
    ...(report.analyses.policyShift.counterQuotes || []),
    ...report.analyses.consistency.principles.flatMap((p) => p.quotes),
    ...(report.analyses.consistency.counterQuotes || []),
    ...report.analyses.messageContext.contexts.map((c) => c.quote),
    ...report.analyses.fadeOut.items.flatMap((f) => (f.sampleQuote ? [f.sampleQuote] : [])),
    ...report.analyses.wordsAndActions.items.flatMap((w) => (w.sourceQuote ? [w.sourceQuote] : [])),
  ];

  for (const q of allQuotes) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date) || q.date < '2025-06-04') {
      errors.push(`[${report.slug}] 유효하지 않은 인용 날짜 (${q.date})`);
    }
    if (!/^https:\/\//.test(q.url)) {
      errors.push(`[${report.slug}] 유효하지 않은 원문 URL (${q.id})`);
    }
    if (validDocIds && !validDocIds.has(q.docId)) {
      errors.push(`[${report.slug}] 원본에 없는 docId (${q.docId})`);
    }
    if (/일각에서 다주택이 임대물건을 공급하는데/.test(q.text)) {
      errors.push(`[${report.slug}] 타인 주장 전용 문장 오연결 (${q.id})`);
    }
    if (/등산화를 바라보며|신발\(밑창\)|어쩌면 해피엔딩/.test(q.text)) {
      errors.push(`[${report.slug}] 비정책 주변/문화 노이즈 오연결 (${q.id})`);
    }
  }

  // 말과 행동: 미확인 항목을 '미이행'으로 단정하지 않고 '후속 자료 미확인' 유지
  if (
    report.analyses.wordsAndActions.status === 'unverified' &&
    report.analyses.wordsAndActions.items.length > 0 &&
    !report.analyses.wordsAndActions.items.some(
      (i) => i.statusStage === '후속 자료 미확인' || i.statusStage === '방향 제시' || /미확인/.test(i.unverifiedNote)
    )
  ) {
    errors.push(`[${report.slug}:05] 미확인 상태를 후속 자료 미확인으로 명시하지 않음`);
  }

  return { ok: errors.length === 0, errors, warnings };
}
