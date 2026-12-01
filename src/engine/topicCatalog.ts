/**
 * 이재명GPT 3.0 주제 사전 및 입력 분류기
 *
 * - 초기 12대 핵심 주제를 정의하고, 유사 개념(예: 기본소득 vs 기본사회, 원전 vs 에너지 전반)의 범위를 명확히 구분한다.
 * - 등록되지 않은 자유 입력 주제도 동일한 구조로 동적 주제 정의를 생성할 수 있다.
 */
import { CONCEPTS, type Concept, type TermSpec } from './conceptLexicon';

export interface SubtopicFacet {
  id: string;
  label: string;
  terms: TermSpec[];
}

export interface TopicDefinition {
  slug: string;
  title: string;
  shortLabel: string;
  category: string;
  description: string;
  /** 주제 경계 및 구분 안내 (예: 기본소득 vs 기본사회) */
  scopeNote: string;
  aliases: string[];
  /** 실제 문장 일치 기준으로 이 주제에 속하는지 판별하는 핵심 표현 */
  terms: TermSpec[];
  /** 제외어 (오탐 방지) */
  exclude?: string[];
  /** 연계된 conceptLexicon 개념 ID (후속 질문 문맥·이행 추적 연계용) */
  conceptIds: string[];
  /** 세부 정책 축 (변화·일관성·사라진 말·온도차 분석에 활용) */
  subtopics: SubtopicFacet[];
  /** 연결된 정책 이행 추적 과제 ID (TRK-...) */
  trackerIds: string[];
  /** 기존 타임라인 슬러그 */
  timelineSlug?: string;
  /** 12대 초기 핵심 주제 여부 */
  featured?: boolean;
  /** 동적 자유 입력 주제 여부 */
  isCustom?: boolean;
}

