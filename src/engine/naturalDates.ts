/** 자연어 검색의 날짜 조건. 기준일은 브라우저 시간이 아니라 색인에 들어 있는 마지막 날짜다. */
export interface DateRange {
  from?: string;
  to?: string;
  label?: string;
  error?: string;
}

type Period = Required<Pick<DateRange, 'from' | 'to' | 'label'>>;

// 기간 추출과 잔여 검색어 정리는 같은 문법을 사용한다. 4.5일제, 금리 3.5% 같은
// 소수를 날짜로 오인하지 않도록 연도 없는 숫자식 날짜는 범위의 끝에서만 받는다.
const YEAR = /(?:20\d{2}\s*년|재작년|작년|지난\s*해|올해|금년)/.source;
const MONTH = /(?:\d{1,2}\s*월(?:\s*\d{1,2}\s*일(?!제|자리))?|\d{1,2}\s*분기|[상하]반기)/.source;
const ABSOLUTE = '(?:(?:' + YEAR + '|올)\\s*)?' + MONTH + '|' + YEAR;
const NUMERIC = /20\d{2}\s*[./-]\s*\d{1,2}(?:\s*[./-]\s*\d{1,2})?(?!\d)/.source;
const ROLLING = /(?:최근|지난)\s*(?:\d{1,3}|한|두|세|네|다섯|여섯)\s*(?:개월|달|주일|주|일)(?!제|자리|택|식|년|러)/.source;
const RELATIVE = /(?:(?:이번|지난|저번)\s*(?:주|달|분기)|이달)(?=$|[^가-힣]|부터|까지|에서|에는|에|엔|와|과|의|은|는|도|만|간|동안|이후|이전)/.source;
const END_ONLY = /\d{1,2}\s*(?:일(?!제|자리)|[./]\s*\d{1,2}(?!\d))/.source;
const POINT = [ROLLING, RELATIVE, NUMERIC, ABSOLUTE].join('|');
const JOIN = /(?:부터|에서|[~～〜–—-])/.source;
const DATE = new RegExp('(?<!\\d)(' + POINT + ')(?:\\s*' + JOIN + '\\s*(' + POINT + '|' + END_ONLY + '))?', 'g');
const POSTFIX = /(?:\s*(?:부터|까지|이후|이전|동안|당시|간))?(?:에는|에도|에서|만은|의|에|엔|은|는|도|만|와|과)?/.source;
const DATE_TERMS = new RegExp(DATE.source + POSTFIX, 'g');

function expandRanges(q: string): string {
  // 2025~2026년, 7~9월, 7월 1~31일
  return q
    .replace(/(\d)\.(?=\s*[~～〜–—-])/g, '$1')
    .replace(/(?<!\d)(20\d{2})\s*([~～〜–—-])\s*(20\d{2})(?:\s*년)?(?!\d)/g, '$1년$2$3년')
    .replace(/(?<![\d.])(\d{1,2})\s*([~～〜–—-])\s*(\d{1,2})\s*(월|일(?!제)|분기)/g, '$1$4$2$3$4');
}

export function stripDateTerms(q: string): string {
  return expandRanges(q).replace(DATE_TERMS, ' ');
}

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const shift = (d: string, days: number) => new Date(Date.parse(d) + days * 86400000).toISOString().slice(0, 10);
const counts: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6 };

