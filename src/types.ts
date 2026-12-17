/**
 * LEE GPT — Core Data Models & TypeScript Interfaces
 */

export interface SearchParagraph {
  verified_x_comment?: boolean;
  speaker_name?: string;
  chair?: string;
  author?: string;
  meeting_type?: string;
  attribution?: string;
  source_type?: string;
  id: string;
  doc_id: string;
  date: string;
  title: string;
  event: string;
  type: string;
  speaker: string;
  text: string;
  quotes: string[];
  cat: string[];
  sub: string[];
  kw: string[];
  dir: boolean;
  dir_types: string[];
  orgs: string[];
  nums: string[];
  dl: string[];
  url: string;
  src: string;
}

export interface DocumentMeta {
  chair?: string;
  author?: string;
  meeting_type?: string;
  attribution?: string;
  source_type?: string;
  doc_id: string;
  speech_date: string;
  published_date: string;
  title: string;
  event_name: string;
  location: string;
  speech_type: string;
  policy_major: string[];
  policy_sub: string[];
  keywords: string[];
  is_directive: boolean;
  directive_types: string[];
  mentioned_orgs: string[];
  mentioned_numbers: string[];
  deadlines: string[];
  specificity_score: number;
  paragraph_count: number;
  preview_quote: string;
  url: string;
  secondary_urls: string[];
  video_url: string;
  source_org: string;
  paragraphs?: { id: string; text: string; attribution: string; dir: boolean; speaker_name: string }[];
  full_text?: string;
  key_quotes?: string[];
}

export interface TrackerStage {
  source_url?: string;
  evidence?: string;
  stage: string;
  status: 'completed' | 'in_progress' | 'pending';
  date: string;
  detail: string;
}

export interface RelatedSpeech {
  quotable?: boolean;
  doc_id: string;
  paragraph_id: string;
  speech_date: string;
  title: string;
  event_name: string;
  speech_type: string;
  quote: string;
  url: string;
  source_org: string;
  mentioned_orgs: string[];
  mentioned_numbers: string[];
  deadlines: string[];
}

export interface FollowupDoc {
  other_basis?: string;
  evidence?: string;
  speech_url?: string;
  speech_excerpt?: string;
  evidence_context?: string;
  corroboration_url?: string;
  corroboration_excerpt?: string;
  speech_paragraph_id?: string;
  speech_id?: string;
  doc_id: string;
  title: string;
  ministry: string;
  published_date: string;
  url: string;
  summary: string;
  explicit_citation: boolean;
  match_status: string;
}

export interface TrackerDirective {
  directive_date?: string;
  target_evidence?: string;
  speaker_evidence?: string;
  target_source_url?: string;
  paragraph_id: string;
  doc_id: string;
  date: string;
  url: string;
  title: string;
  text: string;
  speaker: string;
  target: string;
  action: string;
  kind: string;
  deadline: string;
  deadline_text?: string;
  secondary_urls?: string[];
  attribution?: string;
  reason: string;
  status: string;
}

export interface TrackerEvent {
  independently_verified?: boolean;
  date: string;
  stage: string;
  detail: string;
  url: string;
  evidence: string;
  scope: string;
  completed: boolean;
}

export interface TrackedPolicy {
  task_status: 'confirmed' | 'candidate' | 'archived' | 'held' | 'duplicate' | 'excluded' | 'additional';
  review?: { outcome: 'confirmed' | 'held' | 'duplicate' | 'excluded'; note: string; source: string; link?: string };
  split_from?: string;
  directives: TrackerDirective[];
  events: TrackerEvent[];
  aliases: string[];
  direct_link: boolean;
  followup_status?: 'direct' | 'action' | 'candidate' | 'none';
  unverified: boolean;
  overdue: boolean;
  announced_not_implemented: boolean;
  recent_followup: boolean;
  confirmed_speech_ids?: string[];
  policy_id: string;
  title: string;
  policy_major: string;
  policy_sub: string[];
  ministries: string[];
  keywords: string[];
  first_directive_date: string;
  latest_directive_date: string;
  policy_announced_date: string;
  legislation_bill: string;
  budget_status: string;
  enforcement_date: string;
  target_deadline: string;
  current_stage: string;
  verification_level: string;
  verification_reason: string;
  stages: TrackerStage[];
  elapsed_days_since_first_directive: number;
  days_to_policy_announcement: number | null;
  repeat_directive_count: number;
  has_explicit_deadline: boolean;
  related_speeches: RelatedSpeech[];
  related_followup_docs: FollowupDoc[];
  last_verified_date: string;
}

interface CoverageCounts {
  collected: number;
  usable: number;
  skipped: number;
}

