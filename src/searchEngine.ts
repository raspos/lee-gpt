/**
 * LEE GPT — Deterministic In-Browser NLP & BM25 Search Engine
 * Zero external Generative AI APIs.
 * Combines:
 * 1. BM25 full-text scoring + TF-IDF + N-gram matching
 * 2. Policy synonym dictionary expansion (e.g. 집값 -> 주택가격, 부동산, 공적주택)
 * 3. Question intent classification (8 intent types per Section 5-4)
 * 4. Named entity detection (Ministries, Policy domains, Numerical markers, Deadlines)
 * 5. Rule-based key sentence extraction & deduplication
 * 6. Fact-only structured answer synthesis with direct source citations for every claim
 */

import {
  OfficialStatIndicator,
  QuestionIntent,
  SearchParagraph,
  StructuredAnswer,
  TrackedPolicy,
} from './types';
import { daysAgo, freshnessScore } from './engine/freshness';

export interface TaxonomyConfig {
  categories: {
    id: string;
    major: string;
    subcategories: string[];
    timeline_slug: string;
    keywords: string[];
    sub_rules: Record<string, string[]>;
  }[];
  synonyms: Record<string, string[]>;
  ministries: string[];
}

const STOPWORDS = new Set([
  '대통령', '대통령은', '대통령이', '대통령의', '이재명', '대해', '대한', '무엇인가요', '무엇인가',
  '어떻게', '어떤', '있나요', '했나요', '인가요', '바라보고', '입장은', '발언을', '발언은',
  '관련', '관련해', '관련한', '위해', '통해', '에서', '으로', '하고', '있는', '있다', '하는',
  '그리고', '또는', '무엇', '언제', '어디', '누구', '왜', '얼마나', '대해서', '관한',
]);

const INTENT_LABELS: Record<QuestionIntent, string> = {
  policy_stance: '정책 입장 및 기조 분석',
  recent_trend: '최근 발언 동향 분석',
  temporal_compare: '기간별 발언 변화 비교',
  policy_directive: '구체적 정책 지시 및 담당 부처 추출',
  numeric_stat: '언급 수치 추출 및 공식 통계 대조',
  implementation: '대통령 지시 후속 정책 이행 추적',
  specific_agency: '특정 부처·기관 관련 발언 분석',
  multi_policy: '복합 정책 분야 교차 분석',
};

export const RECOMMENDED_QUESTIONS: { category: string; question: string; shortQuestion: string }[] = [
  { category: '부동산', question: '이재명 대통령의 부동산 정책 방향은?', shortQuestion: '대통령의 부동산 정책 방향은?' },
  { category: '금융', question: '금융권의 이자 장사에 대해 뭐라고 했나요?', shortQuestion: '이자 장사에 대해 뭐라고 했나요?' },
  { category: '자본시장', question: '코스피 5000에 대한 대통령의 생각은?', shortQuestion: '코스피 5000에 대한 대통령의 생각은?' },
  { category: '에너지·환경', question: '원전 정책에 대한 발언은 어떻게 달라졌나요?', shortQuestion: '원전 정책 발언은 어떻게 달라졌나요?' },
  { category: 'AI·과학기술', question: 'AI 산업 육성을 위해 어떤 지시를 했나요?', shortQuestion: 'AI 산업 육성을 위해 어떤 지시를 했나요?' },
  { category: '경제', question: '대통령이 가장 많이 언급한 경제 정책은?', shortQuestion: '가장 많이 언급한 경제 정책은?' },
  { category: '행정·사법', question: '국무회의에서 최근 어떤 지시를 했나요?', shortQuestion: '국무회의에서 최근 어떤 지시를 했나요?' },
  { category: '금융', question: '가계부채 문제를 어떻게 보고 있나요?', shortQuestion: '가계부채 문제를 어떻게 보고 있나요?' },
  { category: '부동산', question: '부동산 공급 확대에 대해 어떤 발언을 했나요?', shortQuestion: '부동산 공급 확대 관련 발언은?' },
  { category: '자본시장', question: '자본시장 활성화를 위해 어떤 정책을 추진하고 있나요?', shortQuestion: '자본시장 활성화 정책은 무엇인가요?' },
  { category: '재정·조세', question: '재정 확대와 국가채무에 대해 어떤 발언을 했나요?', shortQuestion: '재정 확대와 국가채무 관련 발언은?' },
  { category: '노동', question: '산업재해와 관련해 어떤 정책 지시를 했나요?', shortQuestion: '산업재해 관련해 어떤 지시를 했나요?' },
];

