import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { createEngine } from '../src/engine';
import { sourceRequest } from '../src/engine/naturalSearch';
import { planQuery } from '../src/engine/queryIntent';
import { scoreEvidence } from '../src/engine/resultReranker';
import { pickDisplaySentences } from '../src/engine/evidenceFilter';
import { TEMPLATE_LIBRARY } from '../src/engine/responseTemplates';
import { answerText, snapshotHash, readSnapshot } from '../src/engine/shareAnswer';

const corpus = JSON.parse(fs.readFileSync('public/data/search_corpus.json', 'utf8'));
const engine = createEngine({ paragraphs: corpus.paragraphs, trackers: [], stats: [] });
const scopeOf = (topic: string) => engine.topicReport(topic).timeline;

describe('자연어 검색과 실제 근거', () => {
  it.each(['공식 자료에서', '공식 자료에서만'])('%s 조건 전체를 검색어와 분리한다', cue => {
    const { source, text } = sourceRequest(cue + ' 야당 발언');
    expect(source).toBe('official');
    expect(text.trim()).toBe('야당 발언');
  });

  it('금리와 방향이 한 문장에 있어야 하며 별도 문장의 임금 인상은 인용하지 않는다', () => {
    const sample = corpus.paragraphs.find((p: { attribution: string }) => p.attribution === 'direct');
    const paragraphs = [
      '한국은행의 기준금리를 살펴봤습니다. 내년 최저임금을 인상할 예정입니다.',
      '한국은행이 기준금리를 3%에서 3.25%로 인상했습니다.',
    ].map((text, i) => ({
      ...sample, id: 'RATE-' + i + '-P01', doc_id: 'RATE-' + i, text, quotes: [text],
    }));
    const local = createEngine({ paragraphs, trackers: [], stats: [] });
    const plan = planQuery('금리 인상에 대해 뭐라고 했어?', local.index.maxDate);
    const results = scoreEvidence(local.index, plan);
    expect(results.flatMap(({ ev, matchedTerms }) => pickDisplaySentences(ev, matchedTerms).sentences))
      .toEqual([paragraphs[1].text]);
  });

  it('인용 한 대목을 검색 범위 전체의 건수로 표현하지 않는다', () => {
    const intros = TEMPLATE_LIBRARY.filter(t => t.slot === 'intro_single');
    expect(intros.length).toBeGreaterThan(0);
    for (const t of intros) expect(t.text).not.toMatch(/(?:한|1)\s*건|유일|하나뿐|많지 않/);
  });

  it.each([
    ['이재명 대통령은 금리에 대해 뭐라고 말했어?', '금리'],
    ['대통령이 금리 얘기한 적 있어?', '금리'],
    ['요즘 금리 관련해서 뭐라 그랬지', '금리'],
    ['금리에 대한 이재명 대통령의 입장이 궁금해', '금리'],
    ['야당에 대해 어떤 얘길 했나', '야당'],
    ['야당은 어떻게 생각해?', '야당'],
    ['수능에 대한 입장은 뭐야?', '수능'],
    ['수능 얘기 좀 찾아줘', '수능'],
    ['이재명 대통령이 주거 정책에 관해 무슨 얘기를 했나요?', '주거'],
    ['양자컴퓨터에 대해 언급한 적 있어?', '양자컴퓨터'],
  ])('%s', (question, keyword) => {
    const a = engine.answer(question);
    expect(a.topicLabel).toBe(keyword);
    expect(a.citations.length).toBeGreaterThan(0);
    expect(a.citations.every(c => c.excerpt.includes(keyword))).toBe(true);
  }, 30000);

  it.each(['금리', '야당', '수능'])('%s의 언급 횟수·최초·최근은 실제 주제 목록 기준', (term) => {
    const dates = scopeOf(term).map(row => row.date).sort();
    const a = engine.answer(term+' 얘기를 몇 번이나 했어?');
    expect(answerText(a)).toContain(dates.length.toLocaleString('ko-KR')+'건');
    const first = engine.answer('그 얘기 처음 한 게 언제야?', a.context);
    expect(first.citations[0]?.date).toBe(dates[0]);
    const last = engine.answer('제일 최근은?', first.context);
    expect(last.citations[0]?.date).toBe(dates.at(-1));
  }, 60000);

  it('같은 발언이 다음 날 다시 실려도 최근 언급일을 바꾸지 않는다', () => {
    const sample = corpus.paragraphs.find((p: { attribution: string }) => p.attribution === 'direct');
    const text = '금리 인상이 가계와 중소기업에 끼치는 영향을 종합적으로 점검해야 합니다.';
    const paragraphs = ['2026-03-01', '2026-03-02'].map((date, i) => ({
      ...sample, date, id: 'DUP-' + i + '-P01', doc_id: 'DUP-' + i, text, quotes: [text],
    }));
    const local = createEngine({ paragraphs, trackers: [], stats: [] });
    const timeline = local.topicReport('금리').timeline;
    expect(timeline.map(row => row.date)).toEqual(['2026-03-01']);
    const count = local.answer('금리 얘기를 몇 번이나 했어?');
    expect(answerText(count)).toContain('1건');
    const recent = local.answer('제일 최근은?', count.context);
    expect(recent.citations[0]?.date).toBe('2026-03-01');
    const narrowed = local.answer('2026년 3월 2일 금리 언급은 언제야?');
    expect(narrowed.citations[0]?.date).toBe('2026-03-02');
  });

  it('이전 답변의 표본 밖에서 검색하고 새 주제에서는 출처와 기간을 초기화한다', async () => {
    const a = engine.answer('2026년 11월에 수능에 대해 뭐라고 말했어?');
    const b = engine.answer('그중 SNS는?', a.context);
    expect(b.usedContext).toBe(true);
    expect(b.scope).toMatchObject({from: '2026-11-01', to:'2026-11-30', sources:'sns'});
    expect(b.citations.length).toBeGreaterThan(0);
    expect(b.citations.every(c => c.kindLabel.includes('SNS') && c.excerpt.includes('수능'))).toBe(true);
    const replay = engine.answer(b.resolvedQuery);
    expect(replay.scope).toEqual(b.scope);
    expect(replay.citations.map(c=>c.evidenceId)).toEqual(b.citations.map(c=>c.evidenceId));
    const c = engine.answer('그럼 야당은?', b.context);
    expect(c.usedContext).toBe(false);
    expect(c.topicLabel).toBe('야당');
    expect(c.scope?.sources).toBe('all');
    expect(c.citations.every(row => row.excerpt.includes('야당'))).toBe(true);
    const restored = await readSnapshot(await snapshotHash(b));
    expect(restored?.scope).toEqual(b.scope);
  }, 30000);

  it('일치하는 자료가 없는 기간·출처·문구에서 범위를 넓히지 않는다', () => {
    const a = engine.answer('2025년 11월 수능 얘기해줘');
    expect(a.citations.length).toBeGreaterThan(0);
    const restricted = engine.answer('그중 SNS는?', a.context);
    expect(restricted.scope).toMatchObject({from:'2025-11-01',to:'2025-11-30',sources:'sns'});
    expect(restricted.noEvidence).toBe(true);
    expect(restricted.citations).toHaveLength(0);
    const invented = engine.answer('부동산 관련 “없는신규정책999”이라는 발언 있어?');
    expect(invented.citations).toHaveLength(0);
    const invalid = engine.answer('2025년 2월 30일에 부동산 얘기한 적 있어?');
    expect(invalid.citations).toHaveLength(0);
    expect(answerText(invalid)).toContain('날짜');
    expect(planQuery('대통령이 무슨 얘기를 했어?',engine.index.maxDate).needsTopic).toBe(true);
  });

  it('지정한 문장과 출처를 확인한다', () => {
    for (const q of ['수능 보는 학생들한테 뭐라고 했어?', '전세 사기 피해자한테 한 말이 궁금해']) {
      const a = engine.answer(q);
      expect(a.citations.length).toBeGreaterThan(0);
      expect(a.citations.every(c => q.includes('수능') ? /수능/.test(c.excerpt) && /수험|응시생/.test(c.excerpt)
        : /전세\s*사기/.test(c.excerpt) && c.excerpt.includes('피해자'))).toBe(true);
    }
    const b = engine.answer('부동산 발언 중 SNS에 쓴 글만 보여줘');
    expect(b.scope?.sources).toBe('sns');
    expect(b.citations.length).toBeGreaterThan(0);
    expect(b.citations.every(c => c.kindLabel.includes('SNS'))).toBe(true);
  });
});
