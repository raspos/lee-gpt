/** For Korean housing matches only. Never rewrite the source or display text.
 * 전세계약 is a lease, 전세계 is the world. Mask each false hit independently
 * so a genuine lease in the same sentence can still match.
 */
export function policyText(text: string): string {
  return text.replace(/전\s*세(?=\s*계(?!약)|대(?!출)|기(?!금))/g, '□□').replace(/전셋값/g, '전세값');
}

export function hasPolicyTerm(text: string, term: string): boolean {
  if (!term) return false;
  if (term === '영화') return /(?<!민)영화/.test(text);
  if (!/전(?:세|셋값)/.test(term) || /전세계(?!약)/.test(term)) return text.includes(term);
  return policyText(text).includes(policyText(term));
}
