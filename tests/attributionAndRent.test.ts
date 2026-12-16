import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { SearchParagraph } from '../src/types';
import { buildEvents, buildSegments } from '../src/engine/eventBuilder';
import { isCabinetMeeting } from '../src/engine/signalMetrics';
import { validateCorpus, validateParagraph } from '../src/engine/speakerValidator';
import { hasTerm } from '../src/engine/normalize';
import { hasPolicyTerm } from '../src/engine/policyTerms';
import { sourceKind, sourceLabel, sameOutletCount } from '../src/engine/sourceLabels';

function raw(file: string) {
  return JSON.parse(readFileSync(`data/raw/${file}.json`, 'utf8')) as
    { title: string; url: string; paragraphs: string[]; speech_date: string; full_text: string }[];
}

function briefing(name: string, indexes: number[]): SearchParagraph[] {
  const doc = raw('president_briefings').find(d => d.url.endsWith(name))!;
  return indexes.map(index => ({
    id: `${name}-P${index + 1}`, doc_id: name, date: doc.speech_date, type: '국무회의 토론 및 지시',
    title: doc.title, event: doc.title, text: doc.paragraphs[index], speaker: '대통령 인용 브리핑',
    src: '대통령실 홈페이지 (브리핑)', url: doc.url, source_type: 'president_briefings',
    cat: [], quotes: [], kw: [], orgs: [], nums: [], dl: [], dir: false, sub: [], dir_types: [],
  }));
}

describe('공식 X 짧은 글의 화자 재검증', () => {
  const comment: SearchParagraph = {
    id: 'post-P01', doc_id: 'post', date: '2026-11-02', type: '공식 SNS 메시지',
    title: '', event: '', text: '', speaker: '대통령 직접 발언', attribution: 'sns_own',
    source_type: 'official_x', verified_x_comment: true, src: '대통령 공식 X (@Jaemyung_Lee)',
    url: 'https://x.com/Jaemyung_Lee/status/2117088849293881747',
    cat: [], quotes: [], kw: [], orgs: [], nums: [], dl: [], dir: false, sub: [], dir_types: [],
  };

  it.each(['왜 이렇게 되었을까요?', '4년만에 실행중', '약속한 건 꼭 합니다!', '🇹🇷 앙카라에 도착했습니다'])(
    '단독 게시물을 발언과 아카이브에 포함한다 (%s)', text => {
      const { evidence } = validateCorpus([{ ...comment, text }]);
      expect(evidence).toHaveLength(1);
      expect(evidence[0].quoteSentences).toEqual([text]);
      const events = buildEvents(evidence, buildSegments(evidence).segments);
      expect(events).toHaveLength(1);
      expect(events[0].type).toBe('공식 SNS');
    });

  it('기사 제목과 검증 전 문단은 짧은 발언 예외에서 제외한다', () => {
    expect(validateParagraph({ ...comment, text: '4년만에 실행중', verified_x_comment: undefined }).ok).toBe(false);
    expect(validateParagraph({ ...comment, text: '4년만에 실행중', src: '연합뉴스' }).ok).toBe(false);
    expect(validateParagraph({ ...comment, text: '주택 공급 확대 | 다음' }).ok).toBe(false);
    expect(validateParagraph({ ...comment, text: '#대한민국' }).ok).toBe(false);
  });

  it('앞에 붙인 해시태그 때문에 그 뒤에 직접 쓴 발언을 누락하지 않는다', () => {
    const text = '올 상반기에 돌아가실 수도 있었던 849분이 살아계십니다.';
    const { evidence } = validateCorpus([{ ...comment, text: '#사람살리는정부. ' + text }]);
    expect(evidence[0].quoteSentences).toEqual([text]);
  });
});