function period(raw: string, maxDate: string, first?: string): Period | undefined {
  const token = raw.replace(/\s/g, '');
  const [maxY, maxM] = maxDate.split('-').map(Number);
  const rolling = token.match(/^(?:최근|지난)(\d+|한|두|세|네|다섯|여섯)(개월|달|주일|주|일)$/);
  if (rolling) {
    // 기존 '최근 N개월'은 달력상의 지난달과 구별해 30일 단위로 계산한다.
    const n = counts[rolling[1]] ?? Number(rolling[1]);
    if (!n) return;
    const days = Math.min(730, n * (rolling[2] === '일' ? 1 : rolling[2].startsWith('주') ? 7 : 30));
    return { from: shift(maxDate, 1 - days), to: maxDate, label: '최근 ' + days + '일 (자료 기준)' };
  }

  if (/^(?:(?:이번|지난|저번)(?:주|달|분기)|이달)$/.test(token)) {
    const last = /^(지난|저번)/.test(token);
    if (token.endsWith('주')) {
      const monday = shift(maxDate, -((new Date(maxDate).getUTCDay() + 6) % 7));
      return {
        from: last ? shift(monday, -7) : monday,
        to: last ? shift(monday, -1) : maxDate,
        label: last ? '지난 주 (자료 기준)' : '이번 주 (자료 기준)',
      };
    }
    const span = token.endsWith('분기') ? 3 : 1;
    const start = maxM - (maxM - 1) % span;
    const from = iso(maxY, last ? start - span : start, 1);
    const [year, month] = from.split('-').map(Number);
    const label = year + '년 ' + (span === 3 ? Math.ceil(month / 3) + '분기' : month + '월');
    return { from, to: last ? iso(maxY, start, 0) : maxDate, label };
  }

  const normalized = token
    .replace(/^(20\d{2})[./-](\d{1,2})(?:[./-](\d{1,2}))?$/, (_, y, m, d) => y + '년' + m + '월' + (d ? d + '일' : ''))
    .replace(/^(\d{1,2})[./](\d{1,2})$/, '$1월$2일');
  const year = normalized.match(/^(20\d{2}년|재작년|작년|지난해|올해|금년|올)/)?.[0];
  const part = normalized.slice(year?.length ?? 0);
  const [firstY, firstM] = first?.split('-').map(Number) ?? [];
  const explicitYear = year && /^\d/.test(year) ? Number(year.slice(0, 4)) : undefined;
  let y = explicitYear ?? (year === '재작년' ? maxY - 2 : year === '작년' || year === '지난해' ? maxY - 1 : maxY);
  if (!part) {
    return { from: iso(y, 1, 1), to: !explicitYear && y === maxY ? maxDate : iso(y, 12, 31), label: y + '년' };
  }

  const quarter = part.endsWith('분기');
  const half = part.endsWith('반기');
  const span = quarter ? 3 : half ? 6 : 1;
  const amount = half ? (part === '상반기' ? 1 : 2) : parseInt(part, 10);
  const month = /^\d+일$/.test(part) ? firstM : (amount - 1) * span + 1;
  if (!month || month < 1 || month > 12) return;
  if (!year) y = firstY ?? (month <= maxM ? maxY : maxY - 1);
  const day = part.match(/(\d+)일$/)?.[1];
  if (day !== undefined) {
    // Date.UTC는 2월 30일을 3월로 넘기므로 실제 말일을 먼저 검증한다.
    const d = Number(day);
    if (d < 1 || d > Number(iso(y, month + 1, 0).slice(-2))) return;
    const date = iso(y, month, d);
    return { from: date, to: date, label: y + '년 ' + month + '월 ' + d + '일' };
  }
  const from = iso(y, month, 1);
  const endDate = iso(y, month + span, 0);
  const current = !explicitYear && from <= maxDate && endDate > maxDate;
  const label = y + '년 ' + (quarter || half ? part : month + '월');
  return { from, to: current ? maxDate : endDate, label };
}

export function detectDateRange(q: string, maxDate: string): DateRange {
  if (!Number.isFinite(Date.parse(maxDate))) return {};
  const text = expandRanges(q);
  const matches = [...text.matchAll(DATE)];
  if (matches.length > 1) return {}; // '작년 7월과 올해 7월 비교'를 하나의 연속 기간으로 처리하지 않는다.
  if (matches.length === 1) {
    const [raw, start, end] = matches[0];
    const left = period(start, maxDate);
    const right = end ? period(end, maxDate, left?.from) : undefined;
    if (!left || end && !right) return { error: '‘' + raw + '’의 날짜 또는 기간을 확인해 주세요.' };
    const after = text.slice(matches[0].index! + raw.length);
    const to = right?.to ?? (/^\s*(?:이후|부터)/.test(after) ? maxDate : undefined);
    if (!to) return left;
    if (left.from > to) return { error: '시작일이 종료일보다 늦습니다. 연도와 날짜 순서를 확인해 주세요.' };
    return { from: left.from, to, label: left.from + ' ~ ' + to };
  }
  if (/취임\s*(초|직후|초기)|정부\s*출범\s*(초|직후)|초기/.test(q)) return { from: '2025-06-04', to: '2025-09-30', label: '취임 초기(2025년 6~9월)' };
  if (/취임사|취임\s*연설/.test(q)) return { from: '2025-06-04', to: '2025-06-04', label: '2025년 6월 4일 취임사' };
  return {};
}
