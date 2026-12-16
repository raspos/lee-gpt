/**
 * 이재명GPT 3.0 주제 사전 및 입력 분류기
 *
 * - 초기 12대 핵심 주제를 정의하고, 유사 개념(예: 기본소득 vs 기본사회, 원전 vs 에너지 전반)의 범위를 명확히 구분한다.
 * - 기존 검색 엔진(`CONCEPTS`, `advancedAnswer`, `tools`)과 동일한 집계 기준(`countConceptIds`)을 연결해 건수 일관성을 보장한다.
 * - `stances` (`StanceProposition[]`)를 통해 단순 단어 반복이 아니라 정책 대상+수단/목표+방향성 기준의 일관성을 검증한다.
 */
import { CONCEPTS, type Concept, type TermSpec } from './conceptLexicon';

export interface SubtopicFacet {
  id: string;
  label: string;
  terms: TermSpec[];
}

export interface StanceProposition {
  id: string;
  label: string;
  targetTerms: TermSpec[];
  stanceTerms: TermSpec[];
  forbidTerms?: string[];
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
  /** 기존 검색/월별 빈도 엔진(tools/advancedAnswer)과 동일한 집계 기준 CONCEPT ID */
  countConceptIds?: string[];
  /** 세부 정책 축 (변화·일관성·언급 빈도 변화·온도차 분석에 활용) */
  subtopics: SubtopicFacet[];
  /** 대상+수단+방향이 결합된 정책 입장 명제 (단순 키워드 반복과 구분) */
  stances?: StanceProposition[];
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
    description: '투기 억제, 공적주택 공급, 전월세 안정, 집값 변동 대응 등 부동산 발언 추적',
    scopeNote: '기존 검색 엔진과 동일한 기준(부동산·집값·주택시장·주택가격·아파트·주거·주택)으로 중복 제거한 전체 발언 수입니다.',
    aliases: ['부동산', '부동산 정책', '집값', '주택', '주택시장', '주택 정책', '아파트', '전월세', '주거'],
    terms: ['부동산', '집값', '주택가격', '주택시장', '아파트', '주거', '주택'],
    exclude: ['한·베트남', '베트남과', '메콩'],
    conceptIds: ['housing', 'housing_supply', 'speculation', 'rent', 'house_price_fall'],
    countConceptIds: ['housing'],
    subtopics: [
      { id: 'pf_construction', label: '부동산 PF·건설경기 관리', terms: ['부동산 PF', 'PF 시장', 'PF', '건설 경기', '건설경기'] },
      {
        id: 'supply',
        label: '주택 공급·공적주택',
        terms: [
          '주택공급', ['주택', '공급'], ['아파트', '공급'], ['부동산', '공급'],
          '공적주택', '공공주택', '공공임대', '임대주택', '매입임대', '3기 신도시',
          ['주택', '인허가'], ['주택', '착공'], '보편형 공적임대주택', '청년 공적임대주택',
        ],
      },
      { id: 'speculation_tax', label: '투기 억제·세제', terms: ['투기', '다주택', '양도세', '보유세', '종부세', '종합부동산세', '불로소득', '부동산 공화국', '투기공화국'] },
      {
        id: 'price_drop',
        label: '집값 하락·급락 대응',
        terms: [['집값', '하락'], ['집값', '폭락'], ['집값', '떨어'], ['주택', '폭락'], ['주택', '하락'], ['주택', '떨어'], ['부동산', '떨어'], ['부동산', '하락'], '경착륙', '받쳐줘야'],
      },
      { id: 'rent_welfare', label: '전월세·주거 안정', terms: ['전세', '전셋값', '전세대출', '전세사기', '월세', '전월세', '임대차', '세입자', '주거사다리', '주거안전매트', '주거 안정', '주거안정'] },
      { id: 'loan_mgmt', label: '주택 금융·대출 관리', terms: ['대출', '주담대', '주택담보', 'DSR', '가계대출', '생산적 금융'] },
    ],
    stances: [
      {
        id: 'anti_speculation',
        label: '비거주 다주택·투기 수요 억제',
        targetTerms: ['투기', '다주택', '불로소득', '투기공화국', '부동산투기', '부동산 투기', '부동산 공화국'],
        stanceTerms: ['억제', '부담', '규제', '특혜', '손실', '탈출', '정상화', '강화', '회수', '책임'],
        forbidTerms: ['주장합니다', '부동산 PF'],
      },
      {
        id: 'public_supply',
        label: '공적주택·실수요 주택 공급 확대',
        targetTerms: ['주택공급', ['주택', '공급'], '공적주택', '공공주택', '공적임대', '공공임대', '3기 신도시'],
        stanceTerms: ['확대', '늘리', '늘릴', '착공', '속도', '해법', '안정', '공급할', '공급해', '대책', '도울'],
        forbidTerms: ['부동산 PF', '유동성을 공급', '투기의 진원지', '주장합니다', '베트남'],
      },
      {
        id: 'crash_buffer',
        label: '집값 급락 시 공공 매입 완충 대비',
        targetTerms: [['집값', '폭락'], ['주택가격', '폭락'], ['가격', '떨어지'], ['가격이', '떨어지']],
        stanceTerms: ['매입', '받쳐줘야', '사야', '준비'],
        forbidTerms: ['주장합니다'],
      },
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
    scopeNote: '‘기본소득’ 및 ‘농어촌 기본소득·햇빛/바람연금’ 직접 발언만 집계하며, 더 넓은 국정 철학인 ‘기본사회’와 구분해 분석합니다.',
    aliases: ['기본소득', '농어촌 기본소득', '햇빛연금', '바람연금'],
    terms: ['기본소득', '기본 소득', '농어촌 기본소득', '농어촌기본소득', '햇빛연금', '햇빛 연금', '바람연금', '바람 연금', '햇빛소득', '바람소득'],
    conceptIds: ['basic_society'],
    countConceptIds: [],
    subtopics: [
      { id: 'rural_bi', label: '농어촌 기본소득', terms: ['농어촌 기본소득', '농어촌기본소득', ['농어촌', '기본소득'], ['농촌', '기본소득'], '시범'] },
      { id: 'energy_bi', label: '햇빛·바람연금(에너지 소득)', terms: ['햇빛연금', '햇빛 연금', '바람연금', '바람 연금', '햇빛소득', '바람소득', '태양광', '재생에너지'] },
      { id: 'general_bi', label: '기본소득 제도·재원', terms: ['기본소득', '기본 소득', '재원', '예산', '지역화폐'] },
    ],
    stances: [
      {
        id: 'rural_pilot',
        label: '농어촌·소멸위기 지역 기본소득 시범 추진',
        targetTerms: ['농어촌 기본소득', '농어촌기본소득', '기본소득'],
        stanceTerms: ['시범', '도입', '확대', '지급', '추진', '예산', '활성화'],
        forbidTerms: ['주장합니다'],
      },
      {
        id: 'energy_dividend',
        label: '재생에너지 수익의 지역 주민 소득 환원',
        targetTerms: ['햇빛연금', '바람연금', '햇빛소득', '바람소득'],
        stanceTerms: ['주민', '배분', '소득', '공유', '지원', '지급'],
      },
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
    description: '원전 활용, 신규 원전·계속운전, SMR(소형모듈원자로), 원전 수출 발언 추적',
    scopeNote: '‘원전·원자력·SMR·탈원전’ 관련 발언만 집계하며, 태양광·풍력 중심의 ‘재생에너지’ 및 에너지 전반과 구분합니다.',
    aliases: ['원자력 발전', '원전', '원자력', '원전 정책', 'SMR', '탈원전'],
    terms: ['원전', '원자력', 'SMR', '소형모듈원자로', '탈원전'],
    conceptIds: ['nuclear'],
    countConceptIds: ['nuclear'],
    subtopics: [
      { id: 'energy_mix', label: '국내 원전·에너지 믹스', terms: ['믹스', '에너지 믹스', '기저전원', '전력 수요', 'AI', '재생에너지', '신규', '계속운전'] },
      { id: 'smr_tech', label: 'SMR·원전 안전·기술', terms: ['SMR', '소형모듈', '안전', '기술', '탈원전', '공론화'] },
      { id: 'nuclear_export', label: '원전 수출·국제 협력', terms: ['수출', '협력', '베트남', '체코', '아랍에미리트', 'UAE', '정상'] },
    ],
    stances: [
      {
        id: 'pragmatic_mix',
        label: '안전성 전제 실용적 원전·SMR 활용 및 협력',
        targetTerms: ['원전', '원자력', 'SMR', '소형모듈원자로'],
        stanceTerms: ['협력', '안전', '기술', '활용', '믹스', '전력', '수출', '지원'],
      },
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
    description: '적극재정, 추경·예산안, 소비쿠폰, 국가채무 및 지출 구조조정 발언 추적',
    scopeNote: '기존 검색 엔진의 재정·예산 분류 기준으로 중복 제거한 전체 발언 수입니다.',
    aliases: ['재정정책', '재정', '재정 정책', '예산', '추경', '국가채무', '나라 살림', '세제'],
    terms: ['재정', '예산', '추경', '추가경정예산', '국가채무', '나랏빚', '국채', '세수', '재정건전성', '확장재정', '적극재정', '나라 살림', '나라살림'],
    conceptIds: ['fiscal', 'tax'],
    countConceptIds: ['fiscal'],
    subtopics: [
      { id: 'stimulus_coupon', label: '민생회복 소비쿠폰·추경', terms: ['추경', '추가경정예산', '소비쿠폰', '소비 쿠폰', '경기 회복', '마중물'] },
      { id: 'debt_soundness', label: '국가채무·재정건전성', terms: ['국가채무', '나랏빚', '국채', '재정건전성', '적자', '건전'] },
      { id: 'budget_alloc', label: '예산 편성·지출 구조조정', terms: ['예산', '예산안', '지출', '구조조정', '효율', '나라 살림', '나라살림'] },
      { id: 'active_fiscal', label: '적극적 재정 역할', terms: ['확장재정', '적극재정', '투자', '민생', '역할'] },
    ],
    stances: [
      {
        id: 'active_stimulus',
        label: '민생·성장 마중물로서 적극적 재정 역할',
        targetTerms: ['재정', '추경', '예산'],
        stanceTerms: ['마중물', '회복', '투자', '적극', '민생', '뒷받침', '성장'],
      },
      {
        id: 'spending_efficiency',
        label: '불요불급한 지출 구조조정과 재정 여력 관리',
        targetTerms: ['재정', '예산', '지출', '국가채무'],
        stanceTerms: ['구조조정', '효율', '건전성', '여력', '절감', '점검'],
      },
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
    scopeNote: '기존 검색 엔진의 한미 관계 분류 기준으로 중복 제거한 전체 발언 수입니다.',
    aliases: ['한미 관계', '한미관계', '미국', '한미', '한미 동맹', '관세 협상', '트럼프'],
    terms: ['한미', '미국', '트럼프', '주한미군', '대미', '워싱턴'],
    conceptIds: ['us', 'tariff_talks'],
    countConceptIds: ['us'],
    subtopics: [
      { id: 'tariff_invest', label: '관세·대미 투자 협상', terms: ['관세', '통상', '협상', '대미 투자', '3500억', '3,500억', '상호관세'] },
      { id: 'alliance_sec', label: '한미 동맹·안보 협력', terms: ['동맹', '안보', '주한미군', '방위', '국방', '억지'] },
      { id: 'industry_coop', label: '조선·반도체·첨단산업 협력', terms: ['조선', '마스가', 'MASGA', '반도체', 'AI', '공급망'] },
      { id: 'summit_diplomacy', label: '정상회담·실용외교', terms: ['정상회담', '정상', '트럼프', '실용외교', '국익', '워싱턴'] },
    ],
    stances: [
      {
        id: 'pragmatic_alliance',
        label: '국익 중심의 한미 동맹 및 통상·산업 협력 병행',
        targetTerms: ['한미', '미국', '동맹', '관세'],
        stanceTerms: ['국익', '협력', '동맹', '협상', '실용', '합의', '안보'],
      },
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
    description: '상법 개정, 주주 보호, 불공정거래 엄단 및 코리아 프리미엄 전환 발언 추적',
    scopeNote: '기존 검색 엔진의 자본시장 개혁 분류 기준으로 중복 제거한 전체 발언 수입니다.',
    aliases: ['자본시장', '주식시장', '증시', '코스피', '코스피 5000', '상법 개정', '주주'],
    terms: ['자본시장', '주식시장', '증시', '주주', '상법', '지배구조', '코리아 디스카운트', '코리아 프리미엄', '주가조작', '불공정거래', '배당', '밸류업', '물적분할', '소액주주', '투자자 보호'],
    conceptIds: ['capital_market', 'kospi'],
    countConceptIds: ['capital_market'],
    subtopics: [
      { id: 'governance_law', label: '상법 개정·지배구조 개선', terms: ['상법', '지배구조', '주주', '소액주주', '물적분할', '이사회'] },
      { id: 'unfair_trade', label: '주가조작·불공정거래 엄단', terms: ['주가조작', '불공정거래', '원스트라이크', '처벌', '엄단', '교란'] },
      { id: 'kospi_value', label: '증시 정상화·코리아 프리미엄', terms: ['코스피', '코리아 디스카운트', '코리아 프리미엄', '정상화', '배당', '밸류업', '주식시장', '증시'] },
    ],
    stances: [
      {
        id: 'shareholder_protection',
        label: '주주 중심 지배구조 개선과 일반 투자자 보호',
        targetTerms: ['주주', '소액주주', '상법', '지배구조', '물적분할'],
        stanceTerms: ['보호', '개선', '개정', '중심', '강화', '환원', '배당'],
        forbidTerms: ['주장합니다'],
      },
      {
        id: 'market_discipline',
        label: '주가조작·불공정거래 무관용 엄단',
        targetTerms: ['주가조작', '불공정거래', '시장 교란'],
        stanceTerms: ['엄단', '처벌', '원스트라이크', '근절', '추방', '회복', '신뢰'],
      },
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
    scopeNote: '기존 검색 엔진의 지역 균형발전 분류 기준으로 중복 제거한 전체 발언 수입니다.',
    aliases: ['지역 균형발전', '균형발전', '지역균형발전', '균형성장', '5극 3특', '지방소멸', '지방'],
    terms: ['균형발전', '균형성장', '5극3특', '5극 3특', '수도권 집중', '수도권 일극', '지방소멸', '메가시티', '행정수도', '공공기관 이전', '지방 이전', '지역경제', '지방'],
    conceptIds: ['regional'],
    countConceptIds: ['regional'],
    subtopics: [
      { id: 'five_poles', label: '5극 3특·초광역 메가시티', terms: ['5극3특', '5극 3특', '메가시티', '초광역', '특구', '기회발전특구'] },
      { id: 'capital_deconc', label: '수도권 집중 해소·행정수도', terms: ['수도권 집중', '수도권집중', '수도권 일극', '행정수도', '세종', '공공기관 이전', '지방 이전'] },
      { id: 'local_industry', label: '지방 산업·기업 유치 및 정주 지원', terms: ['기업', '일자리', '정주', '대학', '인재', '데이터센터', '전력', '지역경제'] },
      { id: 'extinction', label: '지방소멸·자치분권', terms: ['지방소멸', '지방 소멸', '자치분권', '분권', '농어촌'] },
    ],
    stances: [
      {
        id: 'multipolar_shift',
        label: '수도권 일극 극복 및 5극 3특 다극 체제 전환',
        targetTerms: ['균형발전', '균형성장', '5극 3특', '5극3특', '수도권'],
        stanceTerms: ['완화', '해소', '전환', '주도', '육성', '이전', '지원'],
      },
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
    scopeNote: '기존 검색 엔진의 반도체 산업 분류 기준으로 중복 제거한 전체 발언 수입니다.',
    aliases: ['반도체', '반도체 산업', '반도체 클러스터', 'HBM', '파운드리'],
    terms: ['반도체', 'HBM', '파운드리', '메모리', '팹'],
    conceptIds: ['semiconductor'],
    countConceptIds: ['semiconductor'],
    subtopics: [
      { id: 'cluster_infra', label: '클러스터·전력/용수 인프라', terms: ['클러스터', '용인', '전력', '송전', '용수', '인프라', '지방'] },
      { id: 'tech_supply', label: '첨단 기술·공급망·수출', terms: ['HBM', '파운드리', '메모리', '수출', '공급망', 'AI', '경쟁력'] },
      { id: 'support_policy', label: '세제·금융·규제 지원', terms: ['지원', '투자', '세제', '금융', '규제', '인재', '특별법'] },
    ],
    stances: [
      {
        id: 'semi_infra',
        label: '첨단 반도체 경쟁력 확보와 전력·인재 인프라 확충',
        targetTerms: ['반도체', '클러스터', 'HBM'],
        stanceTerms: ['경쟁력', '투자', '지원', '인프라', '전력', '인재', '공급망', '확충'],
      },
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
    scopeNote: '기존 검색 엔진의 재생에너지 분류 기준으로 집계하며 원전 발언과 구분합니다.',
    aliases: ['재생에너지', '신재생에너지', '태양광', '풍력', 'RE100', '에너지 고속도로'],
    terms: ['재생에너지', '태양광', '풍력', '에너지고속도로', '에너지 고속도로', 'RE100', '햇빛', '바람연금', '햇빛연금'],
    conceptIds: ['renewable'],
    countConceptIds: ['renewable'],
    subtopics: [
      { id: 'energy_highway', label: '에너지 고속도로·전력망 연계', terms: ['에너지고속도로', '에너지 고속도로', '전력망', '송전', '호남', '계통'] },
      { id: 're100_ind', label: 'RE100·산업 경쟁력', terms: ['RE100', '수출', '기업', '산단', '산업단지', 'AI', '데이터센터'] },
      { id: 'solar_wind_share', label: '태양광·풍력 및 주민 이익공유', terms: ['태양광', '풍력', '햇빛', '바람연금', '햇빛연금', '주민', '소득'] },
    ],
    stances: [
      {
        id: 'grid_and_re100',
        label: '에너지 고속도로 구축을 통한 RE100·재생에너지 확대',
        targetTerms: ['재생에너지', 'RE100', '에너지 고속도로', '에너지고속도로', '태양광', '풍력'],
        stanceTerms: ['확대', '구축', '전환', '연결', '산단', '지원', '공유'],
      },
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
    scopeNote: '기존 검색 엔진의 검찰 개혁 분류 기준으로 중복 제거한 전체 발언 수입니다.',
    aliases: ['검찰 개혁', '검찰개혁', '검찰', '수사기소 분리', '공소청', '중수청'],
    terms: ['검찰', '수사기소', '공소청', '중대범죄수사청', '중수청', '기소권', '조작기소', '증거조작'],
    conceptIds: ['prosecution'],
    countConceptIds: ['prosecution'],
    subtopics: [
      { id: 'split_power', label: '수사·기소 분리 및 기관 재편', terms: ['수사기소', '수사·기소', '공소청', '중수청', '중대범죄수사청', '분리'] },
      { id: 'abuse_check', label: '기소권 남용·조작 수사 통제', terms: ['기소권', '조작기소', '증거조작', '남용', '통제', '인권'] },
      { id: 'system_reform', label: '형사사법 체계·제도 정착', terms: ['개혁', '입법', '법안', '국민', '신뢰', '공정'] },
    ],
    stances: [
      {
        id: 'split_prosecution',
        label: '수사·기소 분리 및 기소권 남용 통제',
        targetTerms: ['검찰', '수사', '기소', '기소권', '공소청', '중수청'],
        stanceTerms: ['분리', '개혁', '남용', '통제', '인권', '국민', '견제'],
      },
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
    description: '가계부채 관리, 취약차주 채무조정, 배드뱅크·신용회복 및 연체 부담 완화 추적',
    scopeNote: '기존 검색 엔진의 가계부채·채무조정 분류 기준으로 중복 제거한 전체 발언 수입니다.',
    aliases: ['가계부채', '가계대출', '가계빚', '채무조정', '신용회복', '배드뱅크'],
    terms: ['가계부채', '가계대출', '가계 부채', '가계빚', '가계신용', 'DSR', '다중채무', '채무조정', '배드뱅크', '신용회복', '신용사면', '연체', '탕감'],
    conceptIds: ['household_debt', 'debt_relief', 'inclusive_finance'],
    countConceptIds: ['household_debt', 'debt_relief'],
    subtopics: [
      { id: 'debt_mgmt', label: '가계부채 총량·대출 관리', terms: ['가계부채', '가계대출', '가계 부채', 'DSR', '부동산', '대출'] },
      { id: 'debt_relief', label: '채무조정·배드뱅크·연체 회복', terms: ['채무조정', '채무 조정', '배드뱅크', '신용회복', '신용사면', '연체', '탕감', '빚'] },
      { id: 'inclusive_fin', label: '서민금융·취약차주 보호', terms: ['서민금융', '포용금융', '취약차주', '자살', '상담', '불법사금융', '고금리'] },
    ],
    stances: [
      {
        id: 'relief_and_control',
        label: '가계대출 관리와 취약차주 채무조정 병행',
        targetTerms: ['가계부채', '가계대출', '채무', '연체', '배드뱅크', '신용'],
        stanceTerms: ['조정', '회복', '관리', '부담', '완화', '지원', '재기'],
      },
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
    scopeNote: '기존 검색 엔진의 노동·산업재해·임금체불·고용 분류 기준으로 중복 제거한 전체 발언 수입니다.',
    aliases: ['노동 정책', '노동정책', '노동', '산업재해', '산재', '임금체불', '일자리', '노란봉투법', '최저임금'],
    terms: ['노동', '노조', '노란봉투', '근로시간', '4.5일', '최저임금', '비정규직', '노사', '노동절', '근로자', '노동자', '산재', '산업재해', '중대재해', '임금체불', '체불', '일자리', '고용'],
    conceptIds: ['labor', 'industrial_accident', 'wage_arrears', 'jobs'],
    countConceptIds: ['labor', 'industrial_accident', 'wage_arrears', 'jobs'],
    subtopics: [
      { id: 'safety_acc', label: '산업재해·중대재해 예방', terms: ['산재', '산업재해', '중대재해', '사망사고', '일터', '안전', '근로감독'] },
      { id: 'wages_rights', label: '임금체불·노동권·노동절', terms: ['임금체불', '체불', '노동절', '노란봉투', '비정규직', '최저임금', '노조', '노사'] },
      { id: 'work_hours_jobs', label: '노동시간·고용·청년 일자리', terms: ['근로시간', '4.5일', '일자리', '고용', '취업', '청년'] },
    ],
    stances: [
      {
        id: 'workplace_safety',
        label: '일터 사망사고·산업재해 근절 및 근로감독 강화',
        targetTerms: ['산재', '산업재해', '중대재해', '일터', '사망'],
        stanceTerms: ['예방', '근절', '안전', '감독', '엄단', '책임', '지켜야'],
      },
      {
        id: 'labor_rights',
        label: '임금체불 근절 및 노동권·노동시간 개선',
        targetTerms: ['노동', '임금체불', '노동절', '근로시간', '노사'],
        stanceTerms: ['보호', '개선', '단축', '존중', '엄단', '청산'],
      },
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
  let raw = (slugOrQuery || '').trim();
  // 주소와 '기준금리 3%'처럼 %가 포함된 실제 검색어를 모두 받는다.
  try { raw = decodeURIComponent(raw); } catch { /* 사용자 입력을 그대로 보존 */ }
  const normalized = raw.replace(/\s+/g, ' ');
  const compact = normalized.replace(/\s/g, '').toLowerCase();

  if (CORE_TOPIC_BY_SLUG[normalized]) return CORE_TOPIC_BY_SLUG[normalized];
  const byCore = CORE_TOPICS.find(
    (t) =>
      t.slug === compact ||
      t.title.replace(/\s/g, '').toLowerCase() === compact ||
      t.shortLabel.replace(/\s/g, '').toLowerCase() === compact ||
      t.aliases.some((a) => a.replace(/\s/g, '').toLowerCase() === compact)
  );
  if (byCore) return byCore;

  const byConcept: Concept | undefined = CONCEPTS.find(
    (c) =>
      c.id === normalized ||
      c.id.replace(/_/g, '-') === compact ||
      c.label.replace(/\s/g, '').toLowerCase() === compact ||
      (normalized.length >= 2 && new RegExp(`^(?:${c.triggers.source})$`, c.triggers.flags.replace('g', '')).test(normalized))
  );
  // 짧은 검색어가 더 넓은 분류를 찾는 단서일 뿐이면 원래 표현을 보존한다.
  // 예를 들어 '수능'과 '시험 공정성'은 결과 범위가 다르다.
  if (byConcept && (!isShortKeyword(normalized) || byConcept.label.replace(/\s/g, '') === compact)) {
    return {
      slug: byConcept.id.replace(/_/g, '-'),
      title: byConcept.label,
      shortLabel: byConcept.label,
      category: byConcept.category,
      description: `${byConcept.label} 관련 대통령 공개 발언의 시간순 흐름과 일관성·변화 추적`,
      scopeNote: `기존 검색 엔진의 ‘${byConcept.label}’ 분류 기준으로 중복 제거한 전체 발언 수입니다.`,
      aliases: [byConcept.label],
      terms: byConcept.core,
      exclude: byConcept.exclude,
      conceptIds: [byConcept.id],
      countConceptIds: [byConcept.id],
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
    scopeNote: `자유 입력 주제 ‘${cleanTitle}’의 표현이 실제 문장에 포함된 발언을 기준으로 집계했습니다.`,
    aliases: [cleanTitle],
    terms,
    conceptIds: [],
    countConceptIds: [],
    subtopics: [],
    trackerIds: [],
    featured: false,
    isCustom: true,
  };
}

// 물음표·띄어쓰기가 없어도 기간이나 행동을 묻는 문장을 주제명으로 사용하지 않는다.
const QUESTION_CUES = [
  /[?？]|뭐|무엇|어떻|어떤|어때|어땠|어디|언제|얼마|누가|누구|무슨|몇\s*(?:번|건|회|개|차례|명|월|일)|(?:^|\s)왜(?:\s|$)/,
  /(?:했|하셨|됐|되었|있었|없었|바뀌었|달라졌|말한|언급한|얘기한|한다고|한\s*적|에\s*대해|에\s*관해|에\s*대한)/,
  /(?:줘|주세요|줄래|주실래요|부탁|궁금|알려|보여|찾아|들려|있어|없어|있나|없나|맞아|인가|일까|하나|나요|까요|는지|할까|해봐|해라|해요|봐|좀)(?:요)?[.!…]*$/,
  /(?:세\s*줄|표로|가장\s*많|더\s*많|많이\s*언급|주간\s*브리핑|함께\s*언급|좁히면|구체적으로|자세히)/,
  /(?:발언|말씀|언급|얘기|이야기|한\s*말|입장|전문|출처|원문|근거|횟수|빈도|요약|정리|비교|분석|검색|설명|진행\s*상황|이행\s*여부)(?:\s*(?:내용|목록|기록|시점|보기|부탁|좀|만|도|은|는|을|를|해))*[.!…]*$/,
  /(?:^|\s)(?:최근|최신|요즘|지난|금주|이번\s*(?:주|달)|어제|오늘|작년|올해|취임\s*(?:후|이후|초기)|20\d{2}년|\d{1,2}월)/,
  /(?:^|\s)(?:그\s*중|그럼|그때|그\s*뒤|그\s*이후|이전|과거|예전|앞서|방금|다시|계속|추가로|공식\s*자료만)/,
  /[가-힣A-Za-z0-9]{2,}(?:은|는|에는|에선|에서는|관련|관련해서|은요|는요)[.!…]*$/,
];

function isQuestion(text: string): boolean {
  return QUESTION_CUES.some(cue => cue.test(text));
}

export function isShortKeyword(raw: string): boolean {
  const token = raw.trim();
  return /^[가-힣]{2}$/u.test(token) && !isQuestion(token) &&
    !/^(다음|처음|최초|이것|그것|그거|변화|사례|추가|전체|관련|당시|이후|그전|이유|결과|현재|기한|진행|내년)$/.test(token);
}

// '주제 분석'은 화면 이동 명령이다. '부동산 분석해줘' 등 일반 요청은 대화에서 답한다.
export function requestedTopic(raw: string): TopicDefinition | undefined {
  const text = raw.trim().replace(/\s+/g, ' ');
  const title = text.match(/^주제\s*분석(?:\s*[:：]\s*|\s+)(.+)$/)?.[1]
    ?? text.match(/^(.+?)(?:에 대한|에 대해|을|를)?\s*주제\s*분석(?:\s*(?:해|보여|열어|보기)(?:\s*(?:줘|주세요|줘요))?)?[?？.!]*$/)?.[1];
  return title?.trim() ? resolveTopicDefinition(title.trim()) : undefined;
}

export function classifyMainInput(raw: string): { mode: 'topic'; topic: TopicDefinition } | { mode: 'ask'; query: string } {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return { mode: 'ask', query: '' };

  const explicit = requestedTopic(trimmed);
  if (explicit) return { mode: 'topic', topic: explicit };
  if (isQuestion(trimmed)) return { mode: 'ask', query: trimmed };

  const topic = resolveTopicDefinition(trimmed);
  const words = trimmed.split(/\s+/);
  if (!topic.isCustom || (words.length <= 3 && trimmed.length <= 18)) {
    return { mode: 'topic', topic };
  }
  return { mode: 'ask', query: trimmed };
}

// 별도 질문에서 직전 화면의 주제를 강제로 추가하면 새 검색어가 누락된다.
// 주제 안에서 범위를 좁히거나 앞선 발언을 가리킬 때만 첫 질문에 주제명을 보완한다.
export function topicQuestion(query: string, topic: Pick<TopicDefinition, 'title' | 'shortLabel'>): string {
  if (query.includes(topic.shortLabel) || query.includes(topic.title)) return query;
  const contextual = /^(?:그\s*중|그\s*때|이\s*주제|해당\s*발언|이전\s*발언|앞서|근거|원문|출처|자세히|더\s*자세히)|(?:으?로\s*좁히|만\s*비교|중에서\s*고르)/;
  return contextual.test(query) ? topic.shortLabel + ' ' + query : query;
}

export const ROLLING_TOPICS: { slug: string; label: string }[] = CORE_TOPICS.map((t) => ({
  slug: t.slug,
  label: t.shortLabel,
}));
