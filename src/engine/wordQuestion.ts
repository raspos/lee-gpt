import { sourceRequest } from './naturalSearch';

type WordQuestion = {
  term: string;
  at?: string;
  days?: number;
  source?: 'all' | 'official' | 'speech' | 'sns' | 'briefing' | 'news';
};

// Only a specific day with a comparison cue is a split point. A month, a
// calendar range or a date of a speech must stay with the ordinary search.
const boundary = /(?:20\d{2}\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일|20\d{2}[./-]\d{1,2}[./-]\d{1,2}\.?)\s*(?:을\s*)?(?:기준으로\s*)?(?:전후|이?전과\s*이?후|기준으로)/;
const unsupportedPeriod = /\d+\s*(?:년|월|일(?!제|자리)|주|개월|달|분기|시간)|\d[./-]\d|최근|지난|이번|올해|작년|내년|어제|오늘|요즘|취임\s*(?:초|전|후|이후)|(?:연|월|주|일|분기)별|(?:^|\s)(?:이전|이후)(?=\s|$)|부터|까지|전후/;
const quoted = /“([^”]+)”|‘([^’]+)’|"([^"]+)"|'([^']+)'/;
const placeholder = '\uE000';
const noun = /\s*(?:(?:이?라는|이?란|이?라고\s*하는)\s*)?(?:단어|표현|낱말|용어|키워드|말)(?:을|를|의|은|는|이|가|로)?$/;
const deictic = /^(?:이|그|해당|앞의|방금|방금\s*그|앞서\s*말한)$/;

/** Route a request for one literal expression, not a general topic or a count of policy statements. */
export function parseWordQuestion(raw: string, fallback?: string): WordQuestion | null {
  if (!raw || raw.length > 300 || raw.includes(placeholder)) return null;
  let q = raw.trim().replace(/\s+/g, ' ').replace(/[.?!？。]+$/, '').trim();
  const result: WordQuestion = { term: '' };
  // Protect quoted phrases such as “SNS” or “4.5일제” from filter parsing.
  const match = q.match(quoted);
  const literal = match?.slice(1).find(Boolean)?.trim();
  if (match) q = q.replace(quoted, placeholder);
  if (/[“”‘’"']/.test(q)) return null;

  const point = q.match(boundary);
  if (point) {
    const [year, month, day] = point[0].match(/\d+/g)!.map(Number);
    const iso = new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
    if (iso !== [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-')) return null;
    result.at = iso;
    q = q.replace(boundary, ' ');
  }
  const span = q.match(/(?:최근|지난)\s*(\d+)\s*일(?:간|\s*동안|에)?|(?:^|\s)(?:각\s*)?(\d+)\s*일(?:간|씩)?(?=\s|$)/);
  if (span) {
    const days = Number(span[1] || span[2]);
    if ((!span[1] && !result.at) || ![7, 30, 90, 180].includes(days)) return null;
    result.days = days;
    q = q.replace(span[0], ' ');
  }
  q = q.replace(/(?:전후|앞뒤)\s*(?=(?:(?:사용|언급)\s*)?(?:맥락|문맥|빈도|횟수))/g, '')
    .replace(/(빈도|횟수)\s+(맥락|문맥)/, '$1와 $2');
  if (unsupportedPeriod.test(q)) return null;

  const all = /(?:전체|모든)\s*(?:자료|출처)(?:에서|로|만)?/;
  if (all.test(q)) {
    result.source = 'all';
    q = q.replace(all, ' ');
  }
  const { source, text } = sourceRequest(q);
  if (source) {
    if (result.source || source === 'direct' || sourceRequest(text).source) return null;
    result.source = source;
    q = text;
  }

  // Strip only a question ending. The expression itself must remain literal.
  q = q.trim().replace(/\s+/g, ' ')
    .replace(/^(?:이재명\s*)?대통령(?:님)?(?:이|은|께서|의)\s+/, '')
    .replace(/\s*(?:알려|보여|비교해|분석해|정리해|찾아|살펴봐|보고\s*싶어)\s*(?:줘|줘요|주세요|줄래|줄래요)?$/, '')
    .replace(/\s*어떻게\s*(?:달라졌|변했|바뀌었)(?:어|나요|는지|어요)$/, '')
    .replace(/\s*(?:변화|비교|분석|추이|좀)$/, '').trim();
  const metric = q.match(/(?:사용|언급|등장|쓰인|쓴|사용한|언급한)?\s*(?:빈도|횟수|맥락|문맥)(?:\s*(?:와|과|및|랑|·|,)\s*(?:사용|언급|등장)?\s*(?:맥락|문맥|빈도|횟수))?(?:은|는|을|를|이|가)?$/);
  const verbal = q.match(/(?:어떤\s*(?:맥락|문맥)에서|얼마나\s*자주|몇\s*번)\s*(?:쓰|쓴|썼|쓰였|사용|언급|등장)(?:했|했었|하|됐|되|한|된)?(?:어|나요|나|니|지|는지|는가|습니까|어요)?$/);
  const cue = metric || verbal;
  if (!cue || cue.index === undefined) return null;
  let term = q.slice(0, cue.index).trim();
  const named = noun.test(term);
  const explicit = !!literal || named || !!result.at;
  if (!explicit && !/^(?:사용|언급|등장|쓰인|쓴|어떤|얼마나\s*자주\s*(?:쓰|썼|사용))/.test(cue[0].trim())) return null;
  if (named) term = term.replace(noun, '').trim();
  if (literal) {
    if (!/^(?:단어\s*|표현\s*)?\uE000(?:을|를|의|은|는|이|가)?$/.test(term)) return null;
    term = literal;
  } else if (deictic.test(term) || !term) {
    if (!fallback || (!named && !/^(?:사용|언급|등장)/.test(cue[0].trim()))) return null;
    term = fallback.trim();
  } else {
    if (/(?:와|과|및|또는|하고)\s|[·,／/]|발언의|관련\s|정책의|그중|[?？]/.test(term) || term.split(' ').length > 4) return null;
    if (cue[0].trim().startsWith('쓰인')) term = term.replace(/[이가]$/, '');
    if (!/(?:주의|정의|합의|의의|회의|논의|동의)$/.test(term)) term = term.replace(/의$/, '');
    term = term.replace(/[을를은는]$/, '').trim();
  }
  if (!term || term.includes(placeholder) || term.length > 60) return null;
  return { ...result, term };
}