export interface TrackerDataset {
  coverage: CoverageCounts & {
    from: string;
    to: string;
    description: string;
    by_ministry?: (CoverageCounts & { ministry: string; last_usable_published: string })[];
  };
  exclusion_reasons?: { reason: string; count: number }[];
  updated_at: string;
  methodology_note: string;
  summary: {
    total_tracked_policies: number;
    candidate_count: number;
    reviewed_count: number;
    review_outcomes: Record<string, number>;
    raw_directive_paragraphs: number;
    excluded_directive_paragraphs: number;
    total_directive_paragraphs_in_corpus: number;
    followup_confirmed_count: number;
    followup_unconfirmed_count: number;
    followup_status_counts?: Record<'direct' | 'action' | 'candidate' | 'none', number>;
    avg_days_to_followup_announcement: number;
    repeat_directive_policies_count: number;
    deadline_specified_policies_count: number;
    verified_official_links_count: number;
    candidate_links_count: number;
    stage_distribution: { stage: string; count: number; denominator: number }[];
    by_category: { category: string; count: number }[];
    by_ministry: { ministry: string; count: number }[];
  };
  policies: TrackedPolicy[];
}

export interface SignalCategoryMetric {
  category: string;
  count: number;
  share_pct: number;
  prev_count: number;
  prev_share_pct: number;
  delta_share_pct: number;
  directive_count: number;
  deadline_count: number;
  org_mention_count: number;
  avg_specificity: number;
  sample_doc?: { doc_id: string; title: string; speech_date: string };
}

export interface SignalPeriodData {
  key: string;
  label: string;
  start_date: string;
  end_date: string;
  prev_start_date: string;
  prev_end_date: string;
  total_documents: number;
  /** 중복 제거된 대통령 개별 발언 수 (발언 기준 재계산 이후) */
  total_segments?: number;
  total_news_only_segments?: number;
  total_directives: number;
  total_with_deadlines: number;
  total_with_orgs: number;
  total_with_numbers: number;
  categories: SignalCategoryMetric[];
  top_keywords: { keyword: string; count: number }[];
  emerging_keywords: {
    keyword: string;
    current_count: number;
    previous_count: number;
    is_brand_new: boolean;
    sample_doc_id: string;
    sample_title: string;
  }[];
}

export interface SignalDataset {
  updated_at: string;
  caution_note: string;
  periods: Record<string, SignalPeriodData>;
  monthly_series: {
    month: string;
    total_docs: number;
    directive_docs: number;
    counts: Record<string, number>;
    shares: Record<string, number>;
  }[];
  keyword_heatmap: {
    keyword: string;
    monthly: { month: string; count: number }[];
  }[];
  co_mention_network: {
    nodes: { id: string; name: string; count: number }[];
    edges: { source: string; target: string; weight: number }[];
  };
  peak_dates: {
    date: string;
    doc_count: number;
    directive_count: number;
    top_categories: string[];
    sample_title: string;
    sample_doc_id: string;
  }[];
  cabinet_meetings: {
    doc_id: string;
    date: string;
    title: string;
    speech_type: string;
    categories: string[];
    keywords: string[];
    directive_types: string[];
    mentioned_orgs: string[];
    quote: string;
  }[];
  directive_distribution: {
    type: string;
    count: number;
    sample_doc_id: string;
    sample_title: string;
    sample_date: string;
  }[];
  repeated_directives: {
    topic: string;
    category: string;
    mention_count: number;
    directive_count: number;
    key_message: string;
    sample_doc_id: string;
  }[];
}

export interface TimelineEvent {
  segment_id: string;
  paragraph_id: string;
  official: boolean;
  quotable?: boolean;
  doc_id: string;
  speech_date: string;
  title: string;
  event_name: string;
  speech_type: string;
  quote: string;
  keywords: string[];
  is_directive: boolean;
  directive_types: string[];
  mentioned_orgs: string[];
  mentioned_numbers: string[];
  deadlines: string[];
  url: string;
  source_org: string;
}

export interface TimelineDomain {
  group?: string;
  slug: string;
  name: string;
  majors: string[];
  total_speeches: number;
  directive_speeches: number;
  first_speech: {
    doc_id: string;
    speech_date: string;
    title: string;
    quote: string;
    url: string;
  } | null;
  key_instruments: string[];
  repeated_keywords: { keyword: string; count: number }[];
  monthly_frequency: { month: string; count: number }[];
  events: TimelineEvent[];
  related_policies: {
    policy_id: string;
    title: string;
    current_stage: string;
    first_directive_date: string;
    policy_announced_date: string;
    ministries: string[];
  }[];
  comparisons: {
    '30d_vs_prev'?: TimelineComparison;
    early_vs_recent: TimelineComparison;
    h1_vs_h2_2026: TimelineComparison;
  };
}

export interface TimelineComparison {
  label_a: string;
  label_b: string;
  count_a: number;
  count_b: number;
  directives_a: number;
  directives_b: number;
  top_keywords_a: string[];
  top_keywords_b: string[];
  sample_quote_a: string;
  sample_quote_b: string;
  sample_quotable_a?: boolean;
  sample_quotable_b?: boolean;
}

export interface TimelinesDataset {
  updated_at: string;
  domains: TimelineDomain[];
}