describe('출처 분류와 대통령 발언 귀속', () => {
  it('주재·작성·실제 발언이 모두 구분되며 비서실장의 인용은 대통령에게 귀속되지 않는다', () => {
    const rows = briefing('2i27wGQS', [0, 1, 2, 3, 4, 5]);
    expect(rows[0].text).toContain('1,200억원');
    expect(validateCorpus(rows).evidence).toHaveLength(0);
    expect(rows.some(isCabinetMeeting)).toBe(false);
    expect(validateParagraph(rows[0], 'pres').ok).toBe(false);
  });
  it('이전 분류가 국무회의였던 수석보좌관회의도 별도로 표시한다', () => {
    const rows = briefing('DUDbJ2gY', [1, 2]);
    const { evidence } = validateCorpus(rows);
    expect(evidence.length).toBeGreaterThan(0);
    expect(rows.some(isCabinetMeeting)).toBe(false);
    const events = buildEvents(evidence, buildSegments(evidence).segments);
    expect(events[0].type).toBe('수석보좌관회의');
    expect(events[0].date).toBe('2026-12-10');
  });
  it('명시적 이어쓰기만 인정하고 타인 주어가 등장하면 귀속을 끊는다', () => {
    const doc = raw('president_briefings').find(d => d.url.endsWith('GEnsQ1U9'))!;
    const i = doc.paragraphs.findIndex(p => p.includes('포인트의 활용'));
    const rows = briefing('GEnsQ1U9', [i - 1, i]);
    const { evidence } = validateCorpus(rows);
    expect(evidence.find(e => e.id === rows[1].id)?.attribution).toBe('reported_indirect');
    expect(validateParagraph(rows[1], null).ok).toBe(false);
    expect(validateParagraph({ ...rows[1], text: '이어 임 실장은 “정책을 추진해 달라”고 당부했습니다.' }, 'pres').ok).toBe(false);
  });
  it('연합뉴스 동일 기사 계열을 독립된 공식 출처로 표기하지 않는다', () => {
    const articles = raw('yonhap_news').filter(d => d.speech_date === '2026-12-13' && d.title.includes('모든 불법투기'));
    expect(articles).toHaveLength(2);
    expect(sameOutletCount({url: articles[0].url, secondary_urls: [articles[1].url]})).toBe(2);
    for (const article of articles) {
      expect(sourceLabel(sourceKind({source_org: '연합뉴스', url: article.url}))).toBe('언론 보도 인용');
    }
    expect(sourceLabel('briefing', 'reported_indirect')).toBe('공식 브리핑 간접 인용');
    expect(sourceLabel('briefing', 'reported_quote')).toBe('공식 브리핑 직접 인용');
  });
  it('주어가 생략된 연속된 브리핑 인용은 앞 문단의 귀속을 확인한다', () => {
    const rows = briefing('d0rBmJE3', [1, 2, 3]);
    const { evidence } = validateCorpus(rows);
    expect(evidence.find(e => e.id === rows[2].id)?.quoteSentences).toContain('주택이 유일한 투자 수단일 경우 주거 불안정이 초래된다');
    expect(validateParagraph(rows[2], null).ok).toBe(false);
    expect(validateParagraph(rows[2], 'other').ok).toBe(false);
  });
});

it('민영화와 실제 영화 언급을 구분한다', () => {
  expect(hasPolicyTerm('주요 인프라의 민영화', '영화')).toBe(false);
  expect(hasPolicyTerm('철도 민영화를 다룬 영화', '영화')).toBe(true);
  expect(hasPolicyTerm('철도 민영화', '민영화')).toBe(true);
});

describe('임대차 정책어 경계', () => {
  it.each(['전세계의 건강', '전 세계에', '전세계를 무대로', '전세기 운항'])('%s', text => {
    expect(hasTerm(text, '전세')).toBe(false);
    expect(hasPolicyTerm(text, '전세')).toBe(false);
  });
  it.each(['전셋값', '전세사기', '전세대출', '전세계약', '전세 계약'])('%s 혼합 사례', term => {
    const text = `전세계에 알린 ${term} 대책`;
    expect(hasTerm(text, '전세')).toBe(true);
    expect(hasPolicyTerm(text, '전세')).toBe(true);
    expect(hasPolicyTerm(text, term)).toBe(true);
    expect(hasPolicyTerm(text, '전세계')).toBe(true);
  });
});