export const CORE_TOPICS: TopicDefinition[] = [
  {
    slug: 'real-estate',
    title: '부동산 정책',
    shortLabel: '부동산',
    category: '경제·주거',
    description: '투기 억제, 주택 공급, 전월세 안정, 집값 변동 대응 등 부동산 관련 공개 발언 추적',
    scopeNote: '부동산·주택시장·집값·공급·세제·전월세 발언을 집계하며, 정책과 무관한 단순 일화나 농담은 제외합니다.',
    aliases: ['부동산', '부동산 정책', '집값', '주택', '주택시장', '주택 정책', '아파트', '전월세', '주거'],
    terms: [
      '부동산', '집값', '주택시장', '주택가격', '아파트값', '아파트 가격', '주택공급', '주택 공급',
      '공적주택', '공공주택', '공공임대', '임대주택', '매입임대', '전세', '월세', '전월세',
      '다주택', '양도세', '보유세', '종부세', '종합부동산세', '재건축', '재개발', '신도시', '택지',
      '주거사다리', '주거안전매트', '주거 안정', '주거안정', '투기공화국', ['주택', '공급'], ['주택', '폭락'], ['주택', '하락'],
    ],
    conceptIds: ['housing', 'housing_supply', 'speculation', 'rent', 'house_price_fall'],
    subtopics: [
      { id: 'supply', label: '주택 공급·공적주택', terms: ['공급', '공적주택', '공공주택', '공공임대', '임대주택', '매입임대', '인허가', '착공', '택지', '신도시', '재건축', '재개발', '24만'] },
      { id: 'speculation_tax', label: '투기 억제·세제', terms: ['투기', '다주택', '양도세', '보유세', '종부세', '종합부동산세', '불로소득', '부동산 공화국', '투기공화국'] },
      { id: 'price_drop', label: '집값 하락·급락 대응', terms: [['집값', '하락'], ['집값', '폭락'], ['집값', '떨어'], ['주택', '폭락'], ['주택', '하락'], ['주택', '떨어'], ['부동산', '떨어'], ['부동산', '하락'], '경착륙', '받쳐줘야'] },
      { id: 'rent_welfare', label: '전월세·주거 안정', terms: ['전세', '월세', '전월세', '임대차', '세입자', '주거사다리', '주거안전매트', '주거 안정', '주거안정'] },
      { id: 'loan_mgmt', label: '주택 금융·대출 관리', terms: ['대출', '주담대', '주택담보', 'DSR', '가계대출', '생산적 금융'] },
    ],
    trackerIds: ['TRK-2025-001'],
    timelineSlug: 'real-estate',
    featured: true,
  },
  {
    slug: 'basic-income',
    title: '기본소득',
    shortLabel: '기본소득',
    category: '복지·지역',
    description: '기본소득, 농어촌 기본소득, 햇빛·바람연금 등 소득 배당형 정책 발언 추적',
    scopeNote: '‘기본소득’ 및 ‘농어촌 기본소득·햇빛/바람연금’ 직접 발언만 집계합니다. 더 넓은 국정 철학인 ‘기본사회’와 구분해 분석합니다.',
    aliases: ['기본소득', '농어촌 기본소득', '햇빛연금', '바람연금'],
    terms: ['기본소득', '기본 소득', '농어촌 기본소득', '농어촌기본소득', '햇빛연금', '햇빛 연금', '바람연금', '바람 연금', '햇빛소득', '바람소득'],
    conceptIds: ['basic_society'],
    subtopics: [
      { id: 'rural_bi', label: '농어촌 기본소득', terms: ['농어촌 기본소득', '농어촌기본소득', ['농어촌', '기본소득'], ['농촌', '기본소득'], '시범'] },
      { id: 'energy_bi', label: '햇빛·바람연금(에너지 소득)', terms: ['햇빛연금', '햇빛 연금', '바람연금', '바람 연금', '햇빛소득', '바람소득', '태양광', '재생에너지'] },
      { id: 'general_bi', label: '기본소득 제도·재원', terms: ['기본소득', '기본 소득', '재원', '예산', '지역화폐'] },
    ],
    trackerIds: [],
    timelineSlug: 'basic-society',
    featured: true,
  },
  {
    slug: 'nuclear-power',
    title: '원자력 발전',
    shortLabel: '원자력 발전',
    category: '에너지·산업',
    description: '원전 활용, 신규 원전·계속운전, SMR(소형모듈원자로), 에너지 믹스 발언 추적',
    scopeNote: '‘원전·원자력·SMR·탈원전’ 관련 발언만 집계합니다. 태양광·풍력 중심의 ‘재생에너지’ 및 에너지 정책 전반과 구분해 분석합니다.',
    aliases: ['원자력 발전', '원전', '원자력', '원전 정책', 'SMR', '탈원전'],
    terms: ['원전', '원자력', 'SMR', '소형모듈원자로', '소형모듈', '탈원전', '원자력발전'],
    conceptIds: ['nuclear'],
    subtopics: [
      { id: 'energy_mix', label: '원전·재생에너지 믹스', terms: ['믹스', '에너지 믹스', '재생에너지', '기저전원', '전력 수요', 'AI'] },
      { id: 'smr_tech', label: 'SMR·원전 수출 및 기술', terms: ['SMR', '소형모듈', '수출', '협력', '기술', '체코'] },
      { id: 'safety_policy', label: '원전 안전·신규 건설/계속운전', terms: ['안전', '신규', '계속운전', '수명', '탈원전', '공론화', '부지'] },
    ],
    trackerIds: ['TRK-2026-018'],
    timelineSlug: 'nuclear',
    featured: true,
  },
  {
    slug: 'fiscal-policy',
    title: '재정정책',
    shortLabel: '재정정책',
    category: '경제·재정',
    description: '확장재정, 추경·예산안, 국가채무, 재정건전성, 세제 개편 발언 추적',
    scopeNote: '국가 재정·예산·추경·국가채무·조세 정책 발언을 집계합니다.',
    aliases: ['재정정책', '재정', '재정 정책', '예산', '추경', '국가채무', '나라 살림', '세제'],
    terms: ['재정', '예산', '추경', '추가경정예산', '국가채무', '나랏빚', '국채', '세수', '재정건전성', '확장재정', '적극재정', '나라 살림', '나라살림', '세제', '조세', '법인세', '소득세', '증세', '감세'],
    conceptIds: ['fiscal', 'tax'],
    subtopics: [
      { id: 'active_fiscal', label: '적극적 재정·추경', terms: ['확장재정', '적극재정', '추경', '추가경정예산', '마중물', '민생', '경기'] },
      { id: 'debt_soundness', label: '국가채무·재정건전성', terms: ['국가채무', '나랏빚', '국채', '재정건전성', '적자', '부채'] },
      { id: 'budget_alloc', label: '예산 편성·지출 구조조정', terms: ['예산', '예산안', '지출', '구조조정', '효율', '나라 살림', '나라살림'] },
      { id: 'tax_reform', label: '세수·조세 개편', terms: ['세수', '세제', '조세', '법인세', '소득세', '배당소득', '증세', '감세', '세금'] },
    ],
    trackerIds: ['TRK-2025-006'],
    timelineSlug: 'fiscal',
    featured: true,
  },
  {
    slug: 'us-relations',
    title: '한미 관계',
    shortLabel: '한미 관계',
    category: '외교·통상',
    description: '한미 동맹, 관세·통상 협상, 대미 투자, 정상외교 및 안보 협력 발언 추적',
    scopeNote: '미국·한미 동맹·관세 협상·대미 투자·주한미군 관련 발언을 집계합니다.',
    aliases: ['한미 관계', '한미관계', '미국', '한미', '한미 동맹', '관세 협상', '트럼프'],
    terms: ['한미', '미국', '트럼프', '주한미군', '대미', '워싱턴', '관세 협상', '관세협상', '상호관세', '대미 투자', '3500억', '3,500억'],
    conceptIds: ['us', 'tariff_talks'],
    subtopics: [
      { id: 'tariff_invest', label: '관세·대미 투자 협상', terms: ['관세', '통상', '협상', '대미 투자', '3500억', '3,500억', '상호관세', '투자'] },
      { id: 'alliance_sec', label: '한미 동맹·안보 협력', terms: ['동맹', '안보', '주한미군', '방위', '핵', '국방', '억지'] },
      { id: 'industry_coop', label: '조선·반도체·첨단산업 협력', terms: ['조선', '마스가', 'MASGA', '반도체', 'AI', '공급망', '첨단'] },
      { id: 'summit_diplomacy', label: '정상회담·실용외교', terms: ['정상회담', '정상', '트럼프', '실용외교', '국익', '워싱턴'] },
    ],
    trackerIds: ['TRK-2026-015'],
    timelineSlug: 'us-relations',
    featured: true,
  },
  {
    slug: 'capital-market',
    title: '자본시장',
    shortLabel: '자본시장',
    category: '경제·금융',
    description: '코스피 5000, 상법 개정, 기업지배구조 개선, 불공정거래 엄단 발언 추적',
    scopeNote: '주식시장·코스피·상법·주주 보호·불공정거래·밸류업 관련 발언을 집계합니다.',
    aliases: ['자본시장', '주식시장', '증시', '코스피', '코스피 5000', '상법 개정', '주주'],
    terms: ['자본시장', '주식시장', '증시', '코스피', 'KOSPI', '코스닥', '주주', '소액주주', '상법', '지배구조', '코리아 디스카운트', '코리아디스카운트', '코리아 프리미엄', '코리아프리미엄', '주가조작', '불공정거래', '배당', '밸류업', '물적분할', '투자자 보호'],
    conceptIds: ['capital_market', 'kospi'],
    subtopics: [
      { id: 'governance_law', label: '상법 개정·지배구조 개선', terms: ['상법', '지배구조', '주주', '소액주주', '물적분할', '이사회', '충실의무'] },
      { id: 'unfair_trade', label: '주가조작·불공정거래 엄단', terms: ['주가조작', '불공정거래', '원스트라이크', '처벌', '엄단', '교란'] },
      { id: 'kospi_value', label: '코스피 정상화·코리아 프리미엄', terms: ['코스피', 'KOSPI', '5000', '4000', '코리아 디스카운트', '코리아 프리미엄', '정상화', '배당', '밸류업'] },
    ],
    trackerIds: ['TRK-2025-002'],
    timelineSlug: 'capital-market',
    featured: true,
  },
  {
    slug: 'regional-balance',
    title: '지역 균형발전',
    shortLabel: '지역 균형발전',
    category: '지역·국토',
    description: '5극 3특, 수도권 일극 체제 해소, 지방소멸 대응, 공공기관 이전 발언 추적',
    scopeNote: '균형발전·5극 3특·수도권 집중 해소·지방소멸·행정수도·공공기관 이전 발언을 집계합니다.',
    aliases: ['지역 균형발전', '균형발전', '지역균형발전', '균형성장', '5극 3특', '지방소멸', '지방'],
    terms: ['균형발전', '균형성장', '5극3특', '5극 3특', '수도권 집중', '수도권집중', '수도권 일극', '지방소멸', '지방 소멸', '메가시티', '행정수도', '공공기관 이전', '지방 이전', '지역경제', '자치분권'],
    conceptIds: ['regional'],
    subtopics: [
      { id: 'five_poles', label: '5극 3특·초광역 메가시티', terms: ['5극3특', '5극 3특', '메가시티', '초광역', '특구', '기회발전특구'] },
      { id: 'capital_deconc', label: '수도권 집중 해소·행정수도', terms: ['수도권 집중', '수도권집중', '수도권 일극', '행정수도', '세종', '공공기관 이전', '지방 이전'] },
      { id: 'local_industry', label: '지방 산업·민간기업 유치 및 정주 지원', terms: ['기업', '일자리', '정주', '대학', '인재', '데이터센터', '전력', '지역경제'] },
      { id: 'extinction', label: '지방소멸·자치분권', terms: ['지방소멸', '지방 소멸', '자치분권', '분권', '재정', '농어촌'] },
    ],
    trackerIds: ['TRK-2025-014'],
    timelineSlug: 'regional-balance',
    featured: true,
  },
  {
    slug: 'semiconductor',
    title: '반도체',
    shortLabel: '반도체',
    category: '산업·기술',
    description: '반도체 클러스터, 첨단 메모리·파운드리, 전력·인프라·인재 지원 발언 추적',
    scopeNote: '반도체·HBM·파운드리·메모리·용인 클러스터 관련 발언을 집계합니다.',
    aliases: ['반도체', '반도체 산업', '반도체 클러스터', 'HBM', '파운드리'],
    terms: ['반도체', 'HBM', '파운드리', '메모리', '용인 클러스터', '용인클러스터'],
    conceptIds: ['semiconductor'],
    subtopics: [
      { id: 'cluster_infra', label: '클러스터·전력/용수 인프라', terms: ['클러스터', '용인', '전력', '송전', '용수', '인프라', '지방'] },
      { id: 'tech_supply', label: '첨단 기술·공급망·수출', terms: ['HBM', '파운드리', '메모리', '수출', '공급망', 'AI', '경쟁력'] },
      { id: 'support_policy', label: '세제·금융·규제 지원', terms: ['지원', '투자', '세제', '금융', '규제', '인재', '특별법'] },
    ],
    trackerIds: ['TRK-2025-004'],
    timelineSlug: 'semiconductor',
    featured: true,
  },
  {
    slug: 'renewable-energy',
    title: '재생에너지',
    shortLabel: '재생에너지',
    category: '에너지·환경',
    description: '태양광·풍력 확대, RE100, 에너지 고속도로, 주민 수익 공유 발언 추적',
    scopeNote: '재생에너지·태양광·풍력·RE100·에너지 고속도로 발언을 집계하며, 원전 발언과 구분합니다.',
    aliases: ['재생에너지', '신재생에너지', '태양광', '풍력', 'RE100', '에너지 고속도로'],
    terms: ['재생에너지', '재생 에너지', '신재생에너지', '태양광', '풍력', '에너지고속도로', '에너지 고속도로', 'RE100', '햇빛연금', '바람연금'],
    conceptIds: ['renewable'],
    subtopics: [
      { id: 'energy_highway', label: '에너지 고속도로·전력망 연계', terms: ['에너지고속도로', '에너지 고속도로', '전력망', '송전', '호남', '계통'] },
      { id: 're100_ind', label: 'RE100·산업 경쟁력', terms: ['RE100', '수출', '기업', '산단', '산업단지', 'AI', '데이터센터'] },
      { id: 'solar_wind_share', label: '태양광·풍력 및 주민 이익공유', terms: ['태양광', '풍력', '햇빛', '바람연금', '햇빛연금', '주민', '소득'] },
    ],
    trackerIds: ['TRK-2026-018'],
    timelineSlug: 'renewable',
    featured: true,
  },
  {
    slug: 'prosecution-reform',
    title: '검찰 개혁',
    shortLabel: '검찰 개혁',
    category: '행정·사법',
    description: '수사·기소 분리, 공소청·중수청, 기소권 남용 방지 등 검찰 개혁 발언 추적',
    scopeNote: '검찰·수사기소 분리·공소청·중대범죄수사청·기소권 관련 발언을 집계합니다.',
    aliases: ['검찰 개혁', '검찰개혁', '검찰', '수사기소 분리', '공소청', '중수청'],
    terms: ['검찰', '수사기소', '수사·기소', '공소청', '중대범죄수사청', '중수청', '기소권', '조작기소', '증거조작'],
    conceptIds: ['prosecution'],
    subtopics: [
      { id: 'split_power', label: '수사·기소 분리 및 기관 재편', terms: ['수사기소', '수사·기소', '공소청', '중수청', '중대범죄수사청', '분리'] },
      { id: 'abuse_check', label: '기소권 남용·조작 수사 통제', terms: ['기소권', '조작기소', '증거조작', '남용', '통제', '인권'] },
      { id: 'system_reform', label: '형사사법 체계·입법 절차', terms: ['개혁', '입법', '법안', '국민', '신뢰', '공정'] },
    ],
    trackerIds: [],
    timelineSlug: 'prosecution',
    featured: true,
  },
  {
    slug: 'household-debt',
    title: '가계부채',
    shortLabel: '가계부채',
    category: '경제·금융',
    description: '가계부채 관리, 취약차주 채무조정, 배드뱅크·신용회복, 고금리 부담 완화 발언 추적',
    scopeNote: '가계부채·가계대출·채무조정·연체 회복·서민금융 부담 완화 발언을 집계합니다.',
    aliases: ['가계부채', '가계대출', '가계빚', '채무조정', '신용회복', '배드뱅크'],
    terms: ['가계부채', '가계대출', '가계 부채', '가계빚', '가계신용', 'DSR', '다중채무', '채무조정', '채무 조정', '배드뱅크', '신용회복', '신용사면', '연체', '탕감', '서민금융', '취약차주', '빚을 다 갚', '빚 때문'],
    conceptIds: ['household_debt', 'debt_relief', 'inclusive_finance'],
    subtopics: [
      { id: 'debt_mgmt', label: '가계부채 총량·대출 관리', terms: ['가계부채', '가계대출', '가계 부채', 'DSR', '부동산', '대출'] },
      { id: 'debt_relief', label: '채무조정·배드뱅크·연체 회복', terms: ['채무조정', '채무 조정', '배드뱅크', '신용회복', '신용사면', '연체', '탕감', '빚'] },
      { id: 'inclusive_fin', label: '서민금융·자살예방 연계', terms: ['서민금융', '포용금융', '취약차주', '자살', '상담', '불법사금융', '고금리'] },
    ],
    trackerIds: ['TRK-2025-003'],
    timelineSlug: 'household-debt',
    featured: true,
  },
  {
    slug: 'labor-policy',
    title: '노동 정책',
    shortLabel: '노동 정책',
    category: '사회·노동',
    description: '산업재해 근절, 임금체불, 노동시간·4.5일제, 노사관계 및 일자리 발언 추적',
    scopeNote: '노동·산업재해·임금체불·근로시간·노조·고용 관련 발언을 집계합니다.',
    aliases: ['노동 정책', '노동정책', '노동', '산업재해', '산재', '임금체불', '일자리', '노란봉투법', '최저임금'],
    terms: ['노동', '노조', '노란봉투', '근로시간', '4.5일', '최저임금', '비정규직', '노사', '노동절', '근로자', '노동자', '산재', '산업재해', '중대재해', '임금체불', '체불', '일터'],
    conceptIds: ['labor', 'industrial_accident', 'wage_arrears', 'jobs'],
    subtopics: [
      { id: 'safety_acc', label: '산업재해·중대재해 예방', terms: ['산재', '산업재해', '중대재해', '사망사고', '일터', '안전', '근로감독'] },
      { id: 'wages_rights', label: '임금체불·노동권·노동절', terms: ['임금체불', '체불', '노동절', '노란봉투', '비정규직', '최저임금', '노조', '노사'] },
      { id: 'work_hours_jobs', label: '노동시간·고용·청년 일자리', terms: ['근로시간', '4.5일', '일자리', '고용', '취업', '청년'] },
    ],
    trackerIds: ['TRK-2025-007', 'TRK-2026-009'],
    timelineSlug: 'labor',
    featured: true,
  },
];

