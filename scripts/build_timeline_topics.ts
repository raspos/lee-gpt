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
  // 1. 경제·금융 (18개)
  {slug:'real-estate',name:'부동산',group:'경제·금융',majors:['부동산'],terms:['부동산','집값','주택','주택시장','주택가격','아파트','전세','월세','전월세','주거','다주택','공적주택','공공주택','공공임대','임대주택','매입임대','재건축','재개발','신도시','택지','분양','종부세','종합부동산세']},
  {slug:'housing-supply',name:'주택 공급·재건축',group:'경제·금융',majors:['부동산'],terms:['주택공급','공적주택','공공주택','공공임대','임대주택','매입임대','재건축','재개발','신도시','택지',['주택','인허가'],['주택','착공'],['주택','공급'],['아파트','공급'],['부동산','공급']]},
  {slug:'rent',name:'전월세·주거 안정',group:'경제·금융',majors:['부동산'],concepts:['rent']},
  {slug:'speculation',name:'부동산 투기·세제',group:'경제·금융',majors:['부동산'],concepts:['speculation']},
  {slug:'house-price-fall',name:'집값 하락·시장 안정',group:'경제·금융',majors:['부동산'],concepts:['house_price_fall']},
  {slug:'finance',name:'금융',group:'경제·금융',majors:['금융']},
  {slug:'interest-profit',name:'대출금리·이자 부담',group:'경제·금융',majors:['금융'],concepts:['interest_profit']},
  {slug:'exchange-rates',name:'환율·금리',group:'경제·금융',majors:['금융','경제'],concepts:['base_rate'],terms:['환율','원화 가치','외환시장','달러당','통화정책','원화값','달러 강세']},
  {slug:'household-debt',name:'가계부채·서민금융',group:'경제·금융',majors:['금융'],concepts:['household_debt','inclusive_finance','debt_relief']},
  {slug:'debt-relief',name:'채무조정·연체 회복',group:'경제·금융',majors:['금융'],concepts:['debt_relief']},
  {slug:'productive-finance',name:'생산적 금융',group:'경제·금융',majors:['금융'],concepts:['productive_finance']},
  {slug:'capital-market',name:'자본시장',group:'경제·금융',majors:['자본시장']},
  {slug:'kospi',name:'코스피·증시',group:'경제·금융',majors:['자본시장'],concepts:['kospi']},
  {slug:'shareholder-governance',name:'상법·주주 보호',group:'경제·금융',majors:['자본시장'],terms:['상법','지배구조','주주','소액주주','주가조작','불공정거래','코리아 디스카운트','코리아 프리미엄','배당','밸류업','물적분할']},
  {slug:'fiscal',name:'재정·예산',group:'경제·금융',majors:['재정·조세'],concepts:['fiscal']},
  {slug:'tax',name:'세제·조세',group:'경제·금융',majors:['재정·조세'],concepts:['tax']},
  {slug:'economy',name:'경제성장·물가',group:'경제·금융',majors:['경제']},
  {slug:'prices',name:'물가·장바구니',group:'경제·금융',majors:['경제'],concepts:['prices']},
  {slug:'collusion',name:'담합·불공정거래',group:'경제·금융',majors:['경제'],concepts:['collusion']},
  {slug:'livelihood',name:'민생경제·소상공인',group:'경제·금융',majors:['경제'],concepts:['livelihood']},

  // 2. 산업·지역·에너지 (16개)
  {slug:'ai-semiconductor',name:'AI·반도체',group:'산업·지역·에너지',majors:['AI·과학기술','산업'],concepts:['ai','semiconductor']},
  {slug:'ai',name:'인공지능(AI)',group:'산업·지역·에너지',majors:['AI·과학기술'],concepts:['ai']},
  {slug:'semiconductor',name:'반도체·클러스터',group:'산업·지역·에너지',majors:['산업','AI·과학기술'],concepts:['semiconductor']},
  {slug:'rnd',name:'과학기술·R&D',group:'산업·지역·에너지',majors:['AI·과학기술'],concepts:['rnd']},
  {slug:'industry',name:'산업·기업',group:'산업·지역·에너지',majors:['산업']},
  {slug:'shipbuilding-defense',name:'조선·방위산업',group:'산업·지역·에너지',majors:['산업','국방·안보'],concepts:['shipbuilding_defense']},
  {slug:'startup',name:'창업·벤처',group:'산업·지역·에너지',majors:['산업'],concepts:['startup']},
  {slug:'regulation',name:'규제 개혁',group:'산업·지역·에너지',majors:['산업'],concepts:['regulation']},
  {slug:'sme',name:'중소·중견기업',group:'산업·지역·에너지',majors:['산업'],concepts:['sme']},
  {slug:'regional-balance',name:'지역 균형발전',group:'산업·지역·에너지',majors:['지역']},
  {slug:'agriculture',name:'농어촌·농업',group:'산업·지역·에너지',majors:['지역'],concepts:['agriculture']},
  {slug:'maritime',name:'북극항로·해양강국',group:'산업·지역·에너지',majors:['지역','산업'],concepts:['maritime']},
  {slug:'energy',name:'에너지·환경',group:'산업·지역·에너지',majors:['에너지·환경']},
  {slug:'nuclear',name:'원전·재생에너지',group:'산업·지역·에너지',majors:['에너지·환경'],concepts:['nuclear','renewable']},
  {slug:'renewable',name:'재생에너지·태양광',group:'산업·지역·에너지',majors:['에너지·환경'],concepts:['renewable']},
  {slug:'power-grid',name:'전력망·전력 인프라',group:'산업·지역·에너지',majors:['에너지·환경'],concepts:['power_grid']},
  {slug:'climate',name:'기후위기·탄소중립',group:'산업·지역·에너지',majors:['에너지·환경'],concepts:['climate']},

  // 3. 사회·민생 (16개)
  {slug:'labor',name:'노동·일자리',group:'사회·민생',majors:['노동']},
  {slug:'industrial-accident',name:'산업재해·일터 안전',group:'사회·민생',majors:['노동','안전·재난'],concepts:['industrial_accident']},
  {slug:'wage-arrears',name:'임금체불',group:'사회·민생',majors:['노동'],concepts:['wage_arrears']},
  {slug:'jobs',name:'고용·일자리',group:'사회·민생',majors:['노동'],concepts:['jobs']},
  {slug:'basic-society',name:'기본사회·복지',group:'사회·민생',majors:['복지']},
  {slug:'welfare',name:'사회안전망·돌봄',group:'사회·민생',majors:['복지'],concepts:['welfare']},
  {slug:'pension',name:'연금·노후',group:'사회·민생',majors:['복지','인구'],concepts:['pension']},
  {slug:'youth',name:'청년·미래세대',group:'사회·민생',majors:['복지','노동'],concepts:['youth']},
  {slug:'transit',name:'대중교통·교통비',group:'사회·민생',majors:['복지'],concepts:['transit']},
  {slug:'healthcare',name:'보건·의료',group:'사회·민생',majors:['보건·의료']},
  {slug:'suicide',name:'자살 예방·정신건강',group:'사회·민생',majors:['보건·의료','복지'],concepts:['suicide']},
  {slug:'education',name:'교육',group:'사회·민생',majors:['교육']},
  {slug:'exam-fairness',name:'수능·시험 공정성',group:'사회·민생',majors:['교육'],concepts:['exam_fairness']},
  {slug:'population',name:'저출생·인구',group:'사회·민생',majors:['인구']},
  {slug:'culture-sports',name:'문화·체육',group:'사회·민생',majors:['문화·체육']},
  {slug:'culture',name:'K-컬처·콘텐츠',group:'사회·민생',majors:['문화·체육'],concepts:['culture']},
  {slug:'sports',name:'체육·스포츠',group:'사회·민생',majors:['문화·체육'],concepts:['sports']},
  {slug:'safety',name:'안전·재난',group:'사회·민생',majors:['안전·재난']},

  // 4. 외교·국정 (18개)
  {slug:'diplomacy-trade',name:'외교·통상',group:'외교·국정',majors:['외교·통상']},
  {slug:'trade',name:'수출·무역',group:'외교·국정',majors:['외교·통상'],concepts:['trade']},
  {slug:'us-relations',name:'한미 관계·관세',group:'외교·국정',majors:['외교·통상'],concepts:['us','tariff_talks']},
  {slug:'china-relations',name:'한중 관계',group:'외교·국정',majors:['외교·통상'],concepts:['china']},
  {slug:'japan-relations',name:'한일 관계',group:'외교·국정',majors:['외교·통상'],concepts:['japan']},
  {slug:'apec',name:'APEC 정상회의',group:'외교·국정',majors:['외교·통상'],concepts:['apec']},
  {slug:'summit-diplomacy',name:'다자·정상외교',group:'외교·국정',majors:['외교·통상'],concepts:['summit_diplomacy']},
  {slug:'overseas-koreans',name:'재외동포',group:'외교·국정',majors:['외교·통상'],concepts:['overseas_koreans']},
  {slug:'defense-security',name:'국방·안보',group:'외교·국정',majors:['국방·안보']},
  {slug:'north-korea',name:'남북관계·한반도 평화',group:'외교·국정',majors:['국방·안보','외교·통상'],concepts:['north_korea']},
  {slug:'veterans',name:'보훈·국가유공자',group:'외교·국정',majors:['국방·안보'],concepts:['veterans']},
  {slug:'governance',name:'행정·사법',group:'외교·국정',majors:['행정·사법']},
  {slug:'prosecution',name:'검찰 개혁',group:'외교·국정',majors:['행정·사법'],concepts:['prosecution']},
  {slug:'judiciary',name:'사법 개혁',group:'외교·국정',majors:['행정·사법'],concepts:['judiciary']},
  {slug:'civil-service',name:'공직사회·적극행정',group:'외교·국정',majors:['행정·사법'],concepts:['civil_service']},
  {slug:'democracy',name:'민주주의·국민주권',group:'외교·국정',majors:['행정·사법'],concepts:['democracy']},
  {slug:'personnel',name:'인사·국민추천제',group:'외교·국정',majors:['행정·사법'],concepts:['personnel']},
  {slug:'crime',name:'치안·범죄 대응',group:'외교·국정',majors:['행정·사법'],concepts:['crime']},
  {slug:'voice-phishing',name:'보이스피싱·스캠',group:'외교·국정',majors:['금융','행정·사법'],concepts:['voice_phishing']},
  {slug:'domestic-violence',name:'가정폭력 대응',group:'외교·국정',majors:['행정·사법'],concepts:['domestic_violence']},
  {slug:'cult',name:'사이비 종교단체',group:'외교·국정',majors:['문화·체육','행정·사법'],concepts:['cult']},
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
    top_keywords_a:topWords(a,12).map(k=>k.keyword),top_keywords_b:topWords(b,12).map(k=>k.keyword),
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
    key_instruments:old?.key_instruments||[],repeated_keywords:topWords(rows,48),monthly_frequency:months.map(month=>({month,count:monthCounts.get(month)||0})),
    events,related_policies:related,comparisons:{
      early_vs_recent:compare(rows.filter(r=>r.date<='2025-09-30'),rows.filter(r=>r.date>=lastFourMonths),'취임 초기 (2025.06~09)','최근 4개월'),
      h1_vs_h2_2026:compare(rows.filter(r=>r.date>=year+'-01-01'&&r.date<=year+'-06-30'),rows.filter(r=>r.date>=year+'-07-01'),year+'년 상반기',year+'년 하반기'),
      '30d_vs_prev':compare(rows.filter(r=>r.date>=priorStart&&r.date<recentStart),rows.filter(r=>r.date>=recentStart),'직전 30일','최근 30일')
    }};
});
if(domains.some(d=>!d.events.length)) throw new Error('Empty timeline topics: '+domains.filter(d=>!d.events.length).map(d=>d.slug).join(', '));
fs.writeFileSync(path.join(pub,'timelines.json'),JSON.stringify({updated_at:latest,domains,methodology:'발언자 검증 및 중복 병합된 발언에서 주제별 핵심어가 실제 나타나는 문장만 집계합니다. 여러 주제에 중복 집계될 수 있으며, 타임라인 목록은 문서별 대표 발언입니다.'}));
console.log('Timeline topics:',domains.map(d=>d.name+': '+d.total_speeches+' / '+d.events.length).join(' | '));