export interface OfficialStatIndicator {
  stat_id: string;
  category: string;
  policy_major: string;
  indicator_name: string;
  source_org: string;
  source_url: string;
  stat_code: string;
  cycle: string;
  unit: string;
  population: string;
  seasonal_adjustment: string;
  comparison_caution: string;
  official_series: { period: string; value: string; unit: string; item_name?: string }[];
  matched_presidential_statements: {
    doc_id: string;
    paragraph_id: string;
    speech_date: string;
    title: string;
    event_name: string;
    statement_text: string;
    extracted_numbers: string[];
    url: string;
    source_org: string;
  }[];
}

export interface StatsVerificationDataset {
  updated_at: string;
  verification_principle: string;
  indicators: OfficialStatIndicator[];
}

export interface EventBasedSummary {
  updated_at: string;
  method: string;
  counts: {
    raw_documents_total: number;
    corpus_paragraphs: number;
    documents_with_validated_remarks: number;
    validated_paragraphs: number;
    excluded_paragraphs: number;
    exclusion_breakdown: Record<string, number>;
    prevalidation_exclusions?: Record<string, number>;
    segments_total: number;
    segments_official: number;
    segments_news_only: number;
    segments_direct: number;
    official_coverage_pct: number;
    events_total: number;
    events_official: number;
    events_news_only: number;
    video_transcripts: number;
  };
  raw_by_source: { source: string; documents: number; latest: string }[];
  recent30: { from: string; to: string; documents_by_kind: Record<string, number>; segments_official: number; segments_news_only: number };
  by_month: { month: string; documents: number; news_documents: number; segments_official: number; segments_news_only: number }[];
  collection_log: Record<string, { last_run: string; last_success?: string; fetched: number; status: string; note: string; new?: number; total?: number }>;
  limitations: string[];
}

export interface DataTransparencyDataset {
  event_based?: EventBasedSummary;
  updated_at: string;
  generated_at?: string;
  source_reference_date?: string | null;
  collection_last_attempt_at?: string | null;
  collection_completed_at?: string | null;
  collection_status?: string;
  source_coverage?: { observed: number; expected: number };
  collection_run?: { mode?: string; url?: string | null; event?: string; schedule?: string | null; note?: string } | null;
  collection_period: {
    start_date: string;
    end_date: string;
    inauguration_filter_strict: boolean;
    pre_inauguration_included_count: number;
  };
  counts: {
    total_documents: number;
    total_presidential_paragraphs: number;
    total_direct_quote_paragraphs: number;
    total_directive_documents: number;
    total_directive_paragraphs: number;
    total_numeric_paragraphs: number;
    cross_agency_duplicates_merged: number;
    verified_urls_count: number;
    invalid_urls_count: number;
    policy_tracker_projects: number;
    policy_candidate_links: number;
    policy_verified_links: number;
    official_statistics_linked: number;
  };
  by_source: { source: string; count: number }[];
  by_month: { month: string; count: number }[];
  by_speech_type: { speech_type: string; count: number }[];
  by_category: { category: string; count: number }[];
  x_sync?: {
    checked_at: string; added: number; pending: number; status: string; warnings: string[]; published: number;
  };
  collection_logs: {
    source: string;
    status: string;
    observation?: string;
    protocol?: string;
    license?: string;
    last_run?: string | null;
    last_success?: string | null;
    note?: string;
    fetched?: number | null;
    added?: number | null;
  }[];
  limitations_and_exclusions: string[];
  algorithms_and_formulas: {
    name: string;
    formula: string;
    description: string;
  }[];
}

export type QuestionIntent =
  | 'policy_stance'      // 정책 입장 질문
  | 'recent_trend'       // 최근 동향 질문
  | 'temporal_compare'   // 과거 비교 질문
  | 'policy_directive'   // 정책 지시 질문
  | 'numeric_stat'       // 수치 질문
  | 'implementation'     // 이행 여부 질문
  | 'specific_agency'    // 특정 기관 질문
  | 'multi_policy';      // 복합 정책 질문

export interface StructuredAnswer {
  query: string;
  intent: QuestionIntent;
  intentLabel: string;
  matchedCategories: string[];
  expandedTerms: string[];
  isLowConfidence: boolean;
  confirmedMessages: {
    summary: string;
    citationId: string;
    docId: string;
    date: string;
    title: string;
    url: string;
  }[];
  coreQuotes: {
    paragraphId: string;
    docId: string;
    date: string;
    title: string;
    event: string;
    location: string;
    speechType: string;
    quote: string;
    url: string;
    sourceOrg: string;
    score: number;
    categories: string[];
    orgs: string[];
    numbers: string[];
    deadlines: string[];
  }[];
  temporalEvolution: {
    periodLabel: string;
    date: string;
    docId: string;
    title: string;
    excerpt: string;
    newKeywords: string[];
    url: string;
  }[];
  directives: {
    paragraphId: string;
    docId: string;
    date: string;
    title: string;
    directiveTypes: string[];
    orgs: string[];
    deadlines: string[];
    sentence: string;
    url: string;
  }[];
  followupPolicies: TrackedPolicy[];
  linkedStats: OfficialStatIndicator[];
  relatedQuestions: string[];
  allSources: {
    docId: string;
    date: string;
    title: string;
    event: string;
    speechType: string;
    sourceOrg: string;
    url: string;
  }[];
}
