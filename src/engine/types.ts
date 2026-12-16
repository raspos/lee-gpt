/**
 * 이재명GPT 자연어 응답 엔진 — 공용 타입
 * 검색(근거 확보)과 렌더링(블록 출력)을 분리하기 위해 응답을 구조화된 블록으로 표현한다.
 */
import type { SearchParagraph } from '../types';

/** 사용자 질문 의도 (명세 9절의 10개 유형 + 지시 질문) */
export type AnswerIntent =
  | 'direct_quote' // 직접 발언
  | 'stance' // 정책 입장
  | 'change' // 정책 변화
  | 'implementation' // 정책 이행
  | 'recent' // 최근 동향
  | 'numeric' // 수치 질문
  | 'compare' // 비교 질문
  | 'specific_time' // 특정 시점·회의
  | 'overview' // 종합 질문
  | 'directive' // 지시 질문
  | 'followup'; // 후속 질문(문맥 확장 전 단계에서만 사용)

/** 자료 유형: 화면에 드러나는 발언자 검증 결과 */
export type SourceKind = 'speech' | 'sns' | 'briefing' | 'news';

/**
 * 발언자 검증 결과
 * - direct: 연설문·회의 발언록처럼 대통령 본인의 말이 그대로 기록된 자료
 * - sns_own: 대통령 공식 SNS에 대통령이 직접 쓴 본문 (공유 기사 제목·발췌는 제거됨)
 * - reported_quote: 브리핑·보도 안에서 대통령에게 귀속이 확인된 따옴표 인용
 * - reported_indirect: 브리핑·보도가 대통령 발언을 간접 화법으로 전한 문장 (따옴표로 출력하지 않음)
 */
export type Attribution = 'direct' | 'sns_own' | 'reported_quote' | 'reported_indirect';

export type ExclusionReason =
  | 'shared_headline'
  | 'other_speaker'
  | 'unverified_quote'
  | 'too_short'
  | 'not_presidential';

export interface ValidatedEvidence {
  id: string;
  docId: string;
  date: string;
  kind: SourceKind;
  attribution: Attribution;
  /** 화면에 직접 인용(따옴표)으로 표시해도 되는 대통령 발언 문장 */
  quoteSentences: string[];
  /** 간접 화법으로만 소개할 수 있는 보도·브리핑 문장 */
  reportSentences: string[];
  /** 검색에 쓰는 정제된 본문 (인용 가능 문장 + 간접 문장) */
  searchText: string;
  /** 출처 표시용 자리 이름 (예: 「제80주년 광복절 경축사」, 수석보좌관회의 브리핑) */
  venue: string;
  trust: number;
  p: SearchParagraph;
}

export interface ValidationResult {
  ok: boolean;
  evidence?: ValidatedEvidence;
  reason?: ExclusionReason;
}

/** 본문 문장 안의 조각: 일반 글자 또는 출처 번호 */
export type InlineSegment = { t: 'text'; text: string } | { t: 'cite'; n: number };

export interface CitationRef {
  n: number;
  evidenceId: string;
  docId: string;
  date: string;
  kindLabel: string;
  attributionLabel: string;
  venue: string;
  title: string;
  url: string;
  sourceOrg: string;
  excerpt: string;
  /** 검색 엔진이 표시 문장을 직접 인용할 수 있다고 검증한 경우만 true */
  quotable?: boolean;
  /** 같은 발언을 전한 다른 출처 (대표 출처 외) */
  alsoIn: { date: string; kindLabel: string; url: string; title: string; docId: string }[];
}

export type AnswerBlock =
  | { type: 'paragraph'; segments: InlineSegment[] }
  | { type: 'heading'; text: string }
  | { type: 'quotation'; text: string; cite: number; meta: string }
  | { type: 'report'; text: string; cite: number; meta: string }
  | { type: 'bullet_list'; items: InlineSegment[][] }
  | { type: 'table'; caption?: string; columns: string[]; rows: string[][]; note?: string }
  | {
      type: 'chart';
      caption: string;
      unit: string;
      points: { label: string; value: number; display: string }[];
      note?: string;
    }
  | { type: 'uncertainty_notice'; text: string }
  | { type: 'link_row'; links: { label: string; view: 'TIMELINE' | 'TRACKER' | 'SIGNAL' | 'ARCHIVE'; param?: string }[] };

export interface PeriodComparison { earlyFrom:string; earlyTo:string; recentFrom:string; recentTo:string; conceptIds:string[]; focus?:string }
export interface PolicyRanking { parents: {id:string;count:number}[]; from:string; to:string }
export interface PolicySubtopic { parent:string; label:string; terms:string[] }

export interface ConversationContextState {
  officialOnly?: boolean;
  searchSource?: import('./naturalSearch').SearchSource;
  focusTerms?: Record<string, string>;
  phrases?: string[];
  eventLabels?: string[];
  /** 직전 질문에서 확정된 주제 개념 id */
  conceptIds: string[];
  /** 직전 질문의 주제 라벨 (예: '금융권 이자·대출금리') */
  topicLabel: string;
  /** 직전 질문의 핵심 검색어 (개념이 없을 때) */
  terms: string[];
  orgs: string[];
  dateFrom?: string;
  dateTo?: string;
  intent: AnswerIntent;
  /** 직전 질문(문맥이 반영된 최종 질문) */
  resolvedQuery: string;
  evidenceIds: string[];
  oldestEvidenceDate?: string;
  historicalCutoff?: string;
  aiHistory?: {question:string;answer:string}[];
  periodComparison?: PeriodComparison;
  policyRanking?: PolicyRanking;
  policySubtopics?: PolicySubtopic[];
  countryQuery?: { countries: string[]; from: string; to: string; mode: 'count' | 'monthly' | 'compare' | 'remarks' };
  lastAnswer?: { blocks: AnswerBlock[]; citations: CitationRef[] };
  /** AI ON: 직전 분석 계획과 프로그램이 계산한 요약 사실 */
  analysisState?: import('./analysisPlan').AnalysisState;
}

export interface ComposedAnswer {
  /** 실제 검색 범위. 표본으로 인용한 발언 날짜와 구별한다. */
  scope?: { asOf: string; from: string; to: string; sources: 'all' | import('./naturalSearch').SearchSource; first?: string; latest?: string };
  analysisEvidence?: CitationRef[];
  /** AI ON 도구 실행 결과의 계산값 (AI에 그대로 전달, 변경 금지) */
  toolMetrics?: Record<string, unknown>[];
  /** AI ON 사용량 (질문 단위 합계) */
  aiUsage?: { calls: number; inputTokens: number; outputTokens: number; cached: number };
  analysisPeriod?: {from:string;to:string;total:number};
  query: string;
  /** 후속 질문일 때 문맥을 반영해 다시 쓴 질문. 공유 링크에 사용한다. */
  resolvedQuery: string;
  intent: AnswerIntent;
  usedContext: boolean;
  topicLabel: string;
  blocks: AnswerBlock[];
  citations: CitationRef[];
  followUps: string[];
  /** 근거가 전혀 없을 때 true */
  noEvidence: boolean;
  /** 질문의 핵심 표현이 자료에서 직접 확인되지 않았을 때 true */
  exactMissing: boolean;
  context: ConversationContextState;
  /** 품질 테스트용: 선택된 근거 */
  debug: {
    conceptIds: string[];
    terms: string[];
    candidates: number;
    selected: { id: string; score: number; attribution: Attribution; date: string }[];
  };
}
