import { paragraphText } from '../engine/streamPlan';
import type { AnswerBlock } from '../engine/types';

/** Measure the actual wrap positions once before paint, with the final fonts,
 * Korean line breaks, quote indentation and inline source buttons in place.
 * Only the original prose consumes a character offset. */
export function measureLines(container: HTMLElement, blocks: AnswerBlock[]) {
  const lines = new Map<number, number[]>();
  const nodes = container.querySelector('.lee-answer')?.children;
  if (!nodes || nodes.length !== blocks.length || !container.clientWidth) return lines;
  const range = document.createRange();
  blocks.forEach((block, i) => {
    if (!['paragraph', 'report', 'quotation', 'uncertainty_notice'].includes(block.type)) return;
    const original = 'text' in block ? block.text : paragraphText(block);
    const paragraphs = nodes[i].matches('p') ? [nodes[i]] : Array.from(nodes[i].querySelectorAll('p'));
    const ends: number[] = [];
    let offset = 0;
    let top: number | undefined;
    for (const p of paragraphs) {
      for (const node of Array.from(p.childNodes)) {
        if (node.nodeType !== Node.TEXT_NODE || offset >= original.length) continue;
        const s = node.textContent || '';
        const at = original.indexOf(s, offset);
        // Ignore artificial quotation marks and spaces between citations.
        if (at < offset || at > offset + 1 || !s.trim()) continue;
        let start = 0;
        while (start < s.length) {
          // Find the last character on this visual line without remeasuring
          // every character. No DOM writes occur during this pass.
          const y = (j: number) => {
            range.setStart(node, j);
            range.setEnd(node, j + 1);
            return range.getBoundingClientRect().top;
          };
          const current = y(start);
          if (top !== undefined && Math.abs(current - top) > 4 && at + start > 0) ends.push(at + start);
          top = current;
          let lo = start + 1, hi = s.length;
          while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (Math.abs(y(mid) - current) > 4) hi = mid;
            else lo = mid + 1;
          }
          start = lo;
        }
        offset = at + s.length;
      }
    }
    if (offset === original.length) lines.set(i, [...ends, original.length]);
  });
  return lines;
}
