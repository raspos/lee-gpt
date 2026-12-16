import { ExternalLink } from 'lucide-react';
import type { TopicEvidenceQuote, TopicTimelineItem } from '../../engine/topicAnalysis';

export const date = (iso: string) => iso.replace(/-/g, '.');
export const number = (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
export type OpenDocument = (id: string) => void;

export function TopicSource({ item, onOpenDocument }: {
  item: TopicEvidenceQuote | TopicTimelineItem;
  onOpenDocument: OpenDocument;
}) {
  return (
    <div className="tr-source">
      <div className="tr-meta">
        <time dateTime={item.date}>{date(item.date)}</time>
        <span>{item.attributionLabel}</span>
        {'contextCategory' in item && !item.attributionLabel.includes(item.contextCategory) &&
          <span>{item.contextCategory}</span>}
        {'isDirective' in item && item.isDirective && <b>지시</b>}
      </div>
      <p>{item.quotable ? '“' + item.text + '”' : item.text}</p>
      <div className="tr-meta">
        <button type="button" onClick={() => onOpenDocument(item.docId)}>원문 보기</button>
        {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer">
          {item.sourceOrg || item.venue || '출처'} <ExternalLink size={13} aria-hidden />
        </a>}
      </div>
    </div>
  );
}