export const CORE_TOPIC_BY_SLUG: Record<string, TopicDefinition> = Object.fromEntries(
  CORE_TOPICS.map((t) => [t.slug, t])
);

/**
 * 등록된 12대 핵심 주제, conceptLexicon 등록 개념, 또는 사용자 자유 입력에서 TopicDefinition을 찾거나 생성한다.
 */
export function resolveTopicDefinition(slugOrQuery: string): TopicDefinition {
  const raw = decodeURIComponent(slugOrQuery || '').trim();
  const normalized = raw.replace(/\s+/g, ' ');
  const compact = normalized.replace(/\s/g, '').toLowerCase();

  // 1) 12대 핵심 주제 슬러그 또는 별칭 정확 일치
  if (CORE_TOPIC_BY_SLUG[normalized]) return CORE_TOPIC_BY_SLUG[normalized];
  const byCore = CORE_TOPICS.find(
    (t) =>
      t.slug === compact ||
      t.title.replace(/\s/g, '').toLowerCase() === compact ||
      t.shortLabel.replace(/\s/g, '').toLowerCase() === compact ||
      t.aliases.some((a) => a.replace(/\s/g, '').toLowerCase() === compact)
  );
  if (byCore) return byCore;

  // 2) conceptLexicon 개념 ID 또는 라벨 일치 (예: '기본사회', 'AI 산업', '환율', '저출생' 등)
  const byConcept: Concept | undefined = CONCEPTS.find(
    (c) =>
      c.id === normalized ||
      c.id.replace(/_/g, '-') === compact ||
      c.label.replace(/\s/g, '').toLowerCase() === compact ||
      (normalized.length >= 2 && new RegExp(`^(?:${c.triggers.source})$`, c.triggers.flags.replace('g', '')).test(normalized))
  );
  if (byConcept) {
    return {
      slug: byConcept.id.replace(/_/g, '-'),
      title: byConcept.label,
      shortLabel: byConcept.label,
      category: byConcept.category,
      description: `${byConcept.label} 관련 대통령 공개 발언의 시간순 흐름과 일관성·변화 추적`,
      scopeNote: `‘${byConcept.label}’ 관련 핵심 표현이 실제 확인되는 대통령 발언만 집계합니다.`,
      aliases: [byConcept.label],
      terms: byConcept.core,
      exclude: byConcept.exclude,
      conceptIds: [byConcept.id],
      subtopics: (byConcept.facets || []).map((f, idx) => ({
        id: `facet-${idx + 1}`,
        label: f.label,
        terms: f.terms,
      })),
      trackerIds: byConcept.tracker || [],
      timelineSlug: byConcept.timelineSlug,
      featured: false,
      isCustom: false,
    };
  }

  // 3) 사용자가 자유롭게 입력한 새 주제
  const cleanTitle = normalized.replace(/[?？!]+$/, '').trim() || '주제';
  const words = cleanTitle
    .split(/\s+/)
    .map((w) => w.replace(/(에|의|을|를|은|는|이|가|과|와|도|만|로|으로)$/, ''))
    .filter((w) => w.length >= 2);
  const terms: TermSpec[] = words.length > 1 ? [cleanTitle, words] : [cleanTitle];
  return {
    slug: encodeURIComponent(cleanTitle),
    title: cleanTitle,
    shortLabel: cleanTitle,
    category: '사용자 탐색 주제',
    description: `‘${cleanTitle}’ 관련 공개 발언 기록과 변화·일관성 분석`,
    scopeNote: `자유 입력 주제 ‘${cleanTitle}’의 표현이 실제 문장에 포함된 발언을 기준으로 분석합니다.`,
    aliases: [cleanTitle],
    terms,
    conceptIds: [],
    subtopics: [],
    trackerIds: [],
    featured: false,
    isCustom: true,
  };
}

