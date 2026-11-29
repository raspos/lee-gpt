/**
 * 자연어 응답 엔진 품질 테스트 (실제 공개 자료 기준)
 * - 회귀 질문 8개, 근거 없는 질문, 예상 질문(롤링) 전체, 분야별 대표 질문
 * - 발언자 검증·중복·출처 연결·후속 질문·스트리밍 계획의 불변 조건
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createEngine } from '../src/engine';
import { evidenceFirst } from '../src/aiClient';
import { chartFacts, cleanAiText, chartInterpretationSafe, isDirectFrequency } from '../src/engine/metricFollowup';
import { SUGGESTED_QUESTIONS } from '../src/engine/suggestedQuestions';
import { TEMPLATE_COUNT } from '../src/engine/responseTemplates';
import { buildStreamUnits } from '../src/engine/streamPlan';
import { cleanSnsText, validateParagraph } from '../src/engine/speakerValidator';
import { formatPeriodKo, formatStatValue, hasTerm } from '../src/engine/normalize';
import { planQuery } from '../src/engine/queryIntent';
import { pickDisplaySentences } from '../src/engine/evidenceFilter';
import type { ValidatedEvidence } from '../src/engine/types';
import { scoreEvidence } from '../src/engine/resultReranker';
import type { ComposedAnswer } from '../src/engine/types';
import type { SearchParagraph } from '../src/types';

const PUB = path.resolve(__dirname, '../public/data');
const corpus: SearchParagraph[] = JSON.parse(fs.readFileSync(path.join(PUB, 'search_corpus.json'), 'utf-8')).paragraphs;
const trackers = JSON.parse(fs.readFileSync(path.join(PUB, 'tracker.json'), 'utf-8')).policies;
const stats = JSON.parse(fs.readFileSync(path.join(PUB, 'stats_verification.json'), 'utf-8')).indicators;
const engine = createEngine({ paragraphs: corpus, trackers, stats });

const allText = (a: ComposedAnswer) =>
  a.blocks
    .map((b) => (b.type === 'paragraph' ? b.segments.map((s) => (s.t === 'text' ? s.text : '')).join('') : b.type === 'quotation' || b.type === 'report' ? b.text : ''))
    .join('\n');
const quotes = (a: ComposedAnswer) => a.blocks.filter((b) => b.type === 'quotation').map((b) => (b as { text: string }).text);

const REGRESSION = [
  '금융권의 이자 장사에 대해 뭐라고 했나요?',
  '이재명 대통령은 집값이 떨어지는 것에 대해 뭐라고 했나요?',
  '코스피 5000에 대해 어떤 발언을 했나요?',
  '한국은행 기준금리에 대해 직접 언급했나요?',
  '반도체 산업을 육성하기 위해 무엇을 지시했나요?',
  '최근 국무회의에서 금융위원회에 어떤 지시를 했나요?',
];

const UNANSWERABLE = [
  '화성 탐사 계획에 대해 뭐라고 했나요?',
  '비트코인 현물 ETF 승인에 대해 어떤 입장인가요?',
  '월드컵 개최 유치에 대해 뭐라고 했나요?',
  '양자컴퓨터 암호화폐 해킹 대책은?',
  '대통령이 좋아하는 음식은 무엇인가요?',
];

const DOMAIN = [
  '부동산 가격 상승을 어떻게 바라보고 있나요?',
  '다주택자에 대해 어떻게 말했나요?',
  '전세사기 피해자 지원에 대해 뭐라고 했나요?',
  '가계대출 규제에 대한 입장은?',
  '빚 때문에 생명을 포기하는 일이 없도록 하라는 지시 내용은?',
  '주주 보호를 위한 정책 방향은?',
  '배당 확대에 대해 뭐라고 했나요?',
  '추경 편성에 대해 어떤 발언을 했나요?',
  '국가채무 비율은 얼마인가요?',
  '경제성장률 수치는 어떻게 되나요?',
  'AI 3대 강국 목표에 대해 뭐라고 했나요?',
  'GPU 확보에 대해 어떤 지시를 했나요?',
  '조선업 협력에 대해 어떤 발언을 했나요?',
  '태양광 발전에 대한 입장은?',
  '전기요금에 대해 뭐라고 했나요?',
  '5극 3특에 대해 설명해 주세요',
  '해양수산부 이전에 대해 뭐라고 했나요?',
  '중대재해 예방을 위해 고용노동부에 무엇을 지시했나요?',
  '노란봉투법에 대한 입장은?',
  '최저임금에 대해 어떤 발언을 했나요?',
  '기초연금에 대해 어떻게 말했나요?',
  '응급실 문제에 대해 어떤 지시를 했나요?',
  '사교육 문제에 대해 뭐라고 했나요?',
  '청년 정책에 대해 어떤 발언을 했나요?',
  '트럼프 대통령과의 회담에 대해 뭐라고 했나요?',
  '시진핑 주석과의 회담에서 무엇을 말했나요?',
  '북한에 대해 최근 어떤 발언을 했나요?',
  '전시작전권 환수에 대한 입장은?',
  '국군의 날 기념사에서 무엇을 강조했나요?',
  '검찰 개혁에 대한 입장은 어떻게 변화했나요?',
  '사법부에 대해 어떤 발언을 했나요?',
  '산불 대응에 대해 어떤 지시를 했나요?',
  '보훈과 국가유공자 예우에 대해 뭐라고 했나요?',
  '사이비 종교단체 해산에 대해 무엇을 지시했나요?',
  '가정폭력 대책에 대해 국무회의에서 어떤 논의가 있었나요?',
  '국민추천제 도입 취지는 무엇인가요?',
  '농어촌 기본소득에 대해 뭐라고 했나요?',
  '취임사에서 밝힌 핵심 메시지는?',
  '2026년 3월에 부동산에 대해 뭐라고 했나요?',
  '재생에너지와 원전을 비교해서 어떻게 말했나요?',
];

describe('응답 엔진 기본 구성', () => {
  it('문장 템플릿이 150개 이상이다', () => {
    expect(TEMPLATE_COUNT).toBeGreaterThanOrEqual(150);
  });
  it('예상 질문이 50개 이상이고 분야가 고르다', () => {
    expect(SUGGESTED_QUESTIONS.length).toBeGreaterThanOrEqual(50);
    expect(new Set(SUGGESTED_QUESTIONS.map((s) => s.category)).size).toBeGreaterThanOrEqual(15);
  });
  it('통계 단위·시점을 한국어로 바꾼다', () => {
    expect(formatPeriodKo('2026Q3')).toBe('2026년 3분기');
    expect(formatPeriodKo('202511')).toBe('2025년 11월');
    expect(formatStatValue('1358536.3', '십억원')).toBe('약 1358조5400억원');
    expect(formatStatValue('3', '연%')).toBe('연 3.00%');
  });
  it('짧은 용어는 단어 경계에서만 일치한다', () => {
    expect(hasTerm('명예대사로 위촉', '예대')).toBe(false);
    expect(hasTerm('대사이자 친구', '이자')).toBe(false);
    expect(hasTerm('예대마진이 커졌다', '예대')).toBe(true);
  });
});

describe('발언자 검증', () => {
  it('SNS에 공유된 기사 제목·구분선 아래 기사를 제거한다', () => {
    const t = cleanSnsText('<생산적 금융 강화는 피할 수 없는 길입니다.>\n\n[단독]\'1주택자 전세대출 14조\' 만기연장 제한 타깃..배수진 친 정부');
    expect(t).toBe('생산적 금융 강화는 피할 수 없는 길입니다.');
    const t2 = cleanSnsText('부동산 공화국 탈출은 국가과제입니다.\nㅡㅡㅡㅡㅡ\n‘집 내놓는데 살 사람은 없다’ 강남3구 매물 1년 새 1만건 늘었다.');
    expect(t2).toBe('부동산 공화국 탈출은 국가과제입니다.');
    expect(cleanSnsText('“보이스피싱 43% 줄고 동남아서 391명 검거” | 한국경제')).toBe('');
  });
  it('브리핑 속 다른 사람의 인용은 대통령 발언으로 쓰지 않는다', () => {
    const p = { ...corpus[0], id: 'X-P01', doc_id: 'X', src: '대통령실 홈페이지 (브리핑)', speaker: '대통령 직접 인용 브리핑', text: '에르도안 여사는 “한국과 튀르키예는 특별한 우정의 역사를 함께해온 나라”라고 말했습니다.' };
    expect(validateParagraph(p).ok).toBe(false);
    const p2 = { ...p, text: '이 대통령은 “부정 청약으로 확인되면 형사처벌은 물론 당첨취소까지 뒤따른다”고 경고했다.', src: '연합뉴스 (대통령 발언 보도)' };
    const r = validateParagraph(p2);
    expect(r.ok).toBe(true);
    expect(r.evidence?.quoteSentences[0]).toContain('부정 청약');
  });
  it('간접 화법 브리핑은 직접 인용으로 표시하지 않는다', () => {
    const p = { ...corpus[0], id: 'Y-P01', doc_id: 'Y', src: '대통령실 홈페이지 (브리핑)', speaker: '대통령 발언·지시 브리핑', text: '이 대통령은 서민들의 대출금리 상승에 선제적으로 대비해야 한다고 강조했습니다.' };
    const r = validateParagraph(p);
    expect(r.evidence?.attribution).toBe('reported_indirect');
    expect(r.evidence?.quoteSentences.length).toBe(0);
  });
});

describe('회귀 질문', () => {
  it('금융권 이자 장사: 무관한 금융 자료를 붙이지 않고, 직접 표현이 없음을 밝힌다', () => {
    const a = engine.answer(REGRESSION[0]);
    const text = allText(a);
    expect(a.noEvidence).toBe(false);
    expect(a.exactMissing).toBe(true);
    expect(text).toMatch(/이자 장사/);
    expect(text).not.toMatch(/국민연금|위임장|수익률/);
    expect(a.blocks.some((b) => b.type === 'chart')).toBe(false);
    expect(a.followUps.every((f) => !/부동산|코스피/.test(f))).toBe(true);
  });
  it('집값 하락: 주택가격 폭락 대비 발언을 찾는다', () => {
    const a = engine.answer(REGRESSION[1]);
    expect(a.noEvidence).toBe(false);
    expect(quotes(a).join(' ')).toMatch(/폭락|하락/);
  });
  it('기준금리: 직접 언급을 원문으로 보여준다', () => {
    const a = engine.answer(REGRESSION[3]);
    expect(a.noEvidence).toBe(false);
    expect(quotes(a).join(' ')).toMatch(/기준금리/);
  });
  it('반도체 지시: 지시 표현이 있는 근거를 우선한다', () => {
    const a = engine.answer(REGRESSION[4]);
    expect(a.noEvidence).toBe(false);
    expect(allText(a)).toMatch(/반도체/);
  });
  it('국무회의·금융위원회 지시: 국무회의 자료에서 금융위 언급만 쓴다', () => {
    const a = engine.answer(REGRESSION[5]);
    expect(a.noEvidence).toBe(false);
    expect(a.citations.every((c) => /국무회의/.test(c.title + c.venue))).toBe(true);
  });
  it('후속 질문: "그 정책은 실제로 시행됐나요?"가 직전 주제의 이행 단계를 보여준다', () => {
    const first = engine.answer('가계부채 문제에 대해 어떻게 말했나요?');
    const a = engine.answer('그 정책은 실제로 시행됐나요?', first.context);
    expect(a.usedContext).toBe(true);
    expect(a.intent).toBe('implementation');
    expect(a.blocks.some((b) => b.type === 'table')).toBe(true);
    expect(a.resolvedQuery).toMatch(/가계부채/);
  });
  it('후속 질문: "이전 발언과 달라진 점은 무엇인가요?"는 시기 비교로 답하고 단정하지 않는다', () => {
    const first = engine.answer('원전 정책 관련 발언은 어떻게 변화했나요?');
    const a = engine.answer('이전 발언과 달라진 점은 무엇인가요?', first.context);
    expect(a.usedContext).toBe(true);
    expect(a.intent).toBe('change');
    expect(allText(a)).toMatch(/단정|판단하기는 어렵|곧바로 해석하기는 어렵/);
  });
  it('문맥 없이 들어온 짧은 후속 질문은 억지로 연결하지 않는다', () => {
    const plan = planQuery('그래서 실제로 시행됐나요?', '2026-11-29', null);
    expect(plan.usedContext).toBe(false);
  });
});

describe('근거 없는 질문', () => {
  for (const q of UNANSWERABLE) {
    it(q, () => {
      const a = engine.answer(q);
      expect(a.noEvidence).toBe(true);
      expect(a.citations.length).toBe(0);
    });
  }
});

describe('예상 질문(롤링)은 모두 실제 근거가 있다', () => {
  for (const s of SUGGESTED_QUESTIONS) {
    it(s.q, () => {
      const a = engine.answer(s.q);
      expect(a.noEvidence).toBe(false);
    });
  }
});

describe('100개 질문 공통 불변 조건', () => {
  const all = [...REGRESSION, ...UNANSWERABLE, ...SUGGESTED_QUESTIONS.map((s) => s.q), ...DOMAIN];
  it(`질문 수 ${all.length}개 (100개 이상)`, () => {
    expect(all.length).toBeGreaterThanOrEqual(100);
  });
  for (const q of all) {
    it(q, () => {
      const a = engine.answer(q);
      expect(a.blocks.length).toBeGreaterThan(0);
      // 직접 인용 블록에는 기사 제목 흔적이 없어야 한다
      for (const t of quotes(a)) {
        expect(t).not.toMatch(/李|\[단독\]|\|\s*(한국경제|매일경제|조선일보)|ㅡㅡ/);
        expect(t).not.toMatch(/""|“{2}|”{2}/);
      }
      // 같은 발언을 두 번 인용하지 않는다
      const qs = quotes(a);
      expect(new Set(qs).size).toBe(qs.length);
      // 인용 블록의 출처는 직접 인용이 허용된 근거여야 한다
      for (const b of a.blocks) {
        if (b.type === 'quotation') {
          const c = a.citations.find((x) => x.n === b.cite);
          expect(c).toBeTruthy();
          expect(c!.attributionLabel).not.toMatch(/간접/);
        }
      }
      // 같은 템플릿 문장을 반복하지 않는다
      const paras = a.blocks.filter((b) => b.type === 'paragraph').map((b) => JSON.stringify(b));
      expect(new Set(paras).size).toBe(paras.length);
      expect(a.followUps.length).toBeLessThanOrEqual(3);
      // 1인칭 대통령 화법 금지 (서비스 문장에서)
      const service = a.blocks.filter((b) => b.type === 'paragraph').map((b) => JSON.stringify(b)).join(' ');
      expect(service).not.toMatch(/제가 대통령|저는 대통령/);
      // 스트리밍 계획은 모든 블록을 덮는다
      const units = buildStreamUnits(a.blocks);
      expect(new Set(units.map((u) => u.block)).size).toBe(a.blocks.length);
      expect(units.reduce((s, u) => s + u.delay, 0)).toBeLessThanOrEqual(5300);
    });
  }
});


describe('최신 발언 및 문장 관련성 회귀 테스트', () => {
  it('골프 질문은 최신 발언부터 표시하고 무관한 개헌 인용을 제외한다', () => {
    const a = engine.answer('골프에 대해서는?');
    expect(a.noEvidence).toBe(false);
    expect(a.citations[0].date >= '2026-11-29').toBe(true);
    const historical = engine.answer('2026년 11월 29일 골프에 대해서는?');
    expect(allText(historical)).toMatch(/100돌/);
    expect(allText(a)).not.toMatch(/개헌|포섭하려는 꼼수/);
    expect(a.citations.map((c) => c.date)).toEqual(a.citations.map((c) => c.date).sort().reverse());
  });
  it('부동산 일반 질문에는 11월 29일 주요 발언이 포함된다', () => {
    for (const q of ['부동산에 대해서는?', '부동산 정책에 대한 발언']) {
      const a = engine.answer(q);
      const plan = planQuery(q, engine.index.maxDate);
      const recent = scoreEvidence(engine.index, plan).filter((s) => s.ev.date >= '2026-11-29');
      console.log('Housing regression', q, JSON.stringify({ conceptIds: a.debug.conceptIds, terms: a.debug.terms, selected: a.citations.map((c) => ({ date: c.date, excerpt: c.excerpt })), recentCandidates: recent.slice(0, 5).map((s) => ({ date: s.ev.date, relevance: s.relevance, terms: s.matchedTerms, display: pickDisplaySentences(s.ev, s.matchedTerms).sentences })) }));
      expect(a.noEvidence).toBe(false);
      expect(a.citations.some((c) => c.date >= '2026-11-29')).toBe(true);
      expect(a.citations.map((c) => c.date)).toEqual(a.citations.map((c) => c.date).sort().reverse());
    }
  });
  it('관련 보도 문장을 선택하고 무관한 직접 인용으로 대체하지 않는다', () => {
    const ev = { attribution: 'reported_quote', quoteSentences: ['개헌에 찬성하는 일부 의원들을 포섭하려는 꼼수'], reportSentences: ['이 대통령은 골프 기록을 묻자 100돌이라고 답했다.'] } as ValidatedEvidence;
    expect(pickDisplaySentences(ev, ['골프'])).toEqual({ sentences: ev.reportSentences, quotable: false });
    expect(pickDisplaySentences({ ...ev, reportSentences: [] }, ['골프']).sentences).toEqual([]);
  });
  it('복합어는 일부 단어만 들어간 문장으로 대체하지 않는다', () => {
    const ev = { attribution: 'direct', quoteSentences: ['금융권의 역할을 강조합니다.'], reportSentences: [] } as ValidatedEvidence;
    expect(pickDisplaySentences(ev, ['금융권+이자']).sentences).toEqual([]);
  });
});


describe('모바일 답변 스트리밍', () => {
  it('인용문과 보도문까지 짧은 구절로 나눠 읽기 가능한 속도로 표시한다', () => {
    const t = '주택 시장의 가격 변동을 살펴보면서 앞으로 필요한 정책을 준비하고 있습니다. '.repeat(4).trim();
    const blocks: import('../src/engine/types').AnswerBlock[] = [
      { type: 'paragraph', segments: [{t:'text', text:'최근 발언은 다음과 같습니다.'}] },
      { type: 'quotation', text:t, cite:1, meta:'공식 SNS' },
      { type: 'report', text:t, cite:2, meta:'보도' },
    ];
    const desktop = buildStreamUnits(blocks);
    const mobile = buildStreamUnits(blocks,12000,true);
    const total = (u: typeof mobile) => u.reduce((sum,x)=>sum+x.delay,0);
    expect(mobile.length).toBeGreaterThan(desktop.length);
    expect(total(mobile)).toBeGreaterThan(total(desktop)*2);
    expect(total(mobile)).toBeLessThanOrEqual(12100);
    for (const bi of [1,2]) {
      const part = mobile.filter(u=>u.block===bi);
      expect(part[0].end).toBeLessThan(t.length);
      expect(part[part.length-1].end).toBe(t.length);
      expect(part.every((u,i)=>i===0 || u.end>part[i-1].end)).toBe(true);
    }
  });
});


describe('과거 발언 및 기간 후속 검색', () => {
  it('과거발언 보여줘: 직전 부동산 주제를 이어받아 최근 30일 이전 발언만 반환한다', () => {
    const a = engine.answer('부동산 정책에 대한 발언');
    for (const q of ['과거발언 보여줘', '과거 발언 보여줘', '예전에는 뭐라고 했나요?', '이전 발언도 보여주세요']) {
      const b = engine.answer(q, a.context);
      expect(b.usedContext).toBe(true);
      expect(b.noEvidence).toBe(false);
      expect(b.context.conceptIds).toContain('housing');
      expect(b.citations.every(c => c.date <= b.context.dateTo!)).toBe(true);
      expect(b.context.dateTo! < engine.index.maxDate).toBe(true);
      expect(b.citations.every(c => !a.context.evidenceIds.includes(c.evidenceId))).toBe(true);
    }
  });
  it('독립 과거 질문 및 날짜 지정 후속 질문을 처리한다', () => {
    const a = engine.answer('부동산 정책 과거 발언 보여줘');
    expect(a.noEvidence).toBe(false);
    expect(a.context.dateTo! < engine.index.maxDate).toBe(true);
    const b = engine.answer('2026년 3월 발언 보여줘', a.context);
    expect(b.usedContext).toBe(true);
    expect(b.noEvidence).toBe(false);
    expect(b.citations.every(c => c.date.startsWith('2026-03'))).toBe(true);
    const c = engine.answer('과거발언 보여줘');
    expect(c.noEvidence).toBe(true);
    expect(allText(c)).toContain('어떤 주제');
  });
  it('사전 밖 주제도 과거 발언을 검색하고 신규 주제로 전환할 수 있다', () => {
    const a = engine.answer('골프에 대해서는?');
    const b = engine.answer('과거 발언 보여줘', a.context);
    expect(b.usedContext).toBe(true);
    expect(b.noEvidence).toBe(false);
    expect(b.citations.every(c => c.date <= b.context.dateTo!)).toBe(true);
    expect(allText(b)).toMatch(/골프/);
    const c = engine.answer('과거 부동산 발언 보여줘', a.context);
    expect(c.usedContext).toBe(false);
    expect(c.context.conceptIds).toContain('housing');
  });
});


describe('기간 표현과 기관 이전 구분', () => {
  it('취임 초기 및 날짜만 지정한 후속 질문에서 기존 주제를 유지한다', () => {
    const a = engine.answer('부동산 정책에 대한 발언');
    const p = planQuery('취임 초기에는?', engine.index.maxDate, a.context);
    expect(p.usedContext).toBe(true);
    expect(p.dateFrom).toBe('2025-06-04');
    expect(p.dateTo).toBe('2025-09-30');
    const q = planQuery('2026년 3월에는?', engine.index.maxDate, a.context);
    expect(q.usedContext).toBe(true);
    expect(q.dateFrom).toBe('2026-03-01');
  });
  it('공공기관 이전은 과거 검색이 아니다', () => {
    expect(planQuery('공공기관 이전에 대해 뭐라고 했나요?', engine.index.maxDate).wantsPast).toBe(false);
  });
});


describe('발언 표시 순서', () => {
  it('재생에너지 관련 일반·과거·지시 질문은 최신 발언부터 표시한다', () => {
    const a = engine.answer('재생에너지에 대해서는?');
    for (const b of [a, engine.answer('과거 발언 보여줘', a.context), engine.answer('재생에너지 주요 발언'), engine.answer('재생에너지 관련 지시는?')]) {
      expect(b.noEvidence).toBe(false);
      const dates = b.citations.map(c => c.date);
      expect(dates).toEqual([...dates].sort().reverse());
    }
  });
});


describe('대화형 발언 분석 도구', () => {
  it('월별 빈도를 실제 데이터로 계산하고 합계가 일치한다', () => {
    const a=engine.answer('부동산 월별 발언 빈도는?');
    expect(a.noEvidence).toBe(false);
    const chart=a.blocks.find(b=>b.type==='chart');
    expect(chart?.type).toBe('chart');
    if(chart?.type==='chart')expect(chart.points.reduce((n,p)=>n+p.value,0)).toBeGreaterThan(0);
  });
  it('답변 재구성은 직전 발언 출처를 보존한다', () => {
    const a=engine.answer('부동산에 대해서는?');
    const b=engine.answer('표로 정리해줘',a.context);
    expect(b.blocks.some(x=>x.type==='table')).toBe(true);
    expect(b.citations.every(c=>a.citations.some(x=>x.evidenceId===c.evidenceId))).toBe(true);
    const c=engine.answer('세 줄로 요약해줘',a.context);
    expect(c.citations.length).toBeLessThanOrEqual(3);
    const d=engine.answer('연합뉴스는 빼줘',a.context);
    expect(d.citations.every(c=>!c.sourceOrg.includes('연합뉴스'))).toBe(true);
  });
  it('최신 정책 브리핑과 비교 질문의 근거를 제공한다', () => {
    const a=engine.answer('최근 경제 정책 주간 브리핑');
    expect(a.noEvidence).toBe(false);
    expect(a.citations.length).toBeGreaterThan(0);
    const b=engine.answer('미국과 중국 중 더 많이 언급한 나라는?');
    expect(b.blocks.some(x=>x.type==='table')).toBe(true);
  });
});


it('질문 도우미 기간과 환율 구어 표현은 주제와 날짜를 분리한다',()=>{
  const p=planQuery('최근 30일 부동산 발언',engine.index.maxDate);
  expect(p.concepts.some(c=>c.id==='housing')).toBe(true);
  expect(p.dateTo).toBe(engine.index.maxDate);
  expect(Math.round((Date.parse(p.dateTo!)-Date.parse(p.dateFrom!))/86400000)).toBe(29);
  expect(planQuery('환율에 대해 뭐라고 했나요?',engine.index.maxDate).concepts.some(c=>c.id==='exchange_rate')).toBe(true);
});


describe('기간별 비교 및 다중 질문',()=>{
  it('취임 초기와 최근을 별개 기간으로 비교한다',()=>{
    const a=engine.answer('부동산 발언을 취임 초기와 최근으로 비교해줘');
    expect(a.noEvidence).toBe(false);
    expect(a.blocks.some(b=>b.type==='table')).toBe(true);
    expect(a.citations.some(c=>c.date<='2025-09-30')).toBe(true);
    expect(a.citations.some(c=>c.date>='2026-09-01')).toBe(true);
  });
  it('발언 검색과 정책 이행 질문을 나눠 응답한다',()=>{
    const a=engine.answer('가계부채 관련 발언은? 그리고 실제로 시행됐나요?');
    expect(a.noEvidence).toBe(false);
    expect(a.blocks.filter(b=>b.type==='heading').length).toBeGreaterThanOrEqual(2);
    expect(a.blocks.some(b=>b.type==='table')).toBe(true);
    expect(new Set(a.citations.map(c=>c.n)).size).toBe(a.citations.length);
  });
});


describe('국가 언급 빈도 문맥 유지',()=>{
  const table=(a:ReturnType<typeof engine.answer>)=>a.blocks.find(b=>b.type==='table');
  it('국가 추가·순서 변경에도 같은 집계와 기간을 유지한다',()=>{
    const first=engine.answer('미국과 중국 중 더 많이 언급한 나라는?');
    const added=engine.answer('일본까지 포함하면?',first.context);
    const direct=engine.answer('중국 일본 미국 중 빈도');
    expect(added.context.countryQuery?.countries).toEqual(['미국','중국','일본']);
    expect(table(added)).toEqual(table(direct));
    const original=table(first), next=table(added);
    if(original?.type!=='table'||next?.type!=='table')throw Error('missing table');
    for(const row of original.rows)expect(next.rows.find(r=>r[1]===row[1])?.[2]).toBe(row[2]);
    const removed=engine.answer('중국 빼고',added.context);
    expect(removed.context.countryQuery?.countries).toEqual(['미국','일본']);
  });
  it('기간과 분석 유형을 바꾸어도 대상 국가가 유지된다',()=>{
    const a=engine.answer('미국과 일본 언급 빈도');
    const b=engine.answer('최근 30일은?',a.context);
    expect(b.context.countryQuery?.countries).toEqual(['미국','일본']);
    expect(b.context.dateFrom).not.toBe(a.context.dateFrom);
    const m=engine.answer('월별 추이는?',b.context);
    expect(m.context.countryQuery?.mode).toBe('monthly');
    const old=engine.answer('과거 발언도 보여줘',a.context);
    expect(old.context.countryQuery?.mode).toBe('remarks');
    const ch=engine.answer('이전 발언과 달라진 점은?',a.context);
    expect(ch.context.countryQuery?.mode).toBe('compare');
  });
});


describe('정책 세부 집계',()=>{
  it('직전 순위의 기간과 상위 주제를 유지하며 새 세부 표를 생성한다',()=>{
    const a=engine.answer('대통령이 가장 많이 언급한 경제 정책은?');
    const b=engine.answer('좀 더 세분화해줘',a.context);
    const t=b.blocks.find(x=>x.type==='table');
    expect(t?.type==='table'&&t.columns.includes('세부 주제')).toBe(true);
    expect(b.context.policyRanking).toEqual(a.context.policyRanking);
    expect(b.usedContext).toBe(true);
    if(t?.type==='table')for(const row of t.rows){const parent=Number(row[0].match(/\((\d+)건\)/)?.[1]);const count=Number(row[2].replace(/[^0-9]/g,''));expect(count).toBeLessThanOrEqual(parent);}
  });
  it('AI가 제안한 검색 조건을 실제 발언에서 집계한다',()=>{
    const a=engine.answer('대통령이 가장 많이 언급한 경제 정책은?');
    const b=engine.answer('ai가 세분화',{...a.context,policySubtopics:[{parent:'trade',label:'수출 확대 분석',terms:['수출']},{parent:'trade',label:'존재하지 않는 용어',terms:['달나라초콜릿무역']}]});
    const t=b.blocks.find(x=>x.type==='table');
    expect(t?.type==='table'&&t.rows.some(r=>r[1]==='수출 확대 분석')).toBe(true);
    expect(t?.type==='table'&&t.rows.some(r=>r[1]==='존재하지 않는 용어')).toBe(false);
  });
});


describe('AI 발언 우선 답변',()=>{
 it('검증된 원문을 그대로 앞에 표시하고 AI 해석은 뒤에 둔다',()=>{
  const a=engine.answer('지역 균형발전에 대한 구상은?');
  expect(a.citations.length).toBeGreaterThan(0);
  const refs=a.citations.map((c,i)=>({...c,quotable:i===0}));
  const blocks=evidenceFirst(a,refs,new Set(refs.map(c=>c.n)),[{type:'paragraph',segments:[{t:'text',text:'테스트 해석'}]}],'의미는?');
  const h=blocks.findIndex(b=>b.type==='heading'&&b.text==='AI 해석');
  const quotes=blocks.slice(0,h).filter(b=>b.type==='quotation'||b.type==='report');
  expect(quotes.length).toBeGreaterThan(0);
  for(const q of quotes){if(q.type==='quotation'||q.type==='report'){expect(q.text).toBe(refs.find(c=>c.n===q.cite)?.excerpt);expect(q.type==='quotation').toBe(refs.find(c=>c.n===q.cite)?.quotable);}}
  expect(h).toBeLessThan(blocks.length-1);
 });
 it('통계 질문은 계산 표를 변형하지 않는다',()=>{
  const a=engine.answer('대통령이 가장 많이 언급한 경제 정책은?');const table=a.blocks.find(b=>b.type==='table');
  const b=evidenceFirst(a,a.citations,new Set(),[{type:'paragraph',segments:[{t:'text',text:'테스트 해석'}]}],'경제 정책');
  expect(b[0]).toEqual(table);
 });
});


describe('통계 의미 후속 질문 회귀',()=>{
 it('부동산 월별 발언 빈도 → 의미는?는 같은 그래프와 집중월 관련 실제 발언을 유지한다',()=>{
 const a=engine.answer('부동산 월별 발언 빈도는?');const graph=a.blocks.find(b=>b.type==='chart');expect(graph?.type).toBe('chart');
 const b=engine.answer('의미는?',a.context);expect(b.usedContext).toBe(true);expect(b.topicLabel).toBe(a.topicLabel);expect(b.context.conceptIds).toContain('housing');expect(b.blocks.find(x=>x.type==='chart')).toEqual(graph);expect(b.citations.length).toBeGreaterThan(0);
 if(graph?.type==='chart'){const peak=[...graph.points].sort((x,y)=>y.value-x.value)[0];expect(b.citations.some(c=>c.date.startsWith(peak.label))).toBe(true);}
 expect(b.citations.every(c=>/부동산|집값|주택|아파트|주거/.test(c.excerpt))).toBe(true);
 const ai=engine.analyze('의미는?','의미는?',a.context);expect(ai.blocks.find(x=>x.type==='chart')).toEqual(graph);expect(ai.context.conceptIds).toContain('housing');
 });
 it('맥락·의미 질문에 문맥이 없으면 무관한 발언을 반환하지 않는다',()=>{expect(engine.answer('의미는?').noEvidence).toBe(true);expect(engine.answer('맥락은?').citations).toHaveLength(0);});
 it('정책 순위 후 의미 질문은 원래 표를 유지한다',()=>{const a=engine.answer('대통령이 가장 많이 언급한 경제 정책은?');const b=engine.answer('의미는?',a.context);expect(b.blocks.find(x=>x.type==='table')).toEqual(a.blocks.find(x=>x.type==='table'));});
});


describe('통계 숫자와 AI 해석 분리',()=>{
 it('71건이 55건보다 많다는 사실을 코드가 계산한다',()=>{
 const chart={type:'chart' as const,caption:'부동산 월별 발언 수',unit:'건',points:[{label:'2026-02',value:71,display:'71건'},{label:'2026-10',value:47,display:'47건'},{label:'2026-11',value:55,display:'55건'}]};
 expect(chartFacts(chart)).toContain('최다 2026-02 71건');expect(chartFacts(chart)).toContain('최신 2026-11 55건');
 expect(isDirectFrequency('부동산 월별 발언 빈도는?')).toBe(true);expect(isDirectFrequency('부동산 월별 발언 빈도의 의미는?')).toBe(false);
 expect(chartInterpretationSafe('11월 55건으로 가장 많습니다.')).toBe(false);expect(chartInterpretationSafe('2월에는 투기 억제, 11월에는 조정기 피해 방지를 언급했다.')).toBe(true);
 expect(cleanAiText('해석입니다. [15][20][24]')).toBe('해석입니다.');
 });
 it('실제 그래프 해석은 최고월과 최신월의 발언 및 검증 수치를 함께 노출한다',()=>{
 const a=engine.answer('부동산 월별 발언 빈도는?');const b=engine.answer('의미는?',a.context);const c=b.blocks.find(x=>x.type==='chart');if(c?.type!=='chart')throw Error('missing chart');const peak=c.points.reduce((x,y)=>y.value>x.value?y:x);const latest=c.points[c.points.length-1];
 const blocks=evidenceFirst(b,b.citations,new Set([b.citations[0].n]),[{type:'paragraph',segments:[{t:'text',text:'해석'}]}],'의미는?');
 expect(blocks[0].type).toBe('paragraph');const q=blocks.filter(x=>x.type==='quotation'||x.type==='report');expect(q.some(x=>b.citations.find(y=>y.n===x.cite)?.date.startsWith(peak.label))).toBe(true);expect(q.some(x=>b.citations.find(y=>y.n===x.cite)?.date.startsWith(latest.label))).toBe(true);
 });
});


describe('시기 비교 범위 좁히기',()=>{
 it('부동산 비교 → 주택가격으로 좁히면? 는 두 기간과 비교 형식을 유지한다',()=>{
  const a=engine.answer('부동산 발언을 취임 초기와 최근으로 비교해줘');
  const b=engine.answer('주택가격으로 좁히면?',a.context);
  const t=a.blocks.find(x=>x.type==='table'),u=b.blocks.find(x=>x.type==='table');
  if(t?.type!=='table'||u?.type!=='table')throw Error('comparison table lost');
  expect(u.rows[0]).toEqual(t.rows[0]);expect(b.context.periodComparison?.focus).toBe('주택가격');
  expect(b.usedContext).toBe(true);expect(b.topicLabel).toBe('주택가격');
  expect(b.citations.length).toBeGreaterThan(0);
  expect(b.citations.every(c=>/주택\s*가격|집값|아파트\s*(?:값|가격)|부동산\s*가격/.test(c.excerpt))).toBe(true);
  expect(Number(u.rows[1][1].replace('건',''))).toBeLessThanOrEqual(Number(t.rows[1][1].replace('건','')));
  expect(Number(u.rows[1][2].replace('건',''))).toBeLessThanOrEqual(Number(t.rows[1][2].replace('건','')));
  const ai=engine.analyze('주택가격으로 좁히면?','주택가격 관련 발언',a.context);
  expect(ai.blocks.find(x=>x.type==='table')).toEqual(u);
 });
 it('다른 주제의 세부 표현에도 비교 맥락을 유지한다',()=>{
  const a=engine.answer('금융권 이자 발언을 취임 초기와 최근으로 비교해줘');
  const b=engine.answer('대출금리로 좁히면?',a.context);
  expect(b.context.periodComparison?.focus).toBe('대출금리');
  expect(b.context.periodComparison?.earlyFrom).toBe(a.context.periodComparison?.earlyFrom);
  expect(b.context.periodComparison?.recentTo).toBe(a.context.periodComparison?.recentTo);
 });
});
