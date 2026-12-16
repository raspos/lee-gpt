import { cleanAiText } from './metricFollowup';
import { formatDateKo } from './normalize';

type Source = { n: number; date: string; excerpt: string };
const ref = /(?:\[\s*(?:출처\s*)?(\d+)\s*\]|【\s*(\d+)\s*】)(?=\s*(?:은|는|이|가|의|을|를|와|과|에서|에선|도|만|에\s))/g;
const money = /(?:\d[\d,]*(?:\.\d+)?\s*[조억만천백십]{1,3}\s*){1,4}(?:\d[\d,]*\s*)?원|\d[\d,]*\s*원/g;
const compact = (s: string) => s.replace(/[,\s]/g, '');
const amounts = (s: string) => (s.match(money) || []).map(compact);
const stage = /(집행|지급|시행|착공|준공|입주|발주|의결|통과|신청)(?:이|을|를|에|이\s*이미|은|까지|도)?\s*(?:이미\s*)?(?:들어[간갔가]|시작(?:했|됐|한|된|하였|되었)|개시(?:했|됐|한|된)|완료(?:했|됐|한|된)|중(?:이|인|입)|했|됐|하였|되었|했다|한\s*상태|된\s*상태)/g;
const notCompleted = /(?:아직|예정|계획|방침|준비|검토|촉구|기대|앞두|앞둔|해야|필요|하라고|하도록|요청|지시|통과되면|미확인|확인(?:할 수 없|되지 않)|하지 않|되지 않)/;
const sentences = (s: string) => s.split(/(?<=[.!?。])\s+|\n+/).map(s => s.trim()).filter(Boolean);

function supported(sentence: string, sources: Source[]) {
  if (/(?:금액|규모)[^.!?]{0,18}(?:다르|달리|차이)/.test(sentence)
      && new Set(sources.flatMap(s => amounts(s.excerpt))).size < 2) return false;
  // Dates in a claim constrain its evidence. Later execution cannot prove earlier execution.
  const period = sentence.match(/(?:(\d{4})년\s*)?(\d{1,2})월(?:\s*(\d{1,2})일)?/);
  const matching = !period ? sources : sources.filter(({ date, excerpt }) => {
    const [year, month, day] = date.split('-');
    return ((!period[1] || period[1] === year) && +period[2] === +month && (!period[3] || +period[3] === +day))
      || compact(excerpt).includes(compact(period[0]));
  });
  if (amounts(sentence).some(value => !matching.some(s => amounts(s.excerpt).includes(value)))) return false;
  if (/확인(?:할 수 없|되지 않|하기 어렵)|단정(?:할 수 없|하기 어렵)|여부는|근거가 없/.test(sentence)) return true;
  for (const claim of sentence.matchAll(stage)) {
    const verb = claim[1];
    const corroborated = matching.some(s => sentences(s.excerpt).some(line => {
      if (!line.includes(verb) || notCompleted.test(line)) return false;
      return Array.from(line.matchAll(stage)).some(m => m[1] === verb)
        || new RegExp(verb + '(?:을|이|에)?\\s*(?:마쳤|이뤄졌|완료[했됐]|개시[했됐])').test(line);
    }));
    if (!corroborated) return false;
  }
  return true;
}

/** Keep independent supported sentences. Never leave the Korean particles of a removed source ID. */
export function groundedText(raw: string, sources: Source[], seen = new Set<string>()): string {
  const kept: string[] = [];
  for (const line of sentences(raw)) {
    let missing = false;
    const expanded = line.replace(ref, (_, n1, n2) => {
      const src = sources.find(s => s.n === +(n1 || n2));
      if (!src) { missing = true; return ''; }
      return formatDateKo(src.date) + ' 발언';
    });
    if (missing || /(?:\]|】)\s*(?:와|과|은|는|을|를|이|가|의|에서)/.test(expanded)) continue;
    const text = cleanAiText(expanded).replace(/발언\s*(와|는|를)(?=\s|$)/g,
      (_, p) => '발언' + ({ 와: '과', 는: '은', 를: '을' } as Record<string, string>)[p])
      .replace(/\s+([,.!?])/g, '$1').trim();
    if (!text || /^(?:와|과|은|는|을|를|에서|의)(?:\s|$)/.test(text)) continue;
    const key = compact(text).replace(/[.?!]/g, '');
    if (!key || seen.has(key) || !supported(text, sources)) continue;
    if (kept.join(' ').length + text.length > 1499) break;
    seen.add(key);
    kept.push(text);
  }
  return kept.join(' ');
}
