/**
 * 발언자 검증 및 데이터 정제
 *
 * 수집 파이프라인이 붙인 speaker/quotes 필드를 그대로 믿지 않고, 검색 시점에 다시 검증한다.
 * (자료는 하루 두 번 자동 갱신되므로 데이터 파일을 직접 고치는 대신 런타임 검증 계층을 둔다.)
 *
 * 1. 공식 SNS: 공유된 언론 기사 제목·발췌, 구분선 아래 붙은 기사, 해시태그, 꺾쇠 표시를 제거하고
 *    대통령이 직접 쓴 합니다체 본문만 남긴다.
 * 2. 연설문: 대통령 본인 발언. 다만 3인칭 보도문이 섞인 문단은 보도문 규칙으로 처리한다.
 * 3. 브리핑·연합뉴스: 따옴표 인용마다 같은 문장에서 그 인용을 지배하는 주어를 찾는다.
 *    대통령 주어가 확인된 인용만 직접 인용으로 허용하고, 다른 사람의 말이나 귀속이 불확실한 인용은 버린다.
 *    따옴표가 없는 문장은 대통령이 주어인 보고 문장일 때만 간접 화법 근거로 남긴다.
 */
import type { SearchParagraph } from '../types';
import { basicClean, fixQuotes, splitSentences } from './normalize';
import type { Attribution, SourceKind, ValidatedEvidence, ValidationResult } from './types';

const MEDIA_NAMES =
  '조선일보|중앙일보|동아일보|한겨레|경향신문|매일경제|한국경제|머니투데이|서울신문|문화일보|세계일보|국민일보|한국일보|파이낸셜뉴스|헤럴드경제|아시아경제|뉴시스|뉴스1|연합뉴스|오마이뉴스|프레시안|노컷뉴스|이데일리|서울경제|전자신문|디지털타임스|아주경제|내일신문|시사IN|한겨레21|SBS|KBS|MBC|JTBC|YTN|MBN|채널A|TV조선|연합뉴스TV|뉴스타파|미디어오늘|경향|한경|매경';

const RE_MEDIA_TAIL = new RegExp(`(\\||｜|-|–|—|·)?\\s*(${MEDIA_NAMES})\\s*$`);
const RE_PORTAL = /[|｜]\s*(다음|네이버|Daum|NAVER)/;
const RE_NEWS_TAG_HEAD =
  /^\s*[\[［【](단독|속보|종합|사설|칼럼|기고|인터뷰|르포|기획|포토|영상|팩트체크|이슈|분석|해설|사진|그래픽|전문|Why|why|오늘의|여론조사)[^\]］】]*[\]］】]/;
