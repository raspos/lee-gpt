/**
 * Timeline topic expansion from speaker-validated, deduplicated evidence.
 * Run after data updates and on source-only builds; never synthesize statements.
 */
import fs from 'node:fs';
import path from 'node:path';
import { validateCorpus } from '../src/engine/speakerValidator';
import { buildSegments } from '../src/engine/eventBuilder';
import { hasTerm } from '../src/engine/normalize';
import { CONCEPTS, type TermSpec } from '../src/engine/conceptLexicon';
import type { SearchParagraph, TimelineDomain, TimelineEvent, TrackedPolicy } from '../src/types';

const pub = path.resolve(__dirname, '../public/data');
const read = (name: string) => JSON.parse(fs.readFileSync(path.join(pub, name), 'utf8'));
const corpus: SearchParagraph[] = read('search_corpus.json').paragraphs;
const taxonomy: { categories: { major: string; keywords: string[] }[] } = read('taxonomy.json');
const tracker: TrackedPolicy[] = read('tracker.json').policies;
const previous: { domains: TimelineDomain[] } = read('timelines.json');
const { evidence } = validateCorpus(corpus);
const { segments } = buildSegments(evidence);
const byId = new Map(evidence.map(e => [e.id, e]));
const latest = evidence.reduce((max, e) => e.date > max ? e.date : max, '2025-06-04');
const months = [...new Set(evidence.map(e => e.date.slice(0,7)))].sort();
const shift = (d: string, days: number) => new Date(Date.parse(d) + days * 86400000).toISOString().slice(0,10);
const recentStart = shift(latest, -29);
const priorStart = shift(latest, -59);
const lastFourMonths = new Date(Date.UTC(Number(latest.slice(0,4)), Number(latest.slice(5,7)) - 4, 1)).toISOString().slice(0,10);
const year = latest.slice(0,4);

type Topic = { slug: string; name: string; group: string; majors: string[]; concepts?: string[]; terms?: TermSpec[] };
const topics: Topic[] = [
  {slug:'real-estate',name:'부동산',group:'경제·금융',majors:['부동산'],terms:['부동산','집값','주택','주택시장','주택가격','아파트','전세','월세','전월세','주거','다주택','공적주택','공공주택','공공임대','임대주택','매입임대','재건축','재개발','신도시','택지','분양','종부세','종합부동산세']},
  {slug:'housing-supply',name:'주택 공급·재건축',group:'경제·금융',majors:['부동산'],terms:['주택공급','공적주택','공공주택','공공임대','임대주택','매입임대','재건축','재개발','신도시','택지',['주택','인허가'],['주택','착공'],['주택','공급'],['아파트','공급'],['부동산','공급']]},
  {slug:'rent',name:'전월세·주거 안정',group:'경제·금융',majors:['부동산'],concepts:['rent']},
  {slug:'finance',name:'금융',group:'경제·금융',majors:['금융']},
  {slug:'exchange-rates',name:'환율·금리',group:'경제·금융',majors:['금융','경제'],concepts:['base_rate'],terms:['환율','원화 가치','외환시장','달러당','통화정책','원화값','달러 강세']},
  {slug:'household-debt',name:'가계부채·서민금융',group:'경제·금융',majors:['금융'],concepts:['household_debt','inclusive_finance','debt_relief']},
  {slug:'productive-finance',name:'생산적 금융',group:'경제·금융',majors:['금융'],concepts:['productive_finance']},
  {slug:'capital-market',name:'자본시장',group:'경제·금융',majors:['자본시장']},
  {slug:'fiscal',name:'재정·조세',group:'경제·금융',majors:['재정·조세']},
  {slug:'economy',name:'경제성장·물가',group:'경제·금융',majors:['경제']},
  {slug:'ai-semiconductor',name:'AI·반도체',group:'산업·지역·에너지',majors:['AI·과학기술','산업'],concepts:['ai','semiconductor']},
  {slug:'industry',name:'산업·기업',group:'산업·지역·에너지',majors:['산업']},
  {slug:'regional-balance',name:'지역 균형발전',group:'산업·지역·에너지',majors:['지역']},
  {slug:'energy',name:'에너지·환경',group:'산업·지역·에너지',majors:['에너지·환경']},
  {slug:'nuclear',name:'원전·재생에너지',group:'산업·지역·에너지',majors:['에너지·환경'],concepts:['nuclear','renewable']},
  {slug:'labor',name:'노동·일자리',group:'사회·민생',majors:['노동']},
  {slug:'basic-society',name:'기본사회·복지',group:'사회·민생',majors:['복지']},
  {slug:'healthcare',name:'보건·의료',group:'사회·민생',majors:['보건·의료']},
  {slug:'education',name:'교육',group:'사회·민생',majors:['교육']},
  {slug:'population',name:'저출생·인구',group:'사회·민생',majors:['인구']},
  {slug:'culture-sports',name:'문화·체육',group:'사회·민생',majors:['문화·체육']},
  {slug:'safety',name:'안전·재난',group:'사회·민생',majors:['안전·재난']},
  {slug:'diplomacy-trade',name:'외교·통상',group:'외교·국정',majors:['외교·통상']},
  {slug:'us-relations',name:'한미 관계·관세',group:'외교·국정',majors:['외교·통상'],concepts:['us','tariff_talks']},
  {slug:'defense-security',name:'국방·안보',group:'외교·국정',majors:['국방·안보']},
  {slug:'governance',name:'행정·사법',group:'외교·국정',majors:['행정·사법']},
];

