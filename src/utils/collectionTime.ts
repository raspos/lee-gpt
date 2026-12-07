/** Render an instant in KST, independent of the browser's local timezone. */
export function collectionTime(value?: string | null): string {
  if (!value) return '기록 없음';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '기록 없음';
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(date) + ' KST';
}
