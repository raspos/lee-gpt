/** 실제 화면의 줄 단위로 답변을 공개한다. 레이아웃 측정이 불가능할 때만 구절 단위를 쓴다. */
import type { AnswerBlock } from './types';

export interface StreamUnit {
  block: number;
  /** 본문의 글자 수 또는 목록·표의 행 수. -1은 블록 전체 */
  end: number;
  delay: number;
}

export function paragraphText(b: AnswerBlock): string {
  if (b.type !== 'paragraph') return '';
  return b.segments.map((s) => (s.t === 'text' ? s.text : '')).join('');
}

function pushPhraseChunks(
  units: StreamUnit[],
  blockIndex: number,
  text: string,
  baseFirstDelay: number,
  charFactor: number,
  minDelay: number,
  maxDelay: number,
  maxWords = 3,
  maxChars = 15
) {
  const chunks = Array.from(text.matchAll(/\S+\s*/g));
  let end = 0;
  let start = 0;
  let words = 0;
  for (const chunk of chunks) {
    end = (chunk.index ?? end) + chunk[0].length;
    words++;
    if (words >= maxWords || end - start >= maxChars) {
      const len = end - start;
      units.push({
        block: blockIndex,
        end,
        delay: start === 0 ? baseFirstDelay : Math.max(minDelay, Math.min(maxDelay, Math.round(len * charFactor))),
      });
      start = end;
      words = 0;
    }
  }
  if (start < text.length || units.length === 0 || units[units.length - 1].block !== blockIndex) {
    units.push({
      block: blockIndex,
      end: text.length,
      delay: start === 0 ? baseFirstDelay : Math.max(minDelay, 90),
    });
  }
}

export function buildStreamUnits(blocks: AnswerBlock[], maxTotalMs = 5200, mobile = false,
  lines?: Map<number, number[]>): StreamUnit[] {
  const units: StreamUnit[] = [];
  blocks.forEach((b, bi) => {
    if (b.type === 'paragraph' || b.type === 'quotation' || b.type === 'report' || b.type === 'uncertainty_notice') {
      const text = b.type === 'paragraph' ? paragraphText(b) : b.text;
      const ends = lines?.get(bi);
      if (ends?.length && ends[ends.length - 1] === text.length) {
        ends.forEach((end, j) => units.push({ block: bi, end, delay: j === 0 ? 220 : 155 }));
      } else if (mobile) {
        pushPhraseChunks(units, bi, text, 320, 13, 120, 240, 2, 14);
      } else {
        // PC에서도 문장을 한 번에 띄우지 않고 2~3어절 단위로 타이핑하듯 순차 출력
        pushPhraseChunks(units, bi, text, 190, 5.5, 45, 115, 3, 16);
      }
      return;
    }
    if (b.type === 'bullet_list' || b.type === 'table') {
      const n = b.type === 'table' ? b.rows.length : b.items.length;
      for (let end = 1; end <= n; ++end) units.push({ block: bi, end, delay: 165 });
      if (!n) units.push({ block: bi, end: -1, delay: 165 });
    } else if (b.type === 'heading') {
      units.push({ block: bi, end: -1, delay: mobile ? 280 : 180 });
    } else {
      units.push({ block: bi, end: -1, delay: mobile ? 340 : 220 });
    }
  });
  const total = units.reduce((a, u) => a + u.delay, 0);
  if (total > maxTotalMs) {
    const f = maxTotalMs / total;
    units.forEach((u) => (u.delay = Math.floor(u.delay * f)));
  }
  if (units.length) units[0].delay = 0;
  return units;
}

/** 진행 단계(보인 단위 수)에서 각 블록이 얼마나 보이는지 */
export function visibility(units: StreamUnit[], shown: number, blockCount: number): { visible: boolean; end: number }[] {
  const out = Array.from({ length: blockCount }, () => ({ visible: false, end: 0 }));
  for (let i = 0; i < Math.min(shown, units.length); i++) {
    const u = units[i];
    out[u.block].visible = true;
    out[u.block].end = u.end;
  }
  return out;
}
