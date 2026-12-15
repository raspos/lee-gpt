import type { DocumentMeta } from '../types';
import type { SourceKind } from './types';

export function sourceKind(doc: Pick<DocumentMeta, 'source_type' | 'source_org' | 'url'>): SourceKind | 'unknown' {
  if (doc.source_type === 'yonhap_news' || /연합뉴스/.test(doc.source_org) || isYonhap(doc.url)) return 'news';
  if (/^(official_x|president_sns_board)$/.test(doc.source_type || '') || /SNS|공식 X/.test(doc.source_org)) return 'sns';
  if (/^(president|koreakr)_speeches$/.test(doc.source_type || '') || /연설문/.test(doc.source_org)) return 'speech';
  if (doc.source_type === 'president_briefings' || /브리핑/.test(doc.source_org)) return 'briefing';
  return 'unknown';
}

export function sourceLabel(kind: string, attribution?: string): string {
  if (kind === 'news') return '언론 보도 인용';
  if (kind === 'briefing') {
    if (attribution === 'reported_indirect') return '공식 브리핑 간접 인용';
    if (attribution === 'reported_quote') return '공식 브리핑 직접 인용';
    return attribution === 'mixed' ? '공식 브리핑 직접·간접 인용' : '공식 브리핑';
  }
  if (kind === 'sns') return '대통령 직접 작성물 · 공식 SNS';
  if (kind === 'speech') return '공식 발언록';
  return '출처 미분류';
}

export function isYonhap(url: string): boolean {
  return /^https?:\/\/(?:[\w-]+\.)*yna\.co\.kr(?:\/|$)/i.test(url);
}

export function sameOutletCount(doc: Pick<DocumentMeta, 'url' | 'secondary_urls'>): number {
  return new Set([doc.url, ...(doc.secondary_urls || [])].filter(isYonhap)).size;
}
