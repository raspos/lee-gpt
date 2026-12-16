import { describe, expect, it } from 'vitest';
import { classifyMainInput, CORE_TOPICS, requestedTopic, topicQuestion } from '../src/engine/topicCatalog';

describe('한국어 질문과 주제 화면 구분', () => {
  it.each([
    '수능 보는 학생들한테 뭐라고 했어',
    '야당이랑 협치하자는 얘기 한 적 있어',
    '작년 7월 금리 얘기',
    '그중에 SNS는?',
    '금리 관련 얘기를 몇 번이나 했어?',
    '금리는',
    '금리는요',
    '수능 뭐래',
    '수능 얘기 좀',
    '대출금리 언급했어',
    '금리 인하 발언',
    '수능발언찾아줘',
    '야당 관련 발언 목록',
    '야당에 대한 입장',
    '대통령이 한 말',
    '최근 부동산',
    '2025년 7월 부동산',
    '이전 발언',
    '원문',
    '언제',
    '출처 보여 주세요',
    '공식 자료만',
    '세제 정책만 비교해줘',
    '집값으로 좁히면?',
    '부동산 분석해줘',
    '기준금리 3% 언급',
  ])('자연어 입력을 질문 그대로 전달한다 (%s)', (query) => {
    expect(classifyMainInput(query)).toEqual({ mode: 'ask', query });
  });

  it('등록된 주제의 모든 명칭과 별칭을 유지한다', () => {
    for (const topic of CORE_TOPICS) {
      for (const name of [topic.slug, topic.title, topic.shortLabel, ...topic.aliases]) {
        const decision = classifyMainInput(name);
        expect(decision, name).toMatchObject({ mode: 'topic', topic: { slug: topic.slug } });
      }
    }
  });

  it.each(['야당', '수능', '금리', '금리 인상', '기준금리 3%', '전세 사기', '민생회복 소비쿠폰',
    '의대 증원', '자료 공개', '주택 수요', '동해', '기후 변화', '민주주의'])('명사형 검색어는 주제로 유지한다 (%s)', (term) => {
    expect(classifyMainInput(term).mode).toBe('topic');
  });

  it.each([
    ['주제 분석: 부동산', '부동산 정책'],
    ['주제분석 수능', '수능'],
    ['야당 주제 분석', '야당'],
    ['금리 주제 분석해 줘', '금리'],
    ['부동산에 대한 주제 분석 보여주세요', '부동산 정책'],
    ['민주주의 주제 분석', '민주주의'],
  ])('분석 화면 명령을 주제명에서 분리한다 (%s)', (query, title) => {
    const expected = classifyMainInput(title);
    expect(classifyMainInput(query)).toEqual(expected);
    if (expected.mode === 'topic') expect(requestedTopic(query)).toEqual(expected.topic);
  });

  const topic = { shortLabel: '부동산', title: '부동산 정책' };
  it.each(['수능 보는 학생들한테 뭐라고 했어', '작년 7월 금리 얘기', '야당 입장', '금리 관련 얘기를 몇 번이나 했어?'])(
    '새 질문에 부동산을 덧붙이지 않는다 (%s)', (query) => {
      expect(topicQuestion(query, topic)).toBe(query);
    });
  it.each(['그중에 SNS는?', '이전 발언과 달라진 점은?', '세제 정책만 비교해줘', '집값으로 좁히면?'])(
    '직전 화면을 가리키는 질문에 주제를 한 번만 보완한다 (%s)', (query) => {
      const expanded = topicQuestion(query, topic);
      expect(expanded).toBe('부동산 ' + query);
      expect(topicQuestion(expanded, topic)).toBe(expanded);
    });
});
