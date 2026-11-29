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

export function buildStreamUnits(blocks: AnswerBlock[], maxTotalMs = 5200, mobile = false): StreamUnit[] {
  const units: StreamUnit[] = [];
  blocks.forEach((b, bi) => {
    const isFirstOfBlock = true;
    if (mobile && (b.type === 'paragraph' || b.type === 'quotation' || b.type === 'report' || b.type === 'uncertainty_notice')) {
      // Reveal short phrases, including long quoted/report text, instead of flashing entire paragraphs.
      const text = b.type === 'paragraph' ? paragraphText(b) : b.text;
      const chunks = Array.from(text.matchAll(/\S+\s*/g));
      let end = 0;
      let start = 0;
      let words = 0;
      for (const chunk of chunks) {
        end = (chunk.index ?? end) + chunk[0].length;
        words++;
        if (words >= 2 || end - start >= 14) {
          units.push({ block: bi, end, delay: start === 0 ? 340 : Math.max(150, Math.min(270, (end - start) * 14)) });
          start = end;
          words = 0;
        }
      }
      if (start < text.length || !units.length || units[units.length - 1].block !== bi) {
        units.push({ block: bi, end: text.length, delay: start === 0 ? 340 : 180 });
      }
      return;
    }
    if (b.type === 'paragraph') {
      const text = paragraphText(b);
      const sentences = splitSentences(text);
      let cursor = 0;
      sentences.forEach((s, si) => {
        const start = text.indexOf(s, cursor);
        const sentEnd = start >= 0 ? start + s.length : text.length;
        if (s.length > 70) {
          // 긴 문장은 어절 4~5개씩
          const words = s.split(' ');
          let acc = start >= 0 ? start : cursor;
          for (let i = 0; i < words.length; i += 5) {
            const chunk = words.slice(i, i + 5).join(' ');
            acc += chunk.length + (i + 5 < words.length ? 1 : 0);
            units.push({ block: bi, end: Math.min(acc, sentEnd), delay: i === 0 ? (si === 0 && isFirstOfBlock ? 260 : 160) : 70 });
          }
        } else {
          units.push({ block: bi, end: sentEnd, delay: si === 0 ? 260 : 170 });
        }
        cursor = sentEnd;
      });
      if (units.length === 0 || units[units.length - 1].block !== bi) units.push({ block: bi, end: text.length, delay: 220 });
      units[units.length - 1].end = text.length;
    } else if (b.type === 'heading') {
      units.push({ block: bi, end: -1, delay: 320 });
    } else if (b.type === 'quotation' || b.type === 'report') {
      units.push({ block: bi, end: -1, delay: 360 });
    } else {
      units.push({ block: bi, end: -1, delay: 380 });
    }
  });
  const total = units.reduce((a, u) => a + u.delay, 0);
  if (total > maxTotalMs) {
    const f = mobile ? maxTotalMs / total : Math.max(0.3, maxTotalMs / total);
    units.forEach((u) => (u.delay = Math.round(u.delay * f)));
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