const RE_NEWS_TAG_BRAND = /^\s*[\[［【][^\]］】]{1,12}(비즈|뉴스|일보|경제|신문|TV|팩트|칼럼|캐스트|리포트|포커스)[\]］】]/;
const RE_NEWS_TAG_TAIL = /[\[［【][^\]］】]{1,16}(팩트|칼럼|캐스트|단독|기자|뉴스|리포트|시론|데스크|특파원|논단|포럼)[^\]］】]*[\]］】]\s*$/;
const RE_SEPARATOR = /^[\sㅡ—–\-_=~*.·]{3,}$/;
const RE_HONORIFIC_END = /(니다|니까|세요|십시오|어요|아요|해요|예요|이에요|지요|죠|겠습|합시다|읍시다|ㅂ시다|까요|네요|군요|랍니다|래요|게요|봐요|고요|구요|데요|ㄴ데요|니다만|시죠|시길|기를|바랍니다)[.?!…~”"’'>)\]]*$/;
const RE_PLAIN_END =
  /(했다|됐다|였다|이다|한다|된다|있다|없다|늘었다|줄었다|밝혔다|전했다|말했다|나섰다|올랐다|내렸다|섰다|냈다|졌다|않다|됐나|했나|샀나|었다|았다|겠다|란다|는다|ㄴ다|돌파|전망|촉각|논란|비판|우려|급증|급감|확대|추진|검토|발표)[.?!…”"’']*$/;

const PRES_SUBJECT_STRICT = /(이재명\s?대통령|이\s?대통령|李\s?대통령|李\s?대통령이)(은|이|께서|도|의|과|와|에게|이었다|으로부터|만)?/g;
const BARE_PRES = /(^|[\s,“"‘'(])대통령(은|이|께서|도)\s/g;
const BARE_PRES_ALLOWED_PREV =
  /^(이에|특히|또|또한|이어|이어서|한편|아울러|그러면서|이날|당시|이후|그러자|다만|이와|함께|앞서|먼저|끝으로|마지막으로|오늘|어제|전날|회의에서|자리에서|모두발언에서|발언에서|회의를|보고를|받은|들은|마친|주재한|참석한|나선|들어선|방문한)$/;
const OTHER_TITLE =
  '청와대|장관|차관|의원|위원장|총리|대표|사장|회장|교수|대변인|부대변인|수석|실장|비서관|비서실장|청장|원장|총재|주석|국왕|여사|참석자|참석자들|관계자|국무위원|시장|지사|기자|외신|저널|신문|은행들|당국|대사|사무총장|위원|후보|고문|소장|이사장|단장|센터장|변호사|작가|선수|감독|학생|주민|상인|시민|국민|노동자|사장님|어르신|원내대표|당대표|정상|특사|외교관|교육감|판사|검사|청장|구청장|군수|대통령실|정부|여당|야당|민주당|국민의힘|조국혁신당|백악관|국무부|미국|중국|일본';
const OTHER_SUBJECT = new RegExp(`([가-힣A-Za-z·]{1,12}\\s?)(${OTHER_TITLE})(은|는|이|가|도|들은|들이|측은|측이)\\s`, 'g');
const FOREIGN_PRES = /([가-힣A-Za-z·]{2,10})\s?대통령(은|이|도|께서)\s/g;
const REPORT_VERB =
  /(강조했|말했|지시했|주문했|당부했|밝혔|언급했|제안했|점검했|평가했|덧붙였|촉구했|설명했|답했|진단했|지적했|요청했|약속했|물었|주재했|보고받|보고를 받|당부|지시|주문|요구했|꼽았|제시했|소개했|전했|거론했|비판했|우려했|격려했|치하했|칭찬했|사과했|약속|발언했|말씀|피력했|표명했|역설했|호소했|다짐했|예고했|선언했|공언했|천명했)/;
const CONTINUATION_START = /^(이어|이어서|그러면서|또|또한|아울러|특히|이와 함께|덧붙여|그러자|그는|이에|이날|끝으로|마지막으로|다만|한편 이|그러나|하지만)(?=[\s,])/;

export function kindOf(p: SearchParagraph): SourceKind {
  // A reported paragraph must pass quote attribution even if a stale type
  // identifies the source as a personal post or a speech.
  if (/연합뉴스/.test(p.src || '')) return 'news';
  if (/브리핑/.test(p.src || '') && !/연설문/.test(p.src || '')) return 'briefing';
  switch (p.source_type) {
    case 'yonhap_news': return 'news';
    case 'president_briefings': return 'briefing';
    case 'president_speeches':
    case 'koreakr_speeches': return 'speech';
    case 'official_x':
    case 'president_sns_board': return 'sns';
  }
  const s = p.src || '';
  if (/연합뉴스/.test(s)) return 'news';
  if (/X \(@|SNS/.test(s)) return 'sns';
  if (/연설문/.test(s)) return 'speech';
  if (/브리핑/.test(s)) return 'briefing';
  return /직접 발언/.test(p.speaker) ? 'speech' : 'news';
}

export const KIND_LABEL: Record<SourceKind, string> = {
  speech: '연설·발언 원문',
  sns: '대통령 공식 SNS',
  briefing: '대통령실 브리핑',
  news: '연합뉴스 보도',
};

export const ATTRIBUTION_LABEL: Record<Attribution, string> = {
  direct: '대통령 직접 발언',
  sns_own: '대통령이 직접 쓴 SNS 본문',
  reported_quote: '보도·브리핑의 대통령 발언 직접 인용',
  reported_indirect: '보도·브리핑이 전한 대통령 발언 (간접 인용)',
};

const TRUST: Record<Attribution, Record<SourceKind, number>> = {
  direct: { speech: 1.0, sns: 0.95, briefing: 0.9, news: 0.85 },
  sns_own: { speech: 0.95, sns: 0.95, briefing: 0.9, news: 0.85 },
  reported_quote: { speech: 0.9, sns: 0.9, briefing: 0.9, news: 0.82 },
  reported_indirect: { speech: 0.7, sns: 0.7, briefing: 0.72, news: 0.62 },
};

/** SNS·연설문 한 줄이 공유된 기사 제목·발췌인지 판별 */
export function isSharedHeadlineLine(line: string, strict = true): boolean {
  const s = line.trim();
  if (!s) return true;
  if (RE_PORTAL.test(s)) return true;
  if (RE_MEDIA_TAIL.test(s) && !RE_HONORIFIC_END.test(s.replace(RE_MEDIA_TAIL, '').trim())) return true;
  if (RE_NEWS_TAG_HEAD.test(s) || RE_NEWS_TAG_BRAND.test(s) || RE_NEWS_TAG_TAIL.test(s)) return true;
  if (/^["'“‘(]?\(?기사\s*(본문|중|발췌)/.test(s)) return true;
  // 3인칭 '李'는 기사 제목에서만 쓰인다
  if (/李/.test(s)) return true;
  if (!strict) return false;
  // '타깃..배수진' 처럼 마침표 두 개로 이어 붙인 제목
  if (/[가-힣A-Za-z0-9'’”]\.\.[가-힣A-Za-z0-9'‘“]/.test(s) && !RE_HONORIFIC_END.test(s)) return true;
  // 말줄임표가 들어간 짧은 기사 카드
  if (s.length < 70 && /…/.test(s) && !RE_HONORIFIC_END.test(s)) return true;
  // 기사체(~했다) 문장: 대통령 SNS 본문은 합니다체이므로 짧은 기사체 줄은 발췌로 본다
  if (!RE_HONORIFIC_END.test(s) && RE_PLAIN_END.test(s)) {
    if (s.length < 140) return true;
    if (/(라고|고 밝혔|고 말했|고 전했|에 따르면|것으로 알려|것으로 나타)/.test(s)) return true;
  }
  return false;
}

/** 공식 SNS 본문 정제: 공유 기사·구분선 이후·해시태그·꺾쇠 제거 */
export function cleanSnsText(text: string, strict = true): string {
  const lines = basicClean(text.replace(/\r/g, '')).split(/\n+/);
  const kept: string[] = [];
  for (const raw of lines) {
    let line = raw.trim();
    if (!line) continue;
    if (RE_SEPARATOR.test(line)) break; // 구분선 아래는 공유한 기사
    // 꺾쇠: 대통령이 자기 논평을 <...>로 감싸는 표기
    line = line.replace(/^[<〈《]\s*/, '').replace(/\s*[>〉》]$/, '');
    line = line.replace(/<([^<>]{1,40})>/g, '「$1」');
    line = line.replace(/[<>]/g, '');
    line = line.replace(/(\s*#[^\s#]+)+\s*$/g, '').trim();
    if (!line || /^#/.test(line)) continue;
    if (isSharedHeadlineLine(line, strict)) continue;
    kept.push(line);
  }
  return fixQuotes(kept.join(' ').replace(/\s+/g, ' ').trim());
}

function hasThirdPersonPresident(text: string): boolean {
  PRES_SUBJECT_STRICT.lastIndex = 0;
  return /(이재명\s?대통령|이\s?대통령|李\s?대통령)(은|이|께서|도)\s/.test(text);
}

type Subject = { pos: number; who: 'pres' | 'other'; topic: boolean };

/** 따옴표 안 글자를 가려 인용문 속 주어가 화자 판정에 끼어들지 않게 한다 */
function maskQuotes(sentence: string): string {
  return sentence.replace(/([“"])([^”"]*)([”"])/g, (_m, a: string, body: string, c: string) => a + '□'.repeat(body.length) + c);
}

function findSubjects(rawSentence: string): Subject[] {
  const sentence = maskQuotes(rawSentence);
  const subs: Subject[] = [];
  let m: RegExpExecArray | null;
  // 조사가 붙은 경우만 주어로 본다 ('이 대통령 국정 지지율'처럼 수식어로 쓰인 경우 제외)
  const strict = /(?<![가-힣])(이재명\s?대통령|이\s?대통령|[李李]\s?대통령)(은|이|께서|도|이며)(?=[\s,])/g;
  while ((m = strict.exec(sentence))) subs.push({ pos: m.index, who: 'pres', topic: m[2] !== '이' });
  BARE_PRES.lastIndex = 0;
  while ((m = BARE_PRES.exec(sentence))) {
    const start = m.index + m[1].length;
    const before = sentence.slice(0, start).trim();
    const prevWord = before.split(/\s+/).pop() || '';
    if (subs.some((s) => Math.abs(s.pos - start) < 6)) continue;
    const looksLikeName =
      /^[가-힣A-Za-z·]{2,8}$/.test(prevWord) &&
      !BARE_PRES_ALLOWED_PREV.test(prevWord) &&
      !/(은|는|을|를|에|서|도|며|고|면|후|때|날|간|중|해|서|게|자|니|만|한|던|된|인|의)$/.test(prevWord);
    subs.push({ pos: start, who: looksLikeName ? 'other' : 'pres', topic: m[2] !== '이' });
  }
  FOREIGN_PRES.lastIndex = 0;
  while ((m = FOREIGN_PRES.exec(sentence))) {
    const name = m[1];
    if (/^(이재명|이|李)$/.test(name) || BARE_PRES_ALLOWED_PREV.test(name)) continue;
    if (/(은|는|을|를|에|서|도|며|고|면|후|때|날|간|중|해|게|자|니|만|한|던|된|인|의)$/.test(name)) continue;
    subs.push({ pos: m.index, who: 'other', topic: m[2] !== '이' });
  }
  // 기관·단체 주어 (예: '한국갤럽은', '리얼미터는', '노조는')
  const ORG_SUBJECT = /([가-힣A-Za-z]{1,12}(갤럽|리얼미터|조사|연구원|연구소|협회|연합회|위원회|노조|노동조합|재단|공사|공단|기구|그룹|증권|당|회의소|단체|측|청와대|대통령실|언론|매체|외신|통신|방송|신문))(은|는|이|가)\s/g;
  while ((m = ORG_SUBJECT.exec(sentence))) subs.push({ pos: m.index, who: 'other', topic: !/^(이|가)$/.test(m[3]) });
  const participant = /(?<![가-힣])(?:국민의힘|더불어민주당|민주당|조국혁신당|개혁신당|진보당|여당|야당|참석자|이용자|사용자|누리꾼|네티즌|기자|관계자|시민|주민|학생|참가자|당사자)들?(은|는|이|가|도)\s/g;
  while ((m = participant.exec(sentence))) subs.push({ pos: m.index, who: 'other', topic: !/^(이|가)$/.test(m[1]) });
  OTHER_SUBJECT.lastIndex = 0;
  while ((m = OTHER_SUBJECT.exec(sentence))) {
    // '이 대통령은 장관들에게' 같은 목적어는 제외: 주격·보조사로 끝나는 경우만 수집됨
    subs.push({ pos: m.index, who: 'other', topic: !/^(이|가|들이)$/.test(m[3]) });
  }
  return subs.sort((a, b) => a.pos - b.pos);
}

const QUOTE_RE = /[“"]([^”"]{4,}?)[”"]/g;

interface ReportedParse {
  presQuotes: string[];
  reportSentences: string[];
  otherQuoteCount: number;
  lastSpeaker: 'pres' | 'other' | null;
}

/** 브리핑·보도 문단 해석: 인용 귀속과 간접 보고 문장 추출 */
export function parseReported(text: string, carry: 'pres' | 'other' | null, quotedContinuation = false): ReportedParse {
  const sentences = splitSentences(basicClean(text));
  const presQuotes: string[] = [];
  const reportSentences: string[] = [];
  let otherQuoteCount = 0;
  let speaker = carry;

  sentences.forEach((sentence, index) => {
    const subs = findSubjects(sentence);
    const quotes: { pos: number; text: string }[] = [];
    let m: RegExpExecArray | null;
    QUOTE_RE.lastIndex = 0;
    while ((m = QUOTE_RE.exec(sentence))) quotes.push({ pos: m.index, text: m[1] });

    // 주어가 없는 문장은 직전 화자를 이어받는다 (문서 첫 문단·끊긴 문단은 null)
    const contiguousQuote = quotedContinuation && index === 0 && !subs.length && quotes.length > 0
      && /(?:강조|당부|주문|설명|말|지시|언급)했습니다[.!]?$/.test(sentence);
    const sentenceSpeaker: 'pres' | 'other' | null = CONTINUATION_START.test(sentence) || contiguousQuote ? speaker : null;

    let otherInSentence = false;
    for (const q of quotes) {
      const before = subs.filter((s) => s.pos < q.pos);
      // 은/는·께서가 붙은 주제 주어를 우선한다 (이/가 주어는 안긴 절의 주어인 경우가 많다)
      const topicBefore = before.filter((s) => s.topic);
      const governing = topicBefore.length ? topicBefore[topicBefore.length - 1] : before[before.length - 1];
      let who: 'pres' | 'other' | null = governing ? governing.who : null;
      if (!who) {
        const after = subs.filter((s) => s.pos > q.pos);
        // "…"라고 이 대통령은 말했다 / "…"라고 강 대변인은 전했다(대통령 말 전달이 아닐 수 있음)
        if (after.length && after[0].who === 'pres') who = 'pres';
        else if (after.length && after[0].who === 'other') who = 'other';
        else who = sentenceSpeaker;
      }
      const qt = fixQuotes(q.text.trim());
      // 대통령을 부르는 말('대통령님…')은 대통령의 발언이 아니다
      if (/대통령님|대통령께서|대통령께/.test(qt)) who = 'other';
      if (who === 'pres' && qt.length >= 4) presQuotes.push(qt);
      else {
        otherQuoteCount++;
        otherInSentence = true;
      }
    }

    const presSubs = subs.filter((s) => s.who === 'pres');
    const otherSubs = subs.filter((s) => s.who === 'other');
    const presLeads = presSubs.length > 0 && (otherSubs.length === 0 || presSubs[0].pos < otherSubs[0].pos);
    if (presLeads && REPORT_VERB.test(sentence) && !otherInSentence && !otherSubs.some((s) => s.topic)) {
      reportSentences.push(fixQuotes(sentence));
    } else if (!presSubs.length && !otherSubs.length && sentenceSpeaker === 'pres' && REPORT_VERB.test(sentence) && !otherInSentence && quotes.length === 0 && CONTINUATION_START.test(sentence)) {
      // "이어 ~라고 강조했다"처럼 주어 생략 문장 (직전 문장이 대통령 발언일 때만)
      reportSentences.push(fixQuotes(sentence));
    }

    speaker = subs.length ? subs[subs.length - 1].who : sentenceSpeaker;
  });

  return { presQuotes, reportSentences, otherQuoteCount, lastSpeaker: speaker };
}

function paragraphIndex(id: string): number {
  const m = id.match(/-P(\d+)$/);
  return m ? Number(m[1]) : -1;
}

function venueOf(p: SearchParagraph, kind: SourceKind): string {
  const title = (p.title || '').replace(/\s+/g, ' ').trim();
  if (kind === 'sns') return '공식 SNS';
  if (kind === 'news') return '연합뉴스 보도';
  if (kind === 'briefing') {
    const base = title
      .replace(/\s*(결과\s*)?관련\s*[가-힣]*\s*(수석|부|비서실장|대변인|실장|안보실장|정책실장)?[가-힣\s]*(브리핑|서면\s*브리핑)?\s*$/, '')
      .replace(/\s*브리핑$/, '')
      .trim();
    return base ? `${base} 관련 브리핑` : '대통령실 브리핑';
  }
  // 연설문: 제목 앞의 '11/2(월)' 같은 게시 날짜 표기는 뺀다
  const t = title.replace(/^\d{1,2}\/\d{1,2}\s*\([월화수목금토일]\)\s*/, '').replace(/[「」]/g, '').trim();
  if (!t || t.length > 60) return '연설';
  return `「${t}」`;
}

/** 단일 문단 검증 (carry: 같은 문서 직전 문단의 마지막 화자) */
export function validateParagraph(
  p: SearchParagraph,
  carry: 'pres' | 'other' | null = null
): ValidationResult & { lastSpeaker: 'pres' | 'other' | null } {
  const kind = kindOf(p);
  const raw = p.text || '';
  if (p.speaker_name && !/^(?:이재명\s*대통령|이재명|대통령)$/.test(p.speaker_name)) {
    return { ok: false, reason: 'other_speaker', lastSpeaker: 'other' };
  }

  if (kind === 'sns' || kind === 'speech') {
    const strict = kind === 'sns';
    // 검증된 단독 글은 짧아도 원문 전체다. 연결 기사나 다른 출처의 조각에는 적용하지 않는다.
    const verifiedComment = kind === 'sns' && p.source_type === 'official_x'
      && p.attribution === 'sns_own' && p.verified_x_comment === true;
    const cleaned = cleanSnsText(verifiedComment ? raw.replace(/^(?:#\S+\s+)+/u, '') : raw, strict);
    if (!cleaned || (cleaned.length < 12 && !verifiedComment)) {
      return { ok: false, reason: cleaned ? 'too_short' : 'shared_headline', lastSpeaker: carry };
    }
    // 3인칭 보도문이 섞인 문단(정책브리핑에 실린 외신 보도 등)은 보도문 규칙으로 처리
    if (hasThirdPersonPresident(cleaned) || (!RE_HONORIFIC_END.test(cleaned) && /(라고|고)\s?(말했다|밝혔다|평가했다|전했다|강조했다)/.test(cleaned))) {
      return validateReported(p, kind, cleaned, carry);
    }
    const parts = verifiedComment && cleaned.length === 1 ? [cleaned] : splitSentences(cleaned);
    const sentences = parts.filter((s) => !isSharedHeadlineLine(s, strict) || RE_HONORIFIC_END.test(s));
    // 존댓말 종결이 전혀 없고 기사체만 있으면 발췌문(외신·기사 번역 등)으로 본다
    if (!sentences.some((s) => RE_HONORIFIC_END.test(s)) && sentences.filter((s) => RE_PLAIN_END.test(s)).length >= Math.max(1, Math.ceil(sentences.length / 2))) {
      return { ok: false, reason: 'shared_headline', lastSpeaker: carry };
    }
    if (sentences.length === 0) return { ok: false, reason: 'shared_headline', lastSpeaker: carry };
    const attribution: Attribution = kind === 'sns' ? 'sns_own' : 'direct';
    const text = sentences.join(' ');
    return {
      ok: true,
      lastSpeaker: 'pres',
      evidence: {
        id: p.id,
        docId: p.doc_id,
        date: p.date,
        kind,
        attribution,
        quoteSentences: sentences,
        reportSentences: [],
        searchText: text,
        venue: venueOf(p, kind),
        trust: TRUST[attribution][kind],
        p,
      },
    };
  }

  // 여론조사·정치권 반응·논평 기사는 대통령 발언 기록에서 제외
  if (kind === 'news' && /지지율|여론조사|갤럽|리얼미터|\[사설\]|\[기자수첩\]|\[시론\]|\[칼럼\]|野|국힘 "|민주 "/.test(p.title || '')) {
    return { ok: false, reason: 'not_presidential', lastSpeaker: null };
  }
  const clean = basicClean(raw).replace(/^[“"]([^“”"]{1,45}(?:에서는|해서는)\s*)[“"]/, '$1"');
  return validateReported(p, kind, fixQuotes(clean), carry);
}

function validateReported(
  p: SearchParagraph,
  kind: SourceKind,
  text: string,
  carry: 'pres' | 'other' | null
): ValidationResult & { lastSpeaker: 'pres' | 'other' | null } {
  const parsed = parseReported(text, carry, kind === 'briefing' && /^[“"]/.test(p.text.trim()));
  const quotes = dedupeStrings(parsed.presQuotes);
  if (quotes.length > 0) {
    const attribution: Attribution = 'reported_quote';
    return {
      ok: true,
      lastSpeaker: parsed.lastSpeaker,
      evidence: {
        id: p.id,
        docId: p.doc_id,
        date: p.date,
        kind,
        attribution,
        quoteSentences: quotes,
        reportSentences: parsed.reportSentences,
        searchText: [...parsed.reportSentences, ...quotes].join(' '),
        venue: venueOf(p, kind),
        trust: TRUST[attribution][kind],
        p,
      },
    };
  }
  if (parsed.reportSentences.length > 0) {
    const attribution: Attribution = 'reported_indirect';
    return {
      ok: true,
      lastSpeaker: parsed.lastSpeaker,
      evidence: {
        id: p.id,
        docId: p.doc_id,
        date: p.date,
        kind,
        attribution,
        quoteSentences: [],
        reportSentences: parsed.reportSentences,
        searchText: parsed.reportSentences.join(' '),
        venue: venueOf(p, kind),
        trust: TRUST[attribution][kind],
        p,
      },
    };
  }
  return {
    ok: false,
    reason: parsed.otherQuoteCount > 0 ? 'other_speaker' : 'unverified_quote',
    lastSpeaker: parsed.lastSpeaker,
  };
}

function dedupeStrings(arr: string[]): string[] {
  const out: string[] = [];
  for (const s of arr) {
    if (!out.some((o) => o === s || o.includes(s))) out.push(s);
  }
  return out;
}

/** 전체 코퍼스 검증: 같은 문서의 직전 문단 화자를 이어받는다 */
export function validateCorpus(paragraphs: SearchParagraph[], onExclude?: (p: SearchParagraph, reason: string) => void): {
  evidence: ValidatedEvidence[];
  stats: Record<string, number>;
} {
  const byDoc = new Map<string, SearchParagraph[]>();
  for (const p of paragraphs) {
    const arr = byDoc.get(p.doc_id);
    if (arr) arr.push(p);
    else byDoc.set(p.doc_id, [p]);
  }
  const evidence: ValidatedEvidence[] = [];
  const stats: Record<string, number> = { total: paragraphs.length };
  byDoc.forEach((paras) => {
    paras.sort((a, b) => paragraphIndex(a.id) - paragraphIndex(b.id));
    let carry: 'pres' | 'other' | null = null;
    let prevIdx = -10;
    for (const p of paras) {
      const idx = paragraphIndex(p.id);
      if (idx !== prevIdx + 1) carry = null; // 중간 문단이 빠졌으면 화자 이어받기를 끊는다
      const r = validateParagraph(p, carry);
      carry = r.lastSpeaker;
      prevIdx = idx;
      if (r.ok && r.evidence) {
        evidence.push(r.evidence);
        stats[r.evidence.attribution] = (stats[r.evidence.attribution] || 0) + 1;
      } else {
        onExclude?.(p, r.reason || 'unverified_quote');
        const key = `excluded_${r.reason}`;
        stats[key] = (stats[key] || 0) + 1;
      }
    }
  });
  return { evidence, stats };
}
