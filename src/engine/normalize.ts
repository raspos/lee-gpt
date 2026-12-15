/**
 * 문자열 정제·문장 분리·경계 인식 검색·날짜/단위 한국어 변환 유틸리티
 */

import { policyText } from './policyTerms';
const HANGUL_OR_ALNUM = /[가-힣A-Za-z0-9]/;

/** 공백·제로폭 문자·HTML 엔티티 정리 */
export function basicClean(s: string): string {
  return s
    .replace(/[​-‍﻿]/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** 따옴표 중복·짝 안 맞는 따옴표 정리 */
export function fixQuotes(s: string): string {
  let out = s
    .replace(/""+/g, '"')
    .replace(/“{2,}/g, '“')
    .replace(/”{2,}/g, '”')
    .replace(/\s+([,.?!])/g, '$1')
    .trim();
  // 문장 전체를 감싼 바깥 따옴표 제거 (직접 인용 블록에서 다시 감싸므로)
  const m = out.match(/^[“"](.+)[”"]$/s);
  if (m && !/[“"”]/.test(m[1])) out = m[1].trim();
  // 남은 따옴표 개수가 홀수이면 짝 없는 따옴표를 제거
  const straight = (out.match(/"/g) || []).length;
  if (straight % 2 === 1) out = out.replace(/"/g, '');
  const open = (out.match(/“/g) || []).length;
  const close = (out.match(/”/g) || []).length;
  if (open !== close) out = out.replace(/[“”]/g, '');
  return out;
}

/**
 * 한국어 문장 분리. 따옴표 안의 마침표는 분리하지 않는다.
 */
export function splitSentences(text: string): string[] {
  const s = text.replace(/\s*\n+\s*/g, ' ').trim();
  if (!s) return [];
  const out: string[] = [];
  let buf = '';
  let inCurly = 0;
  let inStraight = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    buf += ch;
    if (ch === '“') inCurly++;
    else if (ch === '”') inCurly = Math.max(0, inCurly - 1);
    else if (ch === '"') inStraight = !inStraight;
    const quoted = inCurly > 0 || inStraight;
    if (!quoted && /[.?!]/.test(ch)) {
      const next = s[i + 1];
      const prev = s[i - 1] || '';
      // 소수점·숫자 사이 마침표는 문장 끝이 아님
      if (ch === '.' && /\d/.test(prev) && next && /\d/.test(next)) continue;
      if (next === undefined || next === ' ' || next === '”' || next === '"' || next === ')') {
        // 닫는 따옴표·괄호가 바로 뒤에 붙으면 포함
        while (s[i + 1] === '”' || s[i + 1] === '"' || s[i + 1] === ')') {
          i++;
          buf += s[i];
        }
        if (buf.trim()) out.push(buf.trim());
        buf = '';
      }
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out.filter((x) => x.length >= 2);
}

/**
 * 경계 인식 포함 검사.
 * 짧은 용어(2글자 이하 한글, 3글자 이하 영문)는 앞 글자가 한글·영숫자가 아니어야 일치로 본다.
 * 예) '예대'는 '명예대사'에, '이자'는 '대사이자'에 일치하지 않는다.
 */
export function countTerm(text: string, term: string): number {
  if (!term) return 0;
  // Preserve searches for 세계 itself and never change the quoted sentence.
  if (term === '전세') text = policyText(text);
  const needsBoundary = isShortTerm(term);
  let count = 0;
  let pos = text.indexOf(term);
  while (pos !== -1) {
    if (!needsBoundary || pos === 0 || !HANGUL_OR_ALNUM.test(text[pos - 1])) {
      // 영문 약어는 뒤쪽도 영문이면 다른 단어 (예: 'AI'가 'AIR'에)
      const after = text[pos + term.length];
      const latin = /^[A-Za-z]+$/.test(term);
      if (!latin || !after || !/[A-Za-z]/.test(after)) count++;
    }
    pos = text.indexOf(term, pos + term.length);
  }
  return count;
}

export function hasTerm(text: string, term: string): boolean {
  return countTerm(text, term) > 0;
}

function isShortTerm(term: string): boolean {
  if (/^[A-Za-z0-9]+$/.test(term)) return term.length <= 3;
  return term.replace(/\s/g, '').length <= 2;
}

/** 공백을 무시한 비교용 문자열 */
export function compact(s: string): string {
  return s.replace(/[\s·ㆍ‧•,.'"“”‘’()\[\]<>「」『』~\-]/g, '');
}

/** 두 문자열의 2-gram 자카드 유사도 (중복 인용 판별) */
export function bigramJaccard(a: string, b: string): number {
  const A = bigrams(compact(a));
  const B = bigrams(compact(b));
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  A.forEach((g) => {
    if (B.has(g)) inter++;
  });
  return inter / (A.size + B.size - inter);
}

/** a가 b에 거의 포함되는지 (짧은 인용이 긴 원문의 일부인 경우) */
export function containment(a: string, b: string): number {
  const A = bigrams(compact(a));
  const B = bigrams(compact(b));
  if (A.size === 0) return 0;
  let inter = 0;
  A.forEach((g) => {
    if (B.has(g)) inter++;
  });
  return inter / A.size;
}

function bigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}

/** 2026-05-14 → 2026년 5월 14일 */
export function formatDateKo(d: string, opts?: { omitYear?: boolean }): string {
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return d;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  return opts?.omitYear ? `${mo}월 ${da}일` : `${y}년 ${mo}월 ${da}일`;
}

export function formatMonthKo(d: string): string {
  const m = d.match(/^(\d{4})-(\d{2})/);
  if (!m) return d;
  return `${Number(m[1])}년 ${Number(m[2])}월`;
}

/** 통계 기준 시점: 2026Q3 → 2026년 3분기, 202511 → 2025년 11월 */
export function formatPeriodKo(period: string): string {
  const p = period.trim();
  let m = p.match(/^(\d{4})\s*Q([1-4])$/i);
  if (m) return `${m[1]}년 ${m[2]}분기`;
  m = p.match(/^(\d{4})(\d{2})$/);
  if (m) return `${m[1]}년 ${Number(m[2])}월`;
  m = p.match(/^(\d{4})-(\d{2})$/);
  if (m) return `${m[1]}년 ${Number(m[2])}월`;
  m = p.match(/^(\d{4})$/);
  if (m) return `${m[1]}년`;
  return p;
}

/** 조·억 단위 한국어 금액: 1358536.3(십억원) → 약 1358조5000억원 */
export function formatWonFromBillions(valueInBillions: number): string {
  const eok = Math.round(valueInBillions * 10); // 1십억 = 10억
  const jo = Math.floor(eok / 10000);
  const restEok = Math.round((eok % 10000) / 100) * 100;
  if (jo === 0) return `약 ${eok.toLocaleString('ko-KR')}억원`;
  return restEok > 0 ? `약 ${jo}조${restEok}억원` : `약 ${jo}조원`;
}

/** 통계 값의 단위를 읽기 쉬운 한국어로 변환 */
export function formatStatValue(value: string, unit: string): string {
  const num = Number(value.replace(/,/g, ''));
  const u = unit.trim();
  if (Number.isNaN(num)) return `${value}${u ? ` ${u}` : ''}`;
  if (/^십억원/.test(u)) return formatWonFromBillions(num);
  if (/^연\s*%/.test(u)) return `연 ${num.toFixed(2)}%`;
  if (/^천달러/.test(u)) {
    const eokDollar = num / 100000; // 1억 달러 = 100,000천달러
    return `약 ${Math.round(eokDollar).toLocaleString('ko-KR')}억 달러`;
  }
  if (/^%/.test(u)) return `${num}%`;
  if (/^조원/.test(u)) {
    const extra = u.replace(/^조원\s*/, '').trim();
    return `${num.toLocaleString('ko-KR')}조원${extra ? ` ${extra}` : ''}`;
  }
  return `${value} ${u}`.trim();
}

/** 결정적 해시 (템플릿 선택용) */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 받침 유무에 따라 조사 선택: 은/는, 이/가, 을/를, 과/와, 으로/로 */
export function josa(word: string, pair: '은/는' | '이/가' | '을/를' | '과/와' | '으로/로' | '이라는/라는'): string {
  const last = word.trim().slice(-1);
  const code = last.charCodeAt(0);
  let hasBatchim = false;
  let rieul = false;
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    hasBatchim = jong !== 0;
    rieul = jong === 8;
  } else if (/[0-9]/.test(last)) {
    hasBatchim = /[013678]/.test(last);
    rieul = /[178]/.test(last);
  } else if (/[A-Za-z]/.test(last)) {
    hasBatchim = /[lmnr]/i.test(last);
  }
  const [a, b] = pair.split('/');
  if (pair === '으로/로') return word + (hasBatchim && !rieul ? a : b);
  return word + (hasBatchim ? a : b);
}
