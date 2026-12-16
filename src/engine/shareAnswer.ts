import type { AnswerBlock, ComposedAnswer, InlineSegment } from './types';

type Scope = NonNullable<ComposedAnswer['scope']>;
type SharedSource = { n: number; evidenceId: string; date: string; label: string; url: string; excerpt: string };
export interface AnswerSnapshot {
  question: string;
  topic: string;
  scope: Scope;
  body: string;
  sources: SharedSource[];
}

export function scopeLabel(topic: string, scope: Scope): string {
  const label = { all: '공식 자료와 언론 보도', official: '공식 자료만', direct: '대통령 직접 발언·작성만', sns: '공식 SNS만', speech: '공식 발언록만', briefing: '대통령실 브리핑만', news: '뉴스만' }[scope.sources];
  return `${topic} · ${scope.from} ~ ${scope.to} · ${label} · 자료 기준일 ${scope.asOf}`;
}

export function queryHash(query: string, officialOnly = false) {
  return `ask?q=${encodeURIComponent(query)}${officialOnly ? '&source=official' : ''}`;
}

// Stream offsets count only prose. Keep each reference next to the words it
// belongs to, including when a Korean particle immediately follows it.
export function inlineParts(segments: InlineSegment[], end = -1): InlineSegment[] {
  const parts: InlineSegment[] = [];
  let remaining = end < 0 ? Infinity : end;
  for (const segment of segments) {
    if (segment.t === 'cite') {
      if (parts[parts.length - 1]?.t === 'cite') parts.push({ t: 'text', text: ' ' });
      parts.push(segment);
    } else if (segment.text.length > remaining) {
      if (remaining) parts.push({ t: 'text', text: segment.text.slice(0, remaining) });
      break;
    } else if (segment.text) {
      parts.push(segment);
      remaining -= segment.text.length;
    }
  }
  return parts;
}

function inlineText(segments: InlineSegment[]): string {
  return inlineParts(segments).map(s => s.t === 'text' ? s.text : `[${s.n}]`).join('');
}

function blockText(b: AnswerBlock): string {
  switch (b.type) {
    case 'paragraph': return inlineText(b.segments);
    case 'heading': case 'uncertainty_notice': return b.text;
    case 'quotation': return b.text.split('\n').map(l => `“${l}”`).join(' ') + ` [${b.cite}]`;
    case 'report': return `${b.text} [${b.cite}]`;
    case 'bullet_list': return b.items.map(row => '• ' + inlineText(row)).join('\n');
    case 'chart': return [b.caption, ...b.points.map(p => `${p.label} ${p.display}`), b.note].filter(Boolean).join('\n');
    case 'table': return [b.caption, b.columns.join(' | '), ...b.rows.map(r => r.join(' | ')), b.note].filter(Boolean).join('\n');
    case 'link_row': return '';
  }
}

export const answerText = (a: ComposedAnswer) => a.blocks.map(blockText).filter(Boolean).join('\n\n');

// The hash is self-contained even after a corpus update. Never serialize the
// turn, analysis plan, previous questions, AI history or candidate pool.
export function snapshotOf(a: ComposedAnswer): AnswerSnapshot {
  if (!a.scope) throw new Error('자료 기준일을 확인할 수 없습니다.');
  return {
    question: a.query, topic: a.topicLabel, scope: a.scope, body: answerText(a),
    sources: a.citations.map(c => ({
      n: c.n, evidenceId: c.evidenceId, date: c.date, url: c.url, excerpt: c.excerpt,
      label: `${c.kindLabel} · ${c.attributionLabel} · ${c.title}`,
    })),
  };
}

// Bound both the URL and decompression. Snapshots are untrusted, user-shared
// text. The read-only viewer never sends them to a model or executes a plan.
const MAX_BYTES = 256 * 1024;
async function transform(data: Uint8Array, compressor: CompressionStream | DecompressionStream) {
  const reader = new Blob([data]).stream().pipeThrough(compressor).getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MAX_BYTES) {
      await reader.cancel();
      throw new Error('공유 답변이 너무 깁니다.');
    }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export async function snapshotHash(a: ComposedAnswer): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(snapshotOf(a)));
  if (raw.length > MAX_BYTES) throw new Error('공유 답변이 너무 깁니다.');
  const gzip = typeof CompressionStream !== 'undefined';
  const bytes = gzip ? await transform(raw, new CompressionStream('gzip')) : raw;
  let bin = '';
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return `answer/1${gzip ? 'z' : 'u'}/${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

const isString = (s: unknown): s is string => typeof s === 'string';
const isDate = (s: unknown) => isString(s) && /^\d{4}-\d{2}-\d{2}$/.test(s);
function validSource(c: SharedSource) {
  if (!c || !Number.isInteger(c.n) || !isDate(c.date) || ![c.url, c.label, c.evidenceId, c.excerpt].every(isString)) return false;
  const u = new URL(c.url);
  return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
    /^(?:www\.)?(?:president\.go\.kr|korea\.kr|yna\.co\.kr|x\.com|twitter\.com)$/.test(u.hostname);
}

export async function readSnapshot(hash: string): Promise<AnswerSnapshot | null> {
  try {
    if (hash.length > 2 * MAX_BYTES) return null;
    const m = /^answer\/1([zu])\/([a-zA-Z0-9_-]+)$/.exec(hash);
    if (!m) return null;
    const bytes = Uint8Array.from(atob(m[2].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    if (bytes.length > MAX_BYTES) return null;
    const raw = m[1] === 'z' ? await transform(bytes, new DecompressionStream('gzip')) : bytes;
    const a: AnswerSnapshot = JSON.parse(new TextDecoder().decode(raw));
    if (![a.topic, a.question, a.body].every(isString) || !a.scope ||
      ![a.scope.from, a.scope.to, a.scope.asOf].every(isDate) ||
      !['all', 'direct', 'official', 'sns', 'speech', 'briefing', 'news'].includes(a.scope.sources) ||
      !Array.isArray(a.sources) || !a.sources.every(validSource)) return null;
    return a;
  } catch {
    return null;
  }
}
