/** Use the very same paragraph boundaries, speaker carry and quote checks as search. */
import fs from 'node:fs';
import { validateCorpus } from '../src/engine/speakerValidator';
import type { SearchParagraph } from '../src/types';

const corpus = JSON.parse(fs.readFileSync('public/data/search_corpus.json', 'utf8'));
const rejected: Record<string, string> = {};
const { evidence } = validateCorpus(corpus.paragraphs, (p: SearchParagraph, reason: string) => {
  if (p.dir) rejected[p.id] = reason;
});
const accepted = evidence.filter(e => e.p.dir).map(e => e.id);
process.stdout.write(JSON.stringify({accepted, rejected}));