/**
 * 메인 검색창 입력이 '주제 탐색'인지 '자연어 질문'인지 판별한다.
 * - 등록된 주제(12대 핵심 주제 또는 개념 사전)와 일치하거나 짧은 주제어이면 주제 분석 페이지로 이동한다.
 * - 의문문·명령문·복합 비교 질문이면 기존 대화형 질문(ASK)으로 처리한다.
 */
const QUESTION_PATTERN =
  /[?？]|(했나요|인가요|일까요|하나요|있나요|없나요|됐나요|되었나요|보나요|말했|뭐라고|무엇|어떻게|어디|언제|얼마|왜|달라졌|바뀌었|시행됐|이행됐|비교해|보여줘|알려줘|정리해|요약해|분석해|설명해|찾아줘|세\s*줄|표로|빈도는|많이\s*언급|가장\s*많|주간\s*브리핑|함께\s*언급|중\s*더)/;

export function classifyMainInput(raw: string): { mode: 'topic'; topic: TopicDefinition } | { mode: 'ask'; query: string } {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return { mode: 'ask', query: '' };

  // 1) 질문/명령 어미가 명확하면 자연어 질문 모드
  if (QUESTION_PATTERN.test(trimmed)) {
    return { mode: 'ask', query: trimmed };
  }

  // 2) 등록된 12대 핵심 주제 또는 개념 사전 라벨과 정확히 일치하면 무조건 주제 분석 페이지
  const compact = trimmed.replace(/\s/g, '').toLowerCase();
  const coreHit = CORE_TOPICS.find(
    (t) =>
      t.slug === compact ||
      t.title.replace(/\s/g, '').toLowerCase() === compact ||
      t.shortLabel.replace(/\s/g, '').toLowerCase() === compact ||
      t.aliases.some((a) => a.replace(/\s/g, '').toLowerCase() === compact)
  );
  if (coreHit) return { mode: 'topic', topic: coreHit };

  const conceptHit = CONCEPTS.find(
    (c) =>
      c.label.replace(/\s/g, '').toLowerCase() === compact ||
      new RegExp(`^(?:${c.triggers.source})$`, c.triggers.flags.replace('g', '')).test(trimmed)
  );
  if (conceptHit) return { mode: 'topic', topic: resolveTopicDefinition(conceptHit.id) };

  // 3) 짧은 명사구(최대 3어절, 18자 이하)는 자유 입력 주제로 분석 페이지 자동 생성
  const words = trimmed.split(/\s+/);
  if (words.length <= 3 && trimmed.length <= 18) {
    return { mode: 'topic', topic: resolveTopicDefinition(trimmed) };
  }

  return { mode: 'ask', query: trimmed };
}

