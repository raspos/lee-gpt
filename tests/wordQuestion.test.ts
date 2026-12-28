import { describe, expect, it } from 'vitest';
import { parseWordQuestion } from '../src/engine/wordQuestion';

describe('문자 그대로의 단어 사용 빈도와 문맥 질문', () => {
  it.each([
    ['권한 사용 빈도', '권한'],
    ['권한의 전후 사용 빈도 맥락', '권한'],
    ['“독재” 전후 사용 빈도와 맥락', '독재'],
    ['권한의 사용 맥락은?', '권한'],
    ['독재라는 단어를 얼마나 자주 썼어?', '독재'],
    ['대통령이 “독재”라는 표현을 몇 번 썼어?', '독재'],
    ['부동산을 어떤 맥락에서 사용했어?', '부동산'],
    ['독재라는 말의 앞뒤 문맥', '독재'],
    ['‘공공기관 지방이전’의 사용 문맥을 알려줘', '공공기관 지방이전'],
    ['민주주의 사용 빈도는?', '민주주의'],
    ['권한이 쓰인 맥락', '권한'],
    ['"4.5일제"의 사용 빈도는?', '4.5일제'],
    ['금리 언급 빈도가 어떻게 달라졌어?', '금리'],
  ])('명시한 표현을 보존한다 (%s)', (query, term) => {
    expect(parseWordQuestion(query, '다른 주제')).toEqual({ term });
  });

  it('직전 표현을 가리킬 때만 관련 질문으로 연결한다', () => {
    expect(parseWordQuestion('이 단어 사용 빈도는?', '권한')).toEqual({ term: '권한' });
    expect(parseWordQuestion('이 단어 사용 빈도는?')).toBeNull();
    expect(parseWordQuestion('맥락은?', '권한')).toBeNull();
  });

  it.each([7, 30, 90, 180])('최근 %i일의 범위를 전달한다', days => {
    expect(parseWordQuestion(`최근 ${days}일간 금리 언급 빈도와 맥락`)).toEqual({ term: '금리', days });
  });

  it('전후의 기준일은 이후 구간 첫날로 전달한다', () => {
    expect(parseWordQuestion('2026년 12월 1일 전후 각 30일간 권한 사용 빈도 비교해 줘'))
      .toEqual({ term: '권한', at: '2026-12-01', days: 30 });
    expect(parseWordQuestion('‘권한’ 2026-12-01 전후 빈도')).toEqual({ term: '권한', at: '2026-12-01' });
  });

  it.each([
    ['공식 자료만 지난 90일간 ‘권한’ 사용 빈도', { term: '권한', source: 'official', days: 90 }],
    ['공식 SNS에서 금리 언급 빈도와 전후 맥락', { term: '금리', source: 'sns' }],
    ['발언록에서 권한 사용 빈도', { term: '권한', source: 'speech' }],
    ['브리핑에서 권한 사용 문맥', { term: '권한', source: 'briefing' }],
    ['뉴스에서만 자유 언급 빈도', { term: '자유', source: 'news' }],
    ['모든 자료에서 ‘SNS’라는 표현의 사용 빈도', { term: 'SNS', source: 'all' }],
  ] as const)('출처 필터와 인용한 단어를 구분한다 (%s)', (query, expected) => {
    expect(parseWordQuestion(query)).toEqual(expected);
  });

  it.each([
    '', '금리', '전세 사기', '부동산 주제 분석', '정책 이행 과정', '부동산 정책이 얼마나 바뀌었어?',
    '금리 관련 얘기를 몇 번이나 했어?', '부동산을 얼마나 자주 언급했어?', '이전 발언과 달라진 점은?',
    '미국과 일본 언급 빈도', '“금리”와 “부동산” 사용 빈도', '주택은 주거 기능이어야 한다는 발언의 맥락은?',
    '2026년 12월 금리 사용 빈도', '2026년 2월 30일 전후 금리 사용 빈도', '지난 3개월 독재 사용 빈도',
    '최근 14일 권한 언급 빈도', '최근 30일과 지난 90일 권한 언급 빈도', '월별 금리 언급 빈도',
    '뉴스에서만 공식 자료만 금리 언급 빈도', '직접 발언만 금리 사용 빈도',
  ])('일반 검색과 지원하지 않는 기간·조건은 기존 경로에 맡긴다 (%s)', query => {
    expect(parseWordQuestion(query, '금리')).toBeNull();
  });
});
