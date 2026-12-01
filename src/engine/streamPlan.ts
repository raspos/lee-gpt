/**
 * 스트리밍 출력 계획: 미리 완성된 답변 블록을 문장·구절 단위로 나눠 순서와 간격을 정한다.
 * - 짧은 문장: 문장 단위 / 긴 문장: 어절 묶음(구절) 단위
 * - 소제목·인용문·표·그래프: 블록 하나를 한 번에
 * - 문장 간격 100~250ms, 문단 전환 200~400ms, 전체 길이에 따라 자동 축소
 */
import type { AnswerBlock } from './types';
import { splitSentences } from './normalize';

export interface StreamUnit {
  block: number;
  /** paragraph 블록에서 이 단위까지 보이는 글자 수 (다른 블록은 -1 = 전체) */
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

export function buildStreamUnits(blocks: AnswerBlock[], maxTotalMs = 5200, mobile = false): StreamUnit[] {
  const units: StreamUnit[] = [];
  blocks.forEach((b, bi) => {
    if (b.type === 'paragraph' || b.type === 'quotation' || b.type === 'report' || b.type === 'uncertainty_notice') {
      const text = b.type === 'paragraph' ? paragraphText(b) : b.text;
      if (mobile) {
        pushPhraseChunks(units, bi, text, 320, 13, 120, 240, 2, 14);
      } else {
        // PC에서도 문장을 한 번에 띄우지 않고 2~3어절 단위로 타이핑하듯 순차 출력
        pushPhraseChunks(units, bi, text, 190, 5.5, 45, 115, 3, 16);
      }
      return;
    }
    if (b.type === 'heading') {
      units.push({ block: bi, end: -1, delay: mobile ? 280 : 180 });
    } else {
      units.push({ block: bi, end: -1, delay: mobile ? 340 : 220 });
    }
  });
  const total = units.reduce((a, u) => a + u.delay, 0);
  if (total > maxTotalMs) {
    const f = mobile ? maxTotalMs / total : Math.max(0.28, maxTotalMs / total);
    units.forEach((u) => (u.delay = Math.max(24, Math.round(u.delay * f))));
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