export function tokenizeKoreanQuery(q: string): string[] {
  const cleaned = q
    .replace(/[?.,!'"“”‘’()[\]<>]/g, ' ')
    .trim();
  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  const out: string[] = [];

  // Strip common Korean particles (조사/어미) to extract stem keywords
  const particleRegex = /(은|는|이|가|을|를|의|에|에서|으로|로|과|와|도|만|부터|까지|에게|한테|께|처럼|보다|라고|이라고|이란|란|인가요|인지|했나요|있나요|할까요)$/;

  for (const tk of rawTokens) {
    if (STOPWORDS.has(tk)) continue;
    const stem = tk.replace(particleRegex, '');
    if (stem.length >= 2 && !STOPWORDS.has(stem)) {
      if (!out.includes(stem)) out.push(stem);
    } else if (tk.length >= 2 && !STOPWORDS.has(tk)) {
      if (!out.includes(tk)) out.push(tk);
    }
  }
  return out;
}

export function classifyQuestionIntent(
  query: string,
  matchedCategories: string[],
  matchedOrgs: string[]
): QuestionIntent {
  const q = query.trim();

  if (matchedOrgs.length > 0 && /부|위원회|청|한국은행|LH/.test(q)) {
    return 'specific_agency';
  }
  if (/이행|후속|진행|추진 현황|실제 정책|어떻게 됐|결과/.test(q)) {
    return 'implementation';
  }
  if (/달라졌|변화|비교|초기와|전후|바뀌었|흐름/.test(q)) {
    return 'temporal_compare';
  }
  if (/기한|언제까지|지시|주문|당부|대책 마련|부처/.test(q)) {
    return 'policy_directive';
  }
  if (/얼마|수치|몇 %|몇 호|규모|통계|성장률|금리|1조/.test(q)) {
    return 'numeric_stat';
  }
  if (/최근|요즘|이번 달|한 달간|반복적으로 강조/.test(q)) {
    return 'recent_trend';
  }
  if (matchedCategories.length >= 2 && /과|와|및|동시에/.test(q)) {
    return 'multi_policy';
  }
  return 'policy_stance';
}

export function expandQueryWithSynonyms(
  query: string,
  baseTokens: string[],
  taxonomy: TaxonomyConfig
): { expandedTerms: string[]; matchedCategories: string[]; matchedOrgs: string[] } {
  const expanded = new Set<string>(baseTokens);
  const matchedCats = new Set<string>();
  const matchedOrgs = new Set<string>();

  // 1. Check synonym dictionary phrases & tokens
  for (const [key, syns] of Object.entries(taxonomy.synonyms)) {
    if (query.includes(key) || baseTokens.some((t) => key.includes(t) && t.length >= 2)) {
      expanded.add(key);
      for (const s of syns) {
        expanded.add(s);
      }
    }
  }

  // 2. Check category names and keywords
  for (const cat of taxonomy.categories) {
    if (query.includes(cat.major) || baseTokens.some((t) => cat.major.includes(t))) {
      matchedCats.add(cat.major);
      cat.keywords.slice(0, 6).forEach((k) => expanded.add(k));
    }
    for (const kw of cat.keywords) {
      if (query.includes(kw) || Array.from(expanded).some((e) => e === kw)) {
        matchedCats.add(cat.major);
        expanded.add(kw);
      }
    }
  }

  // 3. Check ministries
  for (const org of taxonomy.ministries) {
    const shortOrg = org.replace(/위원회$/, '위').replace(/교통부$/, '부');
    if (query.includes(org) || (shortOrg.length >= 2 && query.includes(shortOrg))) {
      matchedOrgs.add(org);
      expanded.add(org);
    }
  }

  // Special semantic rules for broad questions
  if (/기한을?\s*명시|추진\s*기한/.test(query)) {
    expanded.add('2030년까지');
    expanded.add('연내');
    expanded.add('공적주택');
    expanded.add('속도전');
  }
  if (/반복적으로\s*강조한\s*경제|가장\s*많이\s*언급한\s*경제/.test(query)) {
    matchedCats.add('경제');
    matchedCats.add('자본시장');
    matchedCats.add('부동산');
    expanded.add('민생');
    expanded.add('성장');
    expanded.add('소비');
    expanded.add('담합');
  }
  if (/국무회의에서\s*최근|최근\s*어떤\s*지시/.test(query)) {
    expanded.add('국무회의');
    expanded.add('지시');
    expanded.add('주문');
    expanded.add('당부');
  }
  if (/코스피\s*5000|코스피/.test(query)) {
    matchedCats.add('자본시장');
    expanded.add('자본시장');
    expanded.add('주식시장');
    expanded.add('증시');
    expanded.add('주주');
    expanded.add('코리아 프리미엄');
  }
  if (/원전/.test(query)) {
    matchedCats.add('에너지·환경');
    expanded.add('원전');
    expanded.add('원자력');
    expanded.add('공론화');
    expanded.add('실용주의');
    expanded.add('재생에너지');
  }

  return {
    expandedTerms: Array.from(expanded),
    matchedCategories: Array.from(matchedCats),
    matchedOrgs: Array.from(matchedOrgs),
  };
}

export function executeAskQuery(
  query: string,
  paragraphs: SearchParagraph[],
  taxonomy: TaxonomyConfig,
  trackerPolicies: TrackedPolicy[],
  statsIndicators: OfficialStatIndicator[],
  options?: { categoryFilter?: string; dateFrom?: string; dateTo?: string }
): StructuredAnswer {
  const baseTokens = tokenizeKoreanQuery(query);
  const { expandedTerms, matchedCategories, matchedOrgs } = expandQueryWithSynonyms(
    query,
    baseTokens,
    taxonomy
  );
  const intent = classifyQuestionIntent(query, matchedCategories, matchedOrgs);

  // Precompute document frequency for IDF
  const N = Math.max(paragraphs.length, 1);
  const avgDl =
    paragraphs.reduce((acc, p) => acc + p.text.length, 0) / N || 180;
  const k1 = 1.5;
  const b = 0.75;

  const termDf: Record<string, number> = {};
  for (const term of expandedTerms) {
    let df = 0;
    for (const p of paragraphs) {
      if (p.text.includes(term) || p.title.includes(term)) df++;
    }
    termDf[term] = df;
  }

  const scored: { score: number; p: SearchParagraph }[] = [];

  for (const p of paragraphs) {
    if (p.text.length < 20) continue;
    if (options?.categoryFilter && !p.cat.includes(options.categoryFilter)) {
      continue;
    }
    if (options?.dateFrom && p.date < options.dateFrom) continue;
    if (options?.dateTo && p.date > options.dateTo) continue;

    let score = 0;
    const dl = p.text.length;
    const fullStr = `${p.title} ${p.event} ${p.text}`;

    // 1. BM25 scoring over base tokens (high weight) and expanded terms (synonym weight)
    for (const term of expandedTerms) {
      const isBase = baseTokens.includes(term) || query.includes(term);
      const weight = isBase ? 2.6 : 1.1;

      let tf = 0;
      let pos = fullStr.indexOf(term);
      while (pos !== -1) {
        tf++;
        pos = fullStr.indexOf(term, pos + term.length);
      }
      if (tf === 0) continue;

      if (p.title.includes(term)) tf += 2;
      if (p.kw.includes(term)) tf += 1.5;

      const df = termDf[term] || 1;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const bm25 =
        idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / avgDl))));
      score += bm25 * weight;
    }

    // 2. Category match boost
    for (const mc of matchedCategories) {
      if (p.cat.includes(mc)) {
        score += 2.2;
      }
    }

    // 3. Intent-specific scoring boosts
    if (intent === 'policy_directive') {
      if (p.dir) score *= 1.45;
      if (p.dl.length > 0 && /기한/.test(query)) score += 8.0;
      if (p.orgs.length > 0) score += 2.0;
    } else if (intent === 'recent_trend') {
      // 날짜 고정 가중치 폐지: 검색 시점 기준 연속 감쇠 최신성 점수 사용
      score *= 1 + freshnessScore(daysAgo(p.date, Date.now())) / 100;
    } else if (intent === 'numeric_stat') {
      if (p.nums.length > 0) score *= 1.4;
    } else if (intent === 'specific_agency') {
      if (matchedOrgs.some((o) => p.orgs.includes(o) || p.text.includes(o))) {
        score += 10.0;
      }
    }

    // Direct presidential quotes get quality priority
    if (p.quotes && p.quotes.length > 0) {
      score *= 1.15;
    }

    if (score > 1.2) {
      scored.push({ score, p });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.p.date.localeCompare(a.p.date));

  // Deduplicate near-identical sentences across paragraphs
  const uniqueScored: { score: number; p: SearchParagraph }[] = [];
  const seenPrefixes = new Set<string>();
  for (const item of scored) {
    const prefix = item.p.text.replace(/\s+/g, '').slice(0, 45);
    if (seenPrefixes.has(prefix)) continue;
    seenPrefixes.add(prefix);
    uniqueScored.push(item);
    if (uniqueScored.length >= 30) break;
  }

  const isLowConfidence = uniqueScored.length === 0 || uniqueScored[0].score < 2.2;

  // Build ① 확인된 정책 메시지 (Confirmed Policy Messages — strictly fact-extracted from top paragraphs, sorted newest-first)
  const confirmedMessagesRaw: StructuredAnswer['confirmedMessages'] = [];
  const usedDocsForMsg = new Set<string>();
  for (const { p } of uniqueScored) {
    if (usedDocsForMsg.has(p.doc_id)) continue;
    usedDocsForMsg.add(p.doc_id);
    // For briefings/news, p.text provides the full sentence ("이 대통령은 ~라고 강조했다"), while for direct speeches/SNS p.text is the President's direct remark
    const quoteOrText =
      p.text.length > 230 ? `${p.text.slice(0, 230)}…` : p.text;
    confirmedMessagesRaw.push({
      summary: quoteOrText,
      citationId: p.id,
      docId: p.doc_id,
      date: p.date,
      title: p.title,
      url: p.url,
    });
    if (confirmedMessagesRaw.length >= 4) break;
  }
  const confirmedMessages = confirmedMessagesRaw.sort((a, b) =>
    b.date.localeCompare(a.date)
  );

  // Build ② 핵심 발언 (Core Quotes — sorted newest-first)
  const coreQuotes: StructuredAnswer['coreQuotes'] = uniqueScored
    .slice(0, 6)
    .map(({ score, p }) => ({
      paragraphId: p.id,
      docId: p.doc_id,
      date: p.date,
      title: p.title,
      event:
        p.src.includes('X') || p.src.includes('SNS')
          ? '대통령 공식 SNS 메시지'
          : p.event,
      location: p.type.includes('국무회의')
        ? '대통령실 국무회의장'
        : p.type.includes('외교')
        ? '정상회담장'
        : p.src.includes('X') || p.src.includes('SNS')
        ? '공식 SNS'
        : '대통령실·공식 행사장',
      speechType: p.type,
      quote:
        p.quotes && p.quotes.length > 0 && p.quotes[0].length >= 25
          ? p.quotes[0]
          : p.text,
      url: p.url,
      sourceOrg: p.src,
      score: Math.round(score * 10) / 10,
      categories: p.cat,
      orgs: p.orgs,
      numbers: p.nums,
      deadlines: p.dl,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  // Build ③ 발언의 변화 (Reverse-Chronological Comparison of matched statements: Newest first)
  const chronoPool = [...uniqueScored.slice(0, 15)].sort((a, b) =>
    b.p.date.localeCompare(a.p.date)
  );
  const temporalEvolution: StructuredAnswer['temporalEvolution'] = [];
  const seenEvoDocs = new Set<string>();
  for (const { p } of chronoPool) {
    if (seenEvoDocs.has(p.doc_id)) continue;
    seenEvoDocs.add(p.doc_id);
    const periodLabel =
      p.date < '2025-10-01'
        ? '취임 초기 (2025.06~09)'
        : p.date < '2026-04-01'
        ? '국정 기틀기 (2025.10~2026.03)'
        : p.date < '2026-09-01'
        ? '집행 심화기 (2026.04~08)'
        : '최근 국정 메시지 (2026.09~11)';
    temporalEvolution.push({
      periodLabel,
      date: p.date,
      docId: p.doc_id,
      title: p.title,
      excerpt:
        p.quotes && p.quotes.length > 0
          ? `“${p.quotes[0].slice(0, 170)}${p.quotes[0].length > 170 ? '…' : ''}”`
          : `${p.text.slice(0, 170)}${p.text.length > 170 ? '…' : ''}`,
      newKeywords: p.kw.slice(0, 4),
      url: p.url,
    });
  }

  // Build ④ 관련 정책 지시 (Confirmed Directives — sorted newest-first)
  const directives: StructuredAnswer['directives'] = uniqueScored
    .filter(({ p }) => p.dir)
    .slice(0, 5)
    .map(({ p }) => ({
      paragraphId: p.id,
      docId: p.doc_id,
      date: p.date,
      title: p.title,
      directiveTypes: p.dir_types,
      orgs: p.orgs,
      deadlines: p.dl,
      sentence: p.text.length > 240 ? `${p.text.slice(0, 240)}…` : p.text,
      url: p.url,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  // Build ⑤ 후속 정책 (Linked TRACKER Items)
  const followupPolicies = trackerPolicies
    .filter((tp) => {
      if (matchedCategories.includes(tp.policy_major)) return true;
      return tp.keywords.some((kw) => expandedTerms.includes(kw) || query.includes(kw));
    })
    .slice(0, 4);

  // Linked Official Statistics (Section 11)
  const linkedStats = statsIndicators
    .filter((st) => {
      if (matchedCategories.includes(st.policy_major)) return true;
      return expandedTerms.some((t) => st.category.includes(t) || st.indicator_name.includes(t));
    })
    .slice(0, 3);

  // Build ⑥ 관련 질문 (Related Follow-up Questions)
  const relatedQuestions = RECOMMENDED_QUESTIONS.filter(
    (rq) =>
      rq.question !== query &&
      (matchedCategories.some((c) => c.includes(rq.category)) ||
        expandedTerms.some((t) => rq.question.includes(t)))
  )
    .map((rq) => rq.question)
    .slice(0, 4);
  if (relatedQuestions.length < 3) {
    for (const rq of RECOMMENDED_QUESTIONS) {
      if (rq.question !== query && !relatedQuestions.includes(rq.question)) {
        relatedQuestions.push(rq.question);
      }
      if (relatedQuestions.length >= 4) break;
    }
  }

  // Build ⑦ 전체 근거 자료 (Deduplicated Source Documents — sorted newest-first)
  const allSourcesRaw: StructuredAnswer['allSources'] = [];
  const seenSourceDocs = new Set<string>();
  for (const { p } of uniqueScored) {
    if (seenSourceDocs.has(p.doc_id)) continue;
    seenSourceDocs.add(p.doc_id);
    allSourcesRaw.push({
      docId: p.doc_id,
      date: p.date,
      title: p.title,
      event: p.event,
      speechType: p.type,
      sourceOrg: p.src,
      url: p.url,
    });
  }
  const allSources = allSourcesRaw.sort((a, b) =>
    b.date.localeCompare(a.date)
  );

  return {
    query,
    intent,
    intentLabel: INTENT_LABELS[intent],
    matchedCategories:
      matchedCategories.length > 0
        ? matchedCategories
        : uniqueScored[0]?.p.cat || ['국정 일반'],
    expandedTerms: expandedTerms.slice(0, 14),
    isLowConfidence,
    confirmedMessages,
    coreQuotes,
    temporalEvolution: temporalEvolution.slice(0, 6),
    directives,
    followupPolicies,
    linkedStats,
    relatedQuestions,
    allSources,
  };
}
