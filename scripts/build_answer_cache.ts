/**
 * Precompute fixed question answers using the same validated search engine.
 * Runs before every production build, after any scheduled corpus update.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createEngine } from '../src/engine';
import { buildCountryDataset } from '../src/engine/countryQuery';
import { buildSegments } from '../src/engine/eventBuilder';
import { SUGGESTED_QUESTIONS } from '../src/engine/suggestedQuestions';
import type { ComposedAnswer } from '../src/engine/types';

const pub = path.join(process.cwd(), 'public', 'data');
const read = (name: string) => JSON.parse(fs.readFileSync(path.join(pub, name), 'utf8'));
const corpus = read('search_corpus.json');
const engine = createEngine({
  paragraphs: corpus.paragraphs || [],
  trackers: read('tracker.json').policies || [],
  stats: read('stats_verification.json').indicators || [],
});
const key = (q: string) => q.trim().replace(/\s+/g, ' ').replace(/[?？]+$/, '').trim();
const questions = [...new Set([
  '대통령이 가장 많이 언급한 경제 정책은?',
  ...SUGGESTED_QUESTIONS.map(s => s.q),
  '가계부채 관련 발언은? 그리고 실제로 시행됐나요?',
])];
const answers: Record<string, ComposedAnswer> = Object.create(null);
for (const q of questions) {
  const t0 = Date.now();
  const answer = engine.answer(q, null);
  answers[key(q)] = answer;
  console.log(`[answer-cache] ${Date.now() - t0}ms ${q}`);
}
const out = path.join(pub, 'answer_cache.json');
const tmp = out + '.tmp';
fs.writeFileSync(tmp, JSON.stringify({ schema: 1, maxDate: engine.index.maxDate, generatedAt: new Date().toISOString(), answers }));
fs.renameSync(tmp, out);
console.log(`[answer-cache] ${questions.length} questions, ${fs.statSync(out).size} bytes`);

const countryData = buildCountryDataset(engine.index.evidence, buildSegments(engine.index.evidence).segmentOf);
fs.writeFileSync(path.join(pub, 'country_mentions.json'), JSON.stringify(countryData));
console.log('[country-mentions] generated from validated corpus');
