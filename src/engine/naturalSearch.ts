import type { SourceKind, ValidatedEvidence } from './types';

export type SearchSource = SourceKind | 'official' | 'direct';
export const SOURCE_LABEL: Record<SearchSource, string> = {
  speech: '공식 발언록', sns: '공식 SNS', briefing: '대통령실 브리핑',
  news: '뉴스', official: '공식 자료', direct: '직접 발언·작성',
};

// Source nouns alone can also be a subject (e.g. 언론 정책). Require a source cue.
const SOURCES: [SearchSource, RegExp][] = [
  ['official', /(?:(?:뉴스|언론\s*보도|기사)(?:는|를|은|을)?\s*(?:빼고|제외하고)|공식\s*자료(?:로만|에서(?:만)?|만|로|에\s*나온))/i],
  ['direct', /(?:대통령(?:이|의)?\s*)?직접\s*(?:발언|쓴\s*글과\s*발언|한\s*말)(?:으로만|만|에서만)/],
  ['sns', /(?:공식\s*)?(?:SNS|에스엔에스|소셜\s*미디어)(?:에서만|에서|에|로만|만|는|글|상에)?(?:\s*(?:직접\s*)?(?:쓴|올린|남긴|게시한|작성한)\s*(?:글|내용|거|것)(?:만|을|은)?)?/i],
  ['briefing', /(?:대통령실\s*)?브리핑(?:으로만|에서만|에서|에\s*나온|만)/],
  ['speech', /(?:공식\s*)?(?:발언록|연설문|연설)(?:으로만|에서만|에서|에\s*나온|만)/],
  ['news', /(?:언론\s*보도|뉴스|기사)(?:로만|에서만|에서|에\s*나온|만)/],
];

export function sourceRequest(q: string): { source?: SearchSource; text: string } {
  for (const [source, pattern] of SOURCES) {
    if (pattern.test(q)) return { source, text: q.replace(pattern, ' ') };
  }
  return { text: q };
}

export function withinSource(e: ValidatedEvidence, source?: SearchSource) {
  if (!source) return true;
  if (source === 'official') return e.kind !== 'news';
  if (source === 'direct') return e.attribution === 'direct' || e.attribution === 'sns_own';
  return e.kind === source;
}

export function recordRequest(q: string) {
  if (/(?:몇\s*(?:번|차례|건)|얼마나\s*(?:자주|많이)|총\s*몇\s*회)/.test(q)
      && /언급|발언|말[을했한]|얘기|이야기|기록|나왔|있어|했어|했나|몇\s*(?:번|건|차례)(?:이야|이니|이나|[?？]|$)/.test(q)
      && !/(?:사고|사건|피해|범죄|거래)\s*(?:가|는)?\s*몇\s*건/.test(q)) return 'count';
  if (/(?:처음|최초|맨\s*먼저|가장\s*먼저|제일\s*먼저|가장\s*오래된)/.test(q)
      && /언제|발언|언급|말[한했]|이야기|얘기|기록|처음[은엔?]/.test(q)) return 'first';
  if (/(?:마지막|가장\s*최근|제일\s*최근|최신|최근).{0,20}(?:언제|[은는][?？]?$)|언제.{0,15}(?:마지막|최근)|(?:마지막|가장\s*최근|제일\s*최근|최신)\s*(?:발언|언급|기록)(?:이|은|을|만)?(?:\s*보여줘)?[?？]?$/.test(q)) return 'latest';
  return undefined;
}

// Remove speech acts from the query only. Keep the corpus and the quoted text intact.
export function contentWords(text: string): string {
  return text
    .replace(/(?:이재명\s*)?대통령(?:님)?(?:께서|이|은|의|에게|한테)?(?=\s|$|[?!])/g, ' ')
    .replace(/(?:관련해서는|관련해서|관련해선|관련된|관련하여|대해서는|대해선|관해서는|관해서|관하여|관해|가지고|놓고)(?=\s|$)/g, ' ')
    .replace(/(?:몇\s*(?:번|차례|건|회)(?:이나|이야|인가요|인지|나|을)?|얼마나\s*(?:많이|자주)|제일\s*(?:먼저|최근)|가장\s*(?:먼저|오래된|최근)|(?:최초|처음)(?:으로|엔|에|은)?|마지막으로|월별\s*(?:발언|언급)?\s*(?:빈도|횟수|추이|건수)?)/g, ' ')
    .replace(/(?:뭐라(?:고|는|던데|고들)?|뭐랬(?:어|나요|지|더라)?|뭐였(?:어|지|나요)|뭐래(?:요)?|무슨|어떤|언제(?:였어|인지|였지|야|예요|인가요)?|어떻게|몇번)/g, ' ')
    .replace(/(?:이야기|얘기|얘길|말씀|언급|발언|말해|말했|말한|말하|강조|밝힌|생각|설명|정리|요약|보여|모아|알려|찾아|검색해|궁금|부탁|그랬|했다고|했던|했었|했는|했을|했더|했어|했나|했지|했대|했죠|했습니까|했을까|했니|한적|있었|없었|있어|있나|있지|없어|없나|있을까|해줘|해주|주세요|줬어|준거|보자|봤어|하셨|했어요|했을때)[가-힣]*(?=\s|$|[?!.？,])/g,
      (word, offset, s) => offset > 0 && /[가-힣]/.test(s[offset-1]) && !/^(?:이야기|얘기|발언|언급|말해|말했|찾아|알려|보여)/.test(word) ? word : ' ')
    .replace(/(^|\s)(?:그\s*중에?서?|그중에서|그중|그때|그럼|그런데|근데|혹시|그러면|그렇다면|아까|관련해|최근엔?|요새|최신|무슨|어떤|있니|있는지|거야|건가요|나온|당시|예전엔?|해요|해주세요|원래|했음|말을|얘길|갖고|주실래요|하던데|한번|요약|간단히|간략히|자세히|중에|중에서|위해서|하겠다고|존재해|여태|지금까지|이라고|라고|이란|했던|하신|제일|한테|에서|대한|관한|어때|처럼|대해|어때요|모아서|봐줘|좀더|썼어|썼나|썼지|올렸어|쓴글|게시글|글만|뉴스만|뿐이야|한건|말이|했다는|나왔어|하셨나요|한걸|어땠어|총|적이)(?=\s|$|[?!.？,])/g,' ')
    .replace(/\s+/g,' ').trim();
}
