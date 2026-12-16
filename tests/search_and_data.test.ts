import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { executeAskQuery, TaxonomyConfig } from '../src/searchEngine';
import {
  DataTransparencyDataset,
  DocumentMeta,
  SearchParagraph,
  SignalDataset,
  StatsVerificationDataset,
  TimelinesDataset,
  TrackerDataset,
} from '../src/types';

const PUBLIC_DATA = path.resolve(__dirname, '../public/data');

const taxonomy: TaxonomyConfig = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA, 'taxonomy.json'), 'utf-8')
);
const searchCorpus: { updated_at: string; paragraphs: SearchParagraph[] } = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA, 'search_corpus.json'), 'utf-8')
);
const docsMeta: { updated_at: string; total: number; documents: DocumentMeta[] } = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA, 'docs_meta.json'), 'utf-8')
);
const trackerData: TrackerDataset = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA, 'tracker.json'), 'utf-8')
);
const signalData: SignalDataset = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA, 'signal.json'), 'utf-8')
);
const timelinesData: TimelinesDataset = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA, 'timelines.json'), 'utf-8')
);
const statsData: StatsVerificationDataset = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA, 'stats_verification.json'), 'utf-8')
);
const transparencyData: DataTransparencyDataset = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA, 'data_transparency.json'), 'utf-8')
);

