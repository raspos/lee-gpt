import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { buildStreamUnits, visibility } from '../src/engine/streamPlan';
import type { AnswerBlock } from '../src/engine/types';
import { AnswerRenderer } from '../src/components/chat/AnswerRenderer';

const blocks: AnswerBlock[] = [
  {type: 'paragraph', segments: [{t: 'text', text: '금리와 대출에 관한 기록'}, {t: 'cite', n: 1}]},
  {type: 'quotation', text: '한 줄\n다음 줄', cite: 1, meta: '원문'},
  {type: 'bullet_list', items: [[{t: 'text', text: '첫 항목'}], [{t: 'text', text: '두 번째 항목'}]]},
  {type: 'table', columns: ['월'], rows: [['첫 행'], ['마지막 행']], note: '자료 기준일'},
];

describe('줄 단위 답변 공개', () => {
  const measured = new Map([[0, [7, 13]], [1, [4, 8]]]);
  const units = buildStreamUnits(blocks, 5200, false, measured);
  function visible(shown: number) {
    return renderToStaticMarkup(<AnswerRenderer blocks={blocks} vis={visibility(units, shown, blocks.length)}
      streaming={shown < units.length} citations={[]} activeCite={null} onCite={() => {}}
      onOpenDocument={() => {}} onNavigate={() => {}} />);
  }
  it('문장 대신 측정된 줄에서 멈추고 인용이 끝나면 출처를 붙인다', () => {
    expect(units.map(u => u.end)).toEqual([7, 13, 4, 8, 1, 2, 1, 2]);
    expect(visible(1)).not.toContain('출처 1 보기');
    expect(visible(2)).toContain('출처 1 보기');
    expect(visible(3)).not.toContain('원문');
    expect(visible(4)).toContain('원문');
  });
  it('목록·표는 한 행씩, 표 주석은 마지막 행과 함께 공개한다', () => {
    expect(visible(5)).toContain('첫 항목');
    expect(visible(5)).not.toContain('두 번째 항목');
    expect(visible(6)).toContain('두 번째 항목');
    expect(visible(7)).toContain('첫 행');
    expect(visible(7)).not.toContain('마지막 행');
    expect(visible(7)).not.toContain('자료 기준일');
    expect(visible(8)).toContain('마지막 행');
    expect(visible(8)).toContain('자료 기준일');
  });
});