// Normalise Korean multiword expressions without permitting short substring false matches.
function termHit(text: string, term: string): boolean {
  if (hasTerm(text, term)) return true;
  if (term.length < 4 || !/^[가-힣\s]+$/.test(term)) return false;
  const spaced = term.replace(/\s/g, '').split('').join('\\s*');
  return new RegExp(spaced).test(text);
}
function hits(text: string, specs: TermSpec[]): string[] {
  return specs.filter(t => (Array.isArray(t) ? t.every(k => termHit(text,k)) : termHit(text,t)))
    .map(t => Array.isArray(t) ? t.join('·') : t);
}

type Row = { date: string; id: string; event: TimelineEvent; terms: string[] };
function topWords(rows: Row[], n: number) {
  const counts = new Map<string,number>();
  for (const r of rows) for (const k of new Set(r.terms)) counts.set(k,(counts.get(k)||0)+1);
  return [...counts].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0],'ko')).slice(0,n).map(([keyword,count])=>({keyword,count}));
}
function compare(a: Row[], b: Row[], label_a: string, label_b: string) {
  return {label_a,label_b,count_a:a.length,count_b:b.length,
    directives_a:a.filter(r=>r.event.is_directive).length,directives_b:b.filter(r=>r.event.is_directive).length,
    top_keywords_a:topWords(a,6).map(k=>k.keyword),top_keywords_b:topWords(b,6).map(k=>k.keyword),
    sample_quote_a:a[0]?.event.quote || '',sample_quote_b:b[0]?.event.quote || '',
    sample_quotable_a:a[0]?.event.quotable ?? false,sample_quotable_b:b[0]?.event.quotable ?? false};
}
const domains: TimelineDomain[] = topics.map(t => {
  const old = previous.domains.find(d=>d.slug===t.slug);
  const concepts = CONCEPTS.filter(c=>t.concepts?.includes(c.id));
  const specific = !!(t.concepts?.length || t.terms?.length);
  const specs: TermSpec[] = specific ? [...concepts.flatMap(c=>c.core),...(t.terms||[])] :
    taxonomy.categories.filter(c=>t.majors.includes(c.major)).flatMap(c=>c.keywords);
  const rows: Row[] = [];
  for (const s of segments) {
    if (!specific && !s.cats.some(c=>t.majors.includes(c))) continue;
    const members = s.members.map(id=>byId.get(id)!).sort((a,b)=>b.trust-a.trust);
    let best: {e:typeof evidence[number]; text:string; terms:string[]; quotable:boolean} | undefined;
    for (const e of members) {
      for (const [pool,quotable] of [[e.quoteSentences,true],[e.reportSentences,false]] as const) {
        for (const text of pool) {
          if (text.length < 8) continue;
          // A topic mentioned only in the setup to a separate aside is not the topic of the remark.
          const aside = !quotable ? text.match(/질문에\s*답하다(?:가)?\s+(.+)/) : null;
          const terms = hits(aside ? aside[1] : text,specs);
          if (!terms.length) continue;
          if (!best || e.trust > best.e.trust || (e.trust === best.e.trust && (terms.length > best.terms.length || (terms.length===best.terms.length && quotable && !best.quotable)))) best={e,text,terms,quotable};
        }
      }
    }
    if (!best) continue;
    const {e,text,terms,quotable}=best;
    rows.push({date:s.date,id:s.id,terms,event:{doc_id:e.docId,speech_date:s.date,title:e.p.title,event_name:e.p.event,speech_type:e.p.type,quote:text,quotable,keywords:terms,is_directive:e.p.dir,directive_types:e.p.dir_types,mentioned_orgs:e.p.orgs,mentioned_numbers:e.p.nums,deadlines:e.p.dl,url:e.p.url,source_org:e.p.src}});
  }
  rows.sort((a,b)=>b.date.localeCompare(a.date) || Number(b.event.is_directive)-Number(a.event.is_directive) || b.terms.length-a.terms.length);
  const first=rows[rows.length-1]?.event;
  const monthCounts=new Map<string,number>();
  for (const r of rows) monthCounts.set(r.date.slice(0,7),(monthCounts.get(r.date.slice(0,7))||0)+1);
  // One representative remark per document in the visible stream; counts remain segment-based.
  const seen = new Set<string>();
  const events=rows.filter(r=>{if(seen.has(r.event.doc_id))return false;seen.add(r.event.doc_id);return true}).map(r=>r.event);
  const related=tracker.filter(p=>specific && concepts.length ? concepts.some(c=>c.tracker?.includes(p.policy_id)) : t.majors.includes(p.policy_major))
    .map(p=>({policy_id:p.policy_id,title:p.title,current_stage:p.current_stage,first_directive_date:p.first_directive_date,policy_announced_date:p.policy_announced_date,ministries:p.ministries}));
  return {slug:t.slug,name:t.name,group:t.group,majors:t.majors,total_speeches:rows.length,directive_speeches:rows.filter(r=>r.event.is_directive).length,
    first_speech:first?{doc_id:first.doc_id,speech_date:first.speech_date,title:first.title,quote:first.quote,url:first.url}:null,
    key_instruments:old?.key_instruments||[],repeated_keywords:topWords(rows,24),monthly_frequency:months.map(month=>({month,count:monthCounts.get(month)||0})),
    events,related_policies:related,comparisons:{
      early_vs_recent:compare(rows.filter(r=>r.date<='2025-09-30'),rows.filter(r=>r.date>=lastFourMonths),'취임 초기 (2025.06~09)','최근 4개월'),
      h1_vs_h2_2026:compare(rows.filter(r=>r.date>=year+'-01-01'&&r.date<=year+'-06-30'),rows.filter(r=>r.date>=year+'-07-01'),year+'년 상반기',year+'년 하반기'),
      '30d_vs_prev':compare(rows.filter(r=>r.date>=priorStart&&r.date<recentStart),rows.filter(r=>r.date>=recentStart),'직전 30일','최근 30일')
    }};
});
if(domains.some(d=>!d.events.length)) throw new Error('Empty timeline topics: '+domains.filter(d=>!d.events.length).map(d=>d.slug).join(', '));
fs.writeFileSync(path.join(pub,'timelines.json'),JSON.stringify({updated_at:latest,domains,methodology:'발언자 검증 및 중복 병합된 발언에서 주제별 핵심어가 실제 나타나는 문장만 집계합니다. 여러 주제에 중복 집계될 수 있으며, 타임라인 목록은 문서별 대표 발언입니다.'}));
console.log('Timeline topics:',domains.map(d=>d.name+': '+d.total_speeches+' / '+d.events.length).join(' | '));