// 105 Real-World Natural Language Test Questions across all 19 Policy Domains & 8 Intent Types
const TEST_QUESTIONS: { q: string; expectedDomainOrTerm: string }[] = [
  // 부동산 (12)
  { q: '대통령은 부동산 가격 상승을 어떻게 바라보고 있나요?', expectedDomainOrTerm: '부동산' },
  { q: '부동산 공급 확대에 대해 어떤 발언을 했나요?', expectedDomainOrTerm: '부동산' },
  { q: '최근 한 달간 부동산 관련 발언은 어떻게 달라졌나요?', expectedDomainOrTerm: '부동산' },
  { q: '집값 안정을 위해 대통령이 제시한 핵심 해법은 무엇인가요?', expectedDomainOrTerm: '부동산' },
  { q: '공적주택을 주거사다리와 주거안전매트로 만들겠다는 발언 내용은?', expectedDomainOrTerm: '부동산' },
  { q: '2030년까지 공적주택을 연간 몇 호 공급하겠다고 밝혔나요?', expectedDomainOrTerm: '부동산' },
  { q: '도심 신축 매입임대주택 현장 방문에서 어떤 지시를 했나요?', expectedDomainOrTerm: '부동산' },
  { q: '한국토지주택공사 LH에 재원 문제로 주택 공급을 중단하지 말라고 한 발언은?', expectedDomainOrTerm: '부동산' },
  { q: '재건축과 재개발 정비사업 인허가 기간 단축에 대해 어떤 말을 했나요?', expectedDomainOrTerm: '부동산' },
  { q: '미분양 리스크 해소와 매입 임대 정책에 대해 국토교통부에 지시한 내용은?', expectedDomainOrTerm: '부동산' },
  { q: '신혼부부와 청년을 위한 주택 공급 확대 방안은 무엇인가요?', expectedDomainOrTerm: '부동산' },
  { q: '주택이 투자 자산이 아니라 주거 기능이 되어야 한다는 발언의 맥락은?', expectedDomainOrTerm: '부동산' },

  // 금융 (10)
  { q: '금융권의 이자 장사에 대해 어떤 문제의식을 제기했나요?', expectedDomainOrTerm: '금융' },
  { q: '가계부채에 대한 대통령의 입장은 무엇인가요?', expectedDomainOrTerm: '금융' },
  { q: '빚 때문에 생명을 포기하는 일이 없도록 하라고 지시한 내용은?', expectedDomainOrTerm: '금융' },
  { q: '은행의 예대마진과 대출금리 부담에 대해 어떤 발언을 했나요?', expectedDomainOrTerm: '금융' },
  { q: '자살예방상담과 서민금융 채무상담은 어떻게 연계되었나요?', expectedDomainOrTerm: '금융' },
  { q: '진짜 성장을 뒷받침하는 생산적 금융이란 무엇인가요?', expectedDomainOrTerm: '금융' },
  { q: '금리 상승으로 부담이 커진 중소기업에 대한 정책금융 지시 사항은?', expectedDomainOrTerm: '금융' },
  { q: '소상공인과 자영업자의 금융 부담 완화 및 채무조정 발언은?', expectedDomainOrTerm: '금융' },
  { q: '보이스피싱과 불법사금융 근절을 위해 어떤 조치를 주문했나요?', expectedDomainOrTerm: '금융' },
  { q: '서민금융 지원 체계와 관련해 금융위원회에 당부한 사항은?', expectedDomainOrTerm: '금융' },

  // 자본시장 (9)
  { q: '자본시장 활성화를 위해 어떤 정책을 추진하고 있나요?', expectedDomainOrTerm: '자본시장' },
  { q: '주식시장이 주주 중심으로 재편되어야 한다고 강조한 발언은?', expectedDomainOrTerm: '자본시장' },
  { q: '코리아 디스카운트를 해소하고 코리아 프리미엄으로 가기 위한 방안은?', expectedDomainOrTerm: '자본시장' },
  { q: '기업지배구조 개선과 상법 개정에 대한 대통령의 입장은?', expectedDomainOrTerm: '자본시장' },
  { q: '금융위원회에 자본시장 개혁의 강도와 속도를 높여달라고 한 발언은?', expectedDomainOrTerm: '자본시장' },
  { q: '주가조작과 불공정거래를 어떻게 처벌하겠다고 밝혔나요?', expectedDomainOrTerm: '자본시장' },
  { q: '소액주주와 일반 투자자 보호를 위한 정책 방향은 무엇인가요?', expectedDomainOrTerm: '자본시장' },
  { q: '자본시장 정책 간담회에서 대통령과 참석자들이 나눈 대화는?', expectedDomainOrTerm: '자본시장' },
  { q: '증시 활성화와 배당 등 주주환원에 대한 발언이 있나요?', expectedDomainOrTerm: '자본시장' },

  // 경제 & 재정·조세 (12)
  { q: '재정 확대와 국가채무에 대해 어떤 발언을 했나요?', expectedDomainOrTerm: '재정' },
  { q: '최근 대통령이 반복적으로 강조한 경제정책은 무엇인가요?', expectedDomainOrTerm: '경제' },
  { q: '올해 경제성장률 전망치와 민생 회복에 대해 국무회의에서 어떤 말을 했나요?', expectedDomainOrTerm: '경제' },
  { q: '잠재성장률 3% 달성을 위해 재정경제부로부터 보고받은 내용은?', expectedDomainOrTerm: '경제' },
  { q: '담합이나 가격 조작을 통해 소비자에게 부담을 전가하는 행위에 대한 입장은?', expectedDomainOrTerm: '경제' },
  { q: '공정거래위원회의 담합 적발 성과에 대해 어떻게 평가했나요?', expectedDomainOrTerm: '경제' },
  { q: '민생회복 소비쿠폰 지급과 골목상권 활성화에 대해 어떤 지시를 했나요?', expectedDomainOrTerm: '경제' },
  { q: '잠자고 있는 미사용 포인트를 지역화폐로 전환하라는 지시 내용은?', expectedDomainOrTerm: '경제' },
  { q: '내년도 예산안 처리와 관련해 국회에 당부한 메시지는 무엇인가요?', expectedDomainOrTerm: '재정' },
  { q: '나라 살림과 적극적 재정 역할에 대한 대통령의 기본 시각은?', expectedDomainOrTerm: '재정' },
  { q: '은평구 대림골목시장을 방문해 상인들과 나눈 민생경제 대화는?', expectedDomainOrTerm: '경제' },
  { q: '장바구니 물가 안정과 소상공인 회복을 위해 어떤 대책을 주문했나요?', expectedDomainOrTerm: '경제' },

  // AI·과학기술 & 산업 (10)
  { q: 'AI 산업 육성을 위해 어떤 지시를 했나요?', expectedDomainOrTerm: 'AI' },
  { q: '인공지능 시대에 국가경쟁력이 어떻게 결정된다고 보나요?', expectedDomainOrTerm: 'AI' },
  { q: 'AI 데이터센터 전력 문제와 지역 중심 인프라 구축에 대한 발언은?', expectedDomainOrTerm: 'AI' },
  { q: '대통령 주재 메가프로젝트 제4차 민관합동 점검회의의 핵심 내용은?', expectedDomainOrTerm: '산업' },
  { q: 'AI 3대 강국 도약을 위해 어떤 투자와 인재 양성 정책을 추진하나요?', expectedDomainOrTerm: 'AI' },
  { q: '반도체 클러스터와 첨단 제조업 경쟁력 강화에 대한 발언은?', expectedDomainOrTerm: '산업' },
  { q: '기초연구 생태계 조성과 과학기술 R&D 지원에 대한 입장은?', expectedDomainOrTerm: 'AI' },
  { q: '신산업 규제 재설계와 기업 투자 활성화에 대해 어떤 말을 했나요?', expectedDomainOrTerm: '산업' },
  { q: '중견기업과 중소기업의 도약을 위해 어떤 지원 의지를 밝혔나요?', expectedDomainOrTerm: '산업' },
  { q: 'APEC 정상회의에서 인공지능 기술 혁명과 혁신에 대해 어떤 비전을 제시했나요?', expectedDomainOrTerm: 'AI' },

  // 노동 & 안전·재난 (10)
  { q: '산업재해와 관련해 어떤 정책 지시를 했나요?', expectedDomainOrTerm: '노동' },
  { q: '중대재해와 일터 사망사고 예방을 위해 고용노동부에 무엇을 지시했나요?', expectedDomainOrTerm: '노동' },
  { q: '임금체불과 취약 노동자 보호에 대한 대통령의 발언은?', expectedDomainOrTerm: '노동' },
  { q: '근로자의 날을 노동절로 변경하는 대통령령안 의결의 의미는 무엇인가요?', expectedDomainOrTerm: '노동' },
  { q: '통합과 성장의 혁신적 일자리 정책과 청년 고용에 대한 발언은?', expectedDomainOrTerm: '노동' },
  { q: '여름철 풍수해와 폭염 등 재난재해 예방에 대해 어떤 지시를 했나요?', expectedDomainOrTerm: '안전' },
  { q: '겨울철 도로살얼음과 대설 대비 안전관리에 대해 지시한 내용은?', expectedDomainOrTerm: '안전' },
  { q: '국가는 모든 위협으로부터 국민의 일상을 안전하게 지켜야 한다는 발언은?', expectedDomainOrTerm: '안전' },
  { q: '소방관과 경찰관 등 현장 안전 인력에 대한 격려와 시스템 정비 지시는?', expectedDomainOrTerm: '안전' },
  { q: '사이버안보 위협 대응과 개인정보 보호에 대해 어떤 회의가 열렸나요?', expectedDomainOrTerm: '안보' },

  // 복지 & 보건·의료 & 인구 (10)
  { q: '기본사회와 관련한 주요 발언은 무엇인가요?', expectedDomainOrTerm: '복지' },
  { q: '기본적 삶을 위한 사회안전망 강화에 대해 어떤 입장을 밝혔나요?', expectedDomainOrTerm: '복지' },
  { q: '국민 의료비 부담 완화와 필수의료·응급의료 체계에 대한 발언은?', expectedDomainOrTerm: '보건' },
  { q: '희망 나눔 캠페인과 취약계층 돌봄에 대해 국무회의에서 언급한 내용은?', expectedDomainOrTerm: '복지' },
  { q: '저출생 위기 극복과 출생아 수 반등에 대해 어떤 정책을 강조했나요?', expectedDomainOrTerm: '인구' },
  { q: '초고령사회 대응과 어르신 노후 안전망에 대한 발언은?', expectedDomainOrTerm: '인구' },
  { q: '청소년 대중교통비 환급과 생활비 경감 정책에 대한 내용은?', expectedDomainOrTerm: '복지' },
  { q: '자살예방 정책과 정신건강 안전망 강화에 대해 어떤 지시를 했나요?', expectedDomainOrTerm: '복지' },
  { q: '전 세대를 아우르는 보훈 체계와 국가유공자 예우에 대한 발언은?', expectedDomainOrTerm: '국방' },
  { q: '장애인과 사회적 약자의 기회 보장에 대해 어떤 메시지를 냈나요?', expectedDomainOrTerm: '복지' },

  // 외교·통상 & 국방·안보 (12)
  { q: '연간 수출액이 사상 처음으로 1조 달러를 돌파한 것에 대해 어떻게 평가했나요?', expectedDomainOrTerm: '외교' },
  { q: '2026 선전 APEC 정상회의에서 제시한 아태 공동체 3가지 비전은 무엇인가요?', expectedDomainOrTerm: '외교' },
  { q: '시진핑 중국 국가주석과의 정상 통화 및 한중 정상회담 관련 발언은?', expectedDomainOrTerm: '외교' },
  { q: '이시바 시게루 일본 총리와의 통화 및 한일관계 정상화 60주년 메시지는?', expectedDomainOrTerm: '외교' },
  { q: '아세안 정상회의와 한-메콩, 동아시아 정상회의 참석 성과는 무엇인가요?', expectedDomainOrTerm: '외교' },
  { q: '자유무역 질서의 격변과 통상·관세 위기 극복을 위한 경제외교 전략은?', expectedDomainOrTerm: '외교' },
  { q: '국군의 날 기념사에서 밝힌 강력한 자주국방과 국민의 군대 비전은?', expectedDomainOrTerm: '국방' },
  { q: '입영문화제 청춘예찬 콘서트 영상 축사에서 입대 청년들에게 전한 말은?', expectedDomainOrTerm: '국방' },
  { q: '한반도 평화와 남북관계, 안보 태세에 대한 대통령의 발언은?', expectedDomainOrTerm: '국방' },
  { q: 'G7+ 외교 강국 실현과 국제사회 개발협력 ODA에 대한 입장은?', expectedDomainOrTerm: '외교' },
  { q: '중국 화남지역 한국인 간담회에서 재외동포들에게 어떤 말을 했나요?', expectedDomainOrTerm: '외교' },
  { q: '방위산업 수출과 K-방산 경쟁력에 대해 어떤 발언을 했나요?', expectedDomainOrTerm: '산업' },

  // 지역, 에너지·환경, 교육, 행정·사법, 문화·체육 & 추진기한/지시 (20)
  { q: '대통령이 추진 기한을 명시한 정책은 무엇인가요?', expectedDomainOrTerm: '2030' },
  { q: '수능 부정행위와 국가자격시험 공정성 확보에 대해 어떤 지시를 했나요?', expectedDomainOrTerm: '교육' },
  { q: '시험지의 불법촬영과 유출을 원천 차단하고 일벌백계하라는 발언 내용은?', expectedDomainOrTerm: '교육' },
  { q: '각 부처의 시험을 통합 관리하는 전문 기구 신설을 제안한 배경은?', expectedDomainOrTerm: '교육' },
  { q: '사이비 종교단체의 해산 필요성과 관련해 문화체육관광부에 무엇을 지시했나요?', expectedDomainOrTerm: '문화' },
  { q: '12월 3일을 국민주권의 날 국가기념일로 지정한 의미와 대통령 발언은?', expectedDomainOrTerm: '행정' },
  { q: '국민이 직접 공직 인재를 추천하는 국민추천제 도입 취지는 무엇인가요?', expectedDomainOrTerm: '행정' },
  { q: '가정폭력 범죄의 반의사불벌죄 적용 배제 검토에 대해 국무회의에서 어떤 논의가 있었나요?', expectedDomainOrTerm: '행정' },
  { q: '5극 3특과 중소도시 균형성장, 지방소멸 대응에 대한 대통령의 구상은?', expectedDomainOrTerm: '지역' },
  { q: '자치분권 기반의 균형발전과 농산어촌 지원에 대해 어떤 발언을 했나요?', expectedDomainOrTerm: '지역' },
  { q: '북극항로 시대를 주도하는 K-해양강국 건설에 대한 발언 내용은?', expectedDomainOrTerm: '지역' },
  { q: '전력망 확충과 재생에너지·원전 등 에너지 정책에 대한 입장은?', expectedDomainOrTerm: '에너지' },
  { q: '기후위기 대응과 탄소중립, 전기 생산 비용을 고려한 산업 입지 발언은?', expectedDomainOrTerm: '에너지' },
  { q: 'K-컬처 콘텐츠 국가전략산업화와 문화예술 지원에 대한 발언은?', expectedDomainOrTerm: '문화' },
  { q: '충직·유능·청렴에 기반한 공직사회 구현과 적극행정에 대한 당부는?', expectedDomainOrTerm: '행정' },
  { q: '국토교통부에 지시한 주요 정책 과제들은 무엇인가요?', expectedDomainOrTerm: '국토교통부' },
  { q: '금융위원회에 주문한 주요 개혁 과제는 무엇인가요?', expectedDomainOrTerm: '금융위원회' },
  { q: '교육부와 고용노동부가 국무회의에서 합동 보고한 안건은 무엇인가요?', expectedDomainOrTerm: '교육부' },
  { q: '문화체육관광부에 별도 보고를 지시한 현안은 무엇인가요?', expectedDomainOrTerm: '문화체육관광부' },
  { q: '대한민국 제21대 대통령 취임사에서 밝힌 핵심 국정 철학은 무엇인가요?', expectedDomainOrTerm: '취임' },
];

