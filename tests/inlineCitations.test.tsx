import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AnswerRenderer } from '../src/components/chat/AnswerRenderer';
import { answerToPlainText } from '../src/components/chat/AnswerTurn';
import { readSnapshot, snapshotHash } from '../src/engine/shareAnswer';
import { buildStreamUnits, paragraphText, visibility } from '../src/engine/streamPlan';
import type { AnswerBlock, ComposedAnswer, InlineSegment } from '../src/engine/types';

const cite = (n: number): InlineSegment => ({ t: 'cite', n });
const text = (s: string): InlineSegment => ({ t: 'text', text: s });
const paragraph: AnswerBlock = {
  type: 'paragraph',
  segments: [
    cite(8), text('와 '), cite(10), text('은 금액을 다르게 제시했습니다. '),
    cite(8), cite(9), cite(10), text(' 다음 문장입니다. '), cite(8), cite(10), cite(11),
  ],
};
const expected = '[8]와 [10]은 금액을 다르게 제시했습니다. [8] [9] [10] 다음 문장입니다. [8] [10] [11]';
const answer: ComposedAnswer = {
  query: '금액 비교', resolvedQuery: '금액 비교', topicLabel: '금액', intent: 'compare',
  usedContext: false, noEvidence: false, exactMissing: false, followUps: [],
  blocks: [paragraph],
  citations: [8, 9, 10, 11].map(n => ({
    n, evidenceId: 'e' + n, docId: 'd' + n, date: '2026-01-01', kindLabel: '연설',
    attributionLabel: '직접 발언', title: '발언 ' + n, url: 'https://www.president.go.kr/' + n,
    excerpt: '발언 내용', sourceOrg: '대통령실', venue: '연설', alsoIn: [],
  })),
  scope: { from: '2026-01-01', to: '2026-01-02', asOf: '2026-01-02', sources: 'all' },
  context: { topicLabel: '금액', conceptIds: [], terms: [], orgs: [], intent: 'compare',
    resolvedQuery: '금액 비교', evidenceIds: [] },
  debug: { conceptIds: [], terms: [], candidates: 4, selected: [] },
};

function render(block: AnswerBlock, end = -1, activeCite: number | null = null) {
  return renderToStaticMarkup(<AnswerRenderer blocks={[block]} vis={[{ visible: true, end }]}
    streaming={end >= 0} citations={answer.citations} activeCite={activeCite}
    onCite={() => {}} onOpenDocument={() => {}} onNavigate={() => {}} />);
}

// Selection copy uses real text nodes, not CSS margins, pseudo-elements or aria-labels.
const content = (html: string) => html.replace(/<[^>]+>/g, '');

describe('본문 출처와 복사', () => {
  it('출처가 주어인 문장을 유지하고 연속 출처를 구분한다', async () => {
    expect(content(render(paragraph))).toBe(expected);
    expect(answerToPlainText(answer)).toContain(expected);
    const snapshot = await readSnapshot(await snapshotHash(answer));
    expect(snapshot?.body).toBe(expected);
    expect(snapshot?.sources.map(c => c.n)).toEqual([8, 9, 10, 11]);
  });

  it.each([false, true])('스트리밍 중 표시한 글자와 출처가 사라지지 않는다 (mobile=%s)', mobile => {
    const units = buildStreamUnits([paragraph], 5000, mobile);
    let previous = '';
    for (let i = 1; i <= units.length; i++) {
      const [{ end }] = visibility(units, i, 1);
      const current = content(render(paragraph, end));
      expect(current.startsWith(previous)).toBe(true);
      expect(expected.startsWith(current)).toBe(true);
      const prose = current.replace(/\[\d+\](?: (?=\[\d+\]))?/g, '');
      expect(prose).toBe(paragraphText(paragraph).slice(0, end));
      previous = current;
    }
    expect(previous).toBe(expected);
  });

  it('본문에서 같은 출처를 여러 번 사용해도 설명은 한 번만 연다', () => {
    const html = render(paragraph, -1, 8);
    expect(html.match(/aria-label="출처 8 보기"/g)).toHaveLength(3);
    expect(html.match(/자료 제목: 발언 8/g)).toHaveLength(1);
  });

  it('직접·간접 인용 및 목록에서도 출처 번호를 본문과 구분한다', () => {
    expect(content(render({ type: 'quotation', text: '대책', cite: 8, meta: '' }))).toBe('“대책” [8]');
    expect(content(render({ type: 'report', text: '대책', cite: 9, meta: '' }))).toContain('대책 [9]');
    const list: AnswerBlock = { type: 'bullet_list', items: [[text('근거 '), cite(10), cite(11)]] };
    expect(content(render(list))).toBe('근거 [10] [11]');
    expect(answerToPlainText({ ...answer, blocks: [list] })).toContain('• 근거 [10] [11]');
  });
});
