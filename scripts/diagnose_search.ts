/**
 * 검색 누락 진단: 특정 자료가 답변에 나오지 않을 때 어느 단계에서 탈락했는지 출력한다.
 * 실행: npx vite-node scripts/diagnose_search.ts "질문" DOC-20261129-0004 [--live]
 */
import fs from 'node:fs';
import path from 'node:path';
import { validateCorpus } from '../src/engine/speakerValidator';
import { createEngine } from '../src/engine';
import { planQuery } from '../src/engine/queryIntent';
import { scoreEvidence } from '../src/engine/resultReranker';
import { selectEvidence } from '../src/engine/evidenceFilter';

const [query, docId] = process.argv.slice(2);
const live = process.argv.includes('--live');
if (!query || !docId) {
  console.log('사용법: npx vite-node scripts/diagnose_search.ts "질문" 문서ID [--live]');
  process.exit(1);
}
const ROOT = path.resolve(__dirname, '..');
const read = (p: string) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf-8'));
const line = (stage: string, ok: boolean, note = '') => console.log(`${ok ? '통과' : '탈락'} | ${stage}${note ? ` | ${note}` : ''}`);

(async () => {
  const processed = read('data/processed/paragraphs.json').filter((p: any) => p.doc_id === docId);
  const docs = read('data/processed/documents.json');
  const doc = (Array.isArray(docs) ? docs : docs.documents || []).find((d: any) => d.doc_id === docId);
  line('정제·문서화', !!doc, doc ? `${doc.speech_date} · ${doc.speech_type} · ${doc.source_org}` : '처리된 문서 목록에 없음 (원본 수집 또는 정제 단계 확인)');
  line('대통령 발언 문단 추출', processed.length > 0, `${processed.length}문단`);
  const corpus = read('public/data/search_corpus.json').paragraphs;
  const inCorpus = corpus.filter((p: any) => p.doc_id === docId);
  line('검색 코퍼스 포함', inCorpus.length > 0, inCorpus.length ? `분야: ${Array.from(new Set(inCorpus.flatMap((p: any) => p.cat))).join(', ')}` : '');
  const { evidence } = validateCorpus(corpus);
  const ev = evidence.filter((e) => e.docId === docId);
  line('발언자 검증', ev.length > 0, `${ev.length}/${inCorpus.length}문단 통과`);
  const eng = createEngine({ paragraphs: corpus, trackers: read('public/data/tracker.json').policies, stats: [] });
  const plan = planQuery(query, eng.index.maxDate, null);
  console.log(`      질문 해석: 의도=${plan.intent} · 검색모드=${plan.rankMode} · 개념=${plan.concepts.map((c) => c.id).join(',') || '없음'} · 핵심어=${plan.residualTerms.join(',') || '없음'}`);
  const scored = scoreEvidence(eng.index, plan);
  const mine = scored.map((s, i) => ({ s, rank: i + 1 })).filter((x) => x.s.ev.docId === docId);
  line('관련성 관문·최소 관련성', mine.length > 0, mine.length ? '' : '개념 핵심 표현·핵심어 불일치 또는 최고 관련성 대비 35% 미만');
  for (const { s, rank } of mine.slice(0, 5)) {
    console.log(`      ${s.ev.id} 순위 ${rank}/${scored.length} · 관련성 ${s.relN.toFixed(0)} · 최신성 ${s.fresh.toFixed(0)} · 신뢰도 ${(s.ev.trust * 100).toFixed(0)} · 종합 ${s.final.toFixed(1)} · 일치 ${s.matchedTerms.join(',')}`);
  }
  const { selected } = selectEvidence(scored, plan);
  const used = selected.filter((s) => s.ev.docId === docId || s.alsoIn.some((a) => a.docId === docId));
  line('답변 근거 선정', used.length > 0, used.length ? used.map((u) => u.ev.id).join(', ') : `선정된 근거: ${selected.map((s) => s.ev.date).join(', ')}`);
  const deployed = fs.existsSync(path.join(ROOT, 'docs/data/search_corpus.json')) && fs.readFileSync(path.join(ROOT, 'docs/data/search_corpus.json'), 'utf-8').includes(docId);
  line('빌드 산출물(docs/) 반영', deployed);
  if (live) {
    const r = await fetch('https://raspos.github.io/lee-gpt/data/version.json?t=' + Date.now()).then((x) => x.json()).catch(() => null);
    line('배포 사이트 데이터 버전', !!r, r ? `자료 ${r.data_until}까지 · ${r.corpus_hash}` : '확인 실패');
  }
})();