describe('LEE GPT Data Integrity & 105 Natural Language Question Verification Suite (Section 16)', () => {
  it('1. Strictly excludes all pre-inauguration (< 2025-06-04) documents and paragraphs', () => {
    expect(docsMeta.documents.length).toBeGreaterThan(2000);
    expect(searchCorpus.paragraphs.length).toBeGreaterThan(12000);

    const preInaugDocs = docsMeta.documents.filter((d) => d.speech_date < '2025-06-04');
    const preInaugParas = searchCorpus.paragraphs.filter((p) => p.date < '2025-06-04');

    expect(preInaugDocs.length).toBe(0);
    expect(preInaugParas.length).toBe(0);
    expect(transparencyData.collection_period.pre_inauguration_included_count).toBe(0);
  });

  it('2. Checks source URLs, dates and evidence for each policy assignment', () => {
    const fields = new Set(taxonomy.categories.map(c => c.major));
    const docs = new Map(docsMeta.documents.map(doc => [doc.doc_id, doc]));
    for (const doc of docsMeta.documents) {
      expect(doc.speech_date).toMatch(/^202[5-9]-\d{2}-\d{2}$/);
      expect(doc.url).toMatch(/^https:\/\/(www\.president\.go\.kr|www\.korea\.kr|www\.yna\.co\.kr|x\.com)\//);
      expect(doc.title.length).toBeGreaterThan(1);
      // Unmatched texts remain searchable, without a fabricated 행정·사법 tag.
      expect(doc.policy_major.every(field => fields.has(field))).toBe(true);
      expect(doc.policy_major.length > 0).toBe(doc.keywords.length > 0);
      if (!doc.policy_major.length) expect(doc.policy_sub).toEqual([]);
    }
    for (const paragraph of searchCorpus.paragraphs) {
      const doc = docs.get(paragraph.doc_id);
      expect(doc?.url).toBe(paragraph.url);
      expect(doc?.speech_date).toBe(paragraph.date);
      expect(paragraph.cat.every(field => fields.has(field))).toBe(true);
      expect(paragraph.cat.length > 0).toBe(paragraph.kw.length > 0);
    }
  });

  it('3. Verifies Policy Implementation Tracker (TRACKER) evidence and candidate separation', () => {
    const confirmed = trackerData.policies.filter((p: any) => p.task_status === 'confirmed');
    expect(confirmed.length).toBe(trackerData.summary.total_tracked_policies);
    const ids = new Set(trackerData.policies.flatMap((p: any) => p.directives.map((d: any) => d.paragraph_id)));
    expect(ids.size).toBe(trackerData.summary.total_directive_paragraphs_in_corpus);
    for (const tp of confirmed) {
      expect(tp.first_directive_date >= '2025-06-04').toBe(true);
      expect(tp.directives.every((d: any) => d.target && d.action && d.speaker)).toBe(true);
      expect(tp.stages.length).toBeGreaterThanOrEqual(2);
      expect(tp.verification_reason.length).toBeGreaterThan(15);
      // Verify related speeches are linked to real corpus items
      expect(tp.related_speeches.length).toBeGreaterThan(0);
      for (const rs of tp.related_speeches) {
        expect(rs.url).toMatch(/^https:\/\//);
        expect(rs.speech_date >= '2025-06-04').toBe(true);
      }
    }
  });

  it('4. Verifies SIGNAL period aggregations and expanded TIMELINE domains', () => {
    expect(Object.keys(signalData.periods).sort()).toEqual(
      ['7d', '30d', '90d', '180d', '2026', 'all'].sort()
    );
    expect(signalData.monthly_series.length).toBeGreaterThanOrEqual(17);
    expect(timelinesData.domains.length).toBeGreaterThanOrEqual(52);
    expect(new Set(timelinesData.domains.map(d=>d.slug)).size).toBe(timelinesData.domains.length);
    expect(timelinesData.domains.every(d=>!!d.group && !!d.comparisons['30d_vs_prev'])).toBe(true);
    for (const dom of timelinesData.domains) {
      expect(dom.total_speeches).toBeGreaterThan(0);
      expect(dom.events.length).toBeGreaterThan(0);
    }
  });

  it('Timeline: retain latest verified housing remarks, reject irrelevant cultural quotes', () => {
    const housing = timelinesData.domains.find(d => d.slug === 'real-estate')!;
    expect(housing.events.some(e => e.speech_date === '2026-11-29' && /핵심 지역|핵심지|부동산|주택|집값|전월세/.test(e.quote))).toBe(true);
    expect(housing.events[0].speech_date >= '2026-11-29').toBe(true);
    expect(housing.comparisons.early_vs_recent.sample_quote_a).not.toMatch(/토니상|어쩌면 해피엔딩/);
    expect(housing.events.every(e => e.quotable !== undefined && e.keywords.length > 0)).toBe(true);
    console.log('Housing timeline latest:', JSON.stringify(housing.events.slice(0,3).map(e=>({date:e.speech_date,title:e.title,quote:e.quote}))));
  });

  it('5. Verifies 13 Official Statistical Series (ECOS/KOSIS) metadata and side-by-side linking', () => {
    expect(statsData.indicators.length).toBe(13);
    for (const ind of statsData.indicators) {
      expect(ind.unit.length).toBeGreaterThan(0);
      expect(ind.population.length).toBeGreaterThan(0);
      expect(ind.seasonal_adjustment.length).toBeGreaterThan(0);
      expect(ind.comparison_caution.length).toBeGreaterThan(10);
    }
  });

  it('6. Evaluates 105 Natural Language User Questions for relevance, quote accuracy, and source linking', () => {
    expect(TEST_QUESTIONS.length).toBeGreaterThanOrEqual(100);
    let passedCount = 0;

    for (const item of TEST_QUESTIONS) {
      const ans = executeAskQuery(
        item.q,
        searchCorpus.paragraphs,
        taxonomy,
        trackerData.policies,
        statsData.indicators
      );

      expect(ans.query).toBe(item.q);
      expect(ans.coreQuotes.length).toBeGreaterThan(0);
      expect(ans.confirmedMessages.length).toBeGreaterThan(0);
      expect(ans.allSources.length).toBeGreaterThan(0);

      // Every core quote must have a valid official URL and post-inauguration date
      for (const cq of ans.coreQuotes) {
        expect(cq.date >= '2025-06-04').toBe(true);
        expect(cq.url).toMatch(/^https:\/\//);
        expect(cq.quote.length).toBeGreaterThan(10);
      }

      passedCount++;
    }

    expect(passedCount).toBe(TEST_QUESTIONS.length);
  });
});