/**
 * 메인 화면 롤링 추천 주제 목록 (짧은 주제어 + 탐색 안내)
 */
export const ROLLING_TOPICS: { slug: string; label: string; prompt: string }[] = [
  { slug: 'real-estate', label: '부동산', prompt: '부동산 — 투기 억제부터 공급·가격 변동 대응까지' },
  { slug: 'basic-income', label: '기본소득', prompt: '기본소득 — 농어촌 기본소득·에너지 소득 발언 추적' },
  { slug: 'nuclear-power', label: '원자력 발전', prompt: '원자력 발전 — 원전·SMR과 에너지 믹스 발언 변화' },
  { slug: 'fiscal-policy', label: '재정정책', prompt: '재정정책 — 적극 재정과 국가채무·예산 기조' },
  { slug: 'us-relations', label: '한미 관계', prompt: '한미 관계 — 동맹·관세 협상·대미 투자 발언' },
  { slug: 'capital-market', label: '자본시장', prompt: '자본시장 — 코스피 정상화·상법 개정·주주 보호' },
  { slug: 'regional-balance', label: '지역 균형발전', prompt: '지역 균형발전 — 5극 3특·수도권 집중 해소' },
  { slug: 'semiconductor', label: '반도체', prompt: '반도체 — 클러스터·전력 인프라·첨단 산업 지원' },
  { slug: 'renewable-energy', label: '재생에너지', prompt: '재생에너지 — 태양광·풍력·에너지 고속도로' },
  { slug: 'prosecution-reform', label: '검찰 개혁', prompt: '검찰 개혁 — 수사·기소 분리와 제도 개편' },
  { slug: 'household-debt', label: '가계부채', prompt: '가계부채 — 대출 관리·채무조정·서민금융' },
  { slug: 'labor-policy', label: '노동 정책', prompt: '노동 정책 — 산업재해 예방·임금체불·노동시간' },
];
