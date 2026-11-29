/**
 * LEE GPT — Web Worker for non-blocking In-Browser BM25 + Synonym + Intent Search
 */
import { executeAskQuery, TaxonomyConfig } from './searchEngine';
import { OfficialStatIndicator, SearchParagraph, TrackedPolicy } from './types';

let corpus: SearchParagraph[] = [];
let taxonomy: TaxonomyConfig | null = null;
let trackerPolicies: TrackedPolicy[] = [];
let statsIndicators: OfficialStatIndicator[] = [];

self.onmessage = (e: MessageEvent) => {
  const { type, payload } = e.data;
  if (type === 'INIT_DATA') {
    corpus = payload.paragraphs || [];
    taxonomy = payload.taxonomy || null;
    trackerPolicies = payload.trackerPolicies || [];
    statsIndicators = payload.statsIndicators || [];
    self.postMessage({ type: 'READY', count: corpus.length });
  } else if (type === 'QUERY') {
    if (!taxonomy || corpus.length === 0) {
      self.postMessage({ type: 'ERROR', message: 'Corpus not initialized' });
      return;
    }
    const result = executeAskQuery(
      payload.query,
      corpus,
      taxonomy,
      trackerPolicies,
      statsIndicators,
      payload.options
    );
    self.postMessage({ type: 'RESULT', result });
  }
};
