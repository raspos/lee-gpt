import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentMeta, SignalDataset } from '../types';
import { signalMetrics, type SignalRow, type DateRange } from '../engine/signalMetrics';
import { RemarkList, SourceFilter, sourceScope, type Remark } from './RemarkList';

interface SignalViewProps {
  signalData: SignalDataset | null;
  documents: DocumentMeta[];
  onOpenDocument: (docId: string, highlightKeyword?: string) => void;
  onAskCategoryQuestion: (category: string) => void;
}

type Selection = { label: string; items: SignalRow[] };
const chip = 'px-3 py-2 rounded-full bg-neutral-100 text-xs hover:underline aria-pressed:bg-neutral-900 aria-pressed:text-white';
const countLink = 'text-sm py-1 underline underline-offset-4';

export function SignalView({ signalData, documents, onOpenDocument, onAskCategoryQuestion }: SignalViewProps) {
  const [rows, setRows] = useState<SignalRow[] | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [key, setKey] = useState('30d');
  const [custom, setCustom] = useState<DateRange | null>(null);
  const [official, setOfficial] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const list = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const docs = useMemo(() => new Map(documents.map(d => [d.doc_id, d])), [documents]);

  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    fetch('./data/signal_evidence.json', { signal: controller.signal, cache: 'no-cache' })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      }).then(data => {
        if (!Array.isArray(data)) throw new Error();
        if (!controller.signal.aborted) setRows(data);
      }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [reload]);

  const all = signalData?.periods.all;
  const period = signalData?.periods[key] || signalData?.periods['30d'];
  const range = key === 'custom' && custom ? custom : { start: period?.start_date || '', end: period?.end_date || '' };
  const valid = all && range.start >= all.start_date && range.end <= all.end_date && range.start <= range.end;
  const metrics = useMemo(() => rows && valid && all
    ? signalMetrics(rows, range, official, all.categories.map(c => c.category)) : null,
    [rows, valid, all, range.start, range.end, official]);

  if (error) return <p role="alert" className="p-8 text-sm">
    근거 자료를 불러오지 못했습니다. <button type="button" className="underline" onClick={() => setReload(n => n + 1)}>다시 시도</button>
  </p>;
  if (!signalData || !all || !rows) return <p className="p-8 text-sm">발언을 불러오고 있습니다…</p>;
  const periods = [
    ['7d', '최근 7일'], ['30d', '최근 30일'], ['90d', '최근 90일'], ['180d', '최근 180일'],
    [all.end_date.slice(0, 4), '올해'], ['all', '취임 이후 전체'], ['custom', '기간 지정'],
  ];
  const scope = range.start + ' ~ ' + range.end + ' · ' + sourceScope(official);
  const drill = (label: string, items: SignalRow[]) => {
    trigger.current = document.activeElement as HTMLElement;
    setSelection({ label, items });
    requestAnimationFrame(() => {
      list.current?.focus({ preventScroll: true });
      list.current?.scrollIntoView({ block: 'start' });
    });
  };
  const closeList = () => {
    setSelection(null);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const remarks: Remark[] = (selection?.items || []).map(row => {
    const doc = docs.get(row.docId);
    return {
      segment_id: row.id, paragraph_id: row.paragraphId, doc_id: row.docId, speech_date: row.date,
      title: doc?.title || row.docId, url: doc?.url || '', source_org: doc?.source_org || '',
      quote: row.quote, quotable: row.quotable, official: row.official, is_directive: row.dir,
    };
  });
  const unclassified = metrics?.current.filter(row => !row.cats.length) || [];
  const topFields = metrics?.categories.filter(c => c.items.length).slice(0, 6) || [];
  // A type without hits in this period is an explicit zero, not a missing statistic.
  const allTypes = new Set(rows.flatMap(row => row.types));
  const missingTypes = [...allTypes].filter(type => !metrics?.types.some(t => t.label === type));
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-7 space-y-9 text-neutral-900">
      <header className="space-y-3 border-b pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight">정책 신호</h1>
          <SourceFilter checked={official} onChange={v => { setOfficial(v); setSelection(null); }} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {periods.map(([id, label]) => (
            <button type="button" key={id} aria-pressed={key === id} className={chip}
              onClick={() => { if (id === 'custom' && key !== id) setCustom(range); setKey(id); setSelection(null); }}>
              {label}
            </button>
          ))}
        </div>
        {key === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {(['start', 'end'] as const).map(side => (
              <label key={side} className="flex items-center gap-1.5">
                {side === 'start' ? '시작일' : '종료일'}
                <input type="date" min={all.start_date} max={all.end_date} value={range[side]}
                  onChange={e => { setCustom({ ...range, [side]: e.target.value }); setSelection(null); }}
                  className="border rounded-lg px-2 py-1.5" />
              </label>
            ))}
          </div>
        )}
        {!metrics ? <p role="alert" className="text-sm">시작일과 종료일을 {all.start_date} ~ {all.end_date} 안에서 순서대로 선택하세요.</p> : <>
          <p className="text-xs text-neutral-600">{scope} · 이 화면의 모든 지표와 발언 목록에 적용</p>
          <div className="flex items-center flex-wrap gap-x-4">
            <button type="button" className={countLink} onClick={() => drill('전체 발언', metrics.current)}>
              중복 제거한 대통령 발언 {metrics.current.length.toLocaleString('ko-KR')}건
            </button>
            <button type="button" className={countLink} onClick={() => drill('지시', metrics.directives)}>
              지시 {metrics.directives.length.toLocaleString('ko-KR')}건
            </button>
          </div>
        </>}
      </header>

      {selection && (
        <section ref={list} aria-label="정책 신호 근거 목록" tabIndex={-1} className="scroll-mt-4 space-y-3 focus:outline-none"
          onKeyDown={e => { if (e.key === 'Escape') closeList(); }}>
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h2 className="text-lg font-semibold">{selection.label} · {selection.items.length.toLocaleString('ko-KR')}건</h2>
            <button type="button" className={countLink} onClick={closeList}>목록 닫기</button>
          </div>
          <p className="text-xs text-neutral-600">{scope}</p>
          {metrics?.categories.some(c => c.label === selection.label) &&
            <button type="button" className="text-xs underline py-1" onClick={() => onAskCategoryQuestion(selection.label)}>
              기간·출처 제한 없이 주제 탐색 →
            </button>}
          <RemarkList key={selection.label} rows={remarks} onOpenDocument={onOpenDocument} />
        </section>
      )}

      {metrics && <div hidden={!!selection} className="space-y-9">
        <section className="space-y-3">
          <h2 className="font-semibold">정책 분야별 발언 비중</h2>
          <p className="text-sm leading-relaxed text-neutral-600">
            분모는 선택한 기간과 출처의 개별 발언 {metrics.current.length.toLocaleString('ko-KR')}건입니다.
            한 발언이 {metrics.categories.length}개 분야 중 여러 분야에 중복 집계될 수 있어 비중 합계는 100%를 넘을 수 있습니다. <button type="button" className="underline" onClick={() => drill('분야 미분류', unclassified)}>미분류 {unclassified.length.toLocaleString('ko-KR')}건</button>도 분모에 포함합니다.
          </p>
          <details className="text-xs leading-relaxed text-neutral-600">
            <summary className="underline py-1 cursor-pointer">집계 기준</summary>
            <p>화자가 확인된 발언을 문단 단위로 분류한 뒤 서로 다른 자료에서 날짜 차이가 이틀 이내이고 문장 유사도가 60% 이상이면 하나로 묶습니다. 묶인 자료 중 한 곳이라도 해당 분야로 분류되면 한 건입니다. 주제 분석·타임라인은 별도 주제어를 사용합니다.</p>
            <p>공식 자료만 선택하면 같은 발언을 전한 자료 중 공식 원문, 브리핑 또는 공식 SNS가 있는 발언만 셉니다. 지시 유형은 해당 발언에 연결된 모든 자료의 분류를 합칩니다.</p>
          </details>
          <p className="text-xs text-neutral-600">
            분야를 누르면 근거 목록이 열립니다. {metrics.comparable &&
              '변화폭은 직전 기간(' + metrics.prior.start + ' ~ ' + metrics.prior.end + ') 대비입니다.'}
          </p>
          <div className="divide-y border-y">
            {metrics.categories.map(cat => (
              <button key={cat.label} data-field={cat.label} type="button" onClick={() => drill(cat.label, cat.items)}
                className="w-full py-3 flex items-center gap-2 hover:bg-neutral-50 text-xs">
                <span className="w-20 sm:w-28 text-sm text-left font-medium">{cat.label}</span>
                <span className="flex-1 h-2 bg-neutral-100 rounded-full overflow-hidden">
                  <span className="block h-full bg-neutral-900 rounded-full" style={{ width: cat.share + '%' }} />
                </span>
                <span className="w-12 text-right">{metrics.current.length ? cat.share.toFixed(1) + '%' : '—'}</span>
                <span className="w-12 underline text-right">{cat.items.length}건</span>
                {cat.delta !== null && <span className="w-14 text-neutral-600 text-right">{cat.delta > 0 ? '+' : ''}{cat.delta}%p</span>}
              </button>
            ))}
          </div>
        </section>
        <section className="space-y-3">
          <h2 className="font-semibold">정책 지시 유형 분포</h2>
          <p className="text-xs text-neutral-600">{scope} · 지시 한 건에 여러 유형이 포함될 수 있습니다. 세부 유형을 특정하지 못한 경우 기타 지시로 표시합니다.</p>
          {!metrics.types.length && <p className="text-sm">이 기간에 확인한 지시가 없습니다.</p>}
          {[...metrics.types, ...missingTypes.map(label => ({label, items: []}))].map(({ label, items }) => (
            <button key={label} data-directive-type={label} type="button" onClick={() => drill(label, items)}
              className="w-full py-1.5 flex items-center gap-3 text-sm hover:underline">
              <span className="w-24 text-left">{label}</span>
              <span className="flex-1 h-2 bg-neutral-100 rounded-full">
                <span className="block h-full bg-neutral-900 rounded-full"
                  style={{ width: (100 * items.length / Math.max(1, metrics.directives.length)) + '%' }} />
              </span>
              <span className="w-12 underline text-right">{items.length}건</span>
            </button>
          ))}
        </section>
        {metrics.current.length > 0 && <section className="space-y-3">
          <h2 className="font-semibold">월별 주요 정책 의제 흐름</h2>
          <p className="text-xs text-neutral-600">기간 내 상위 6개 분야 · 첫 달과 마지막 달도 선택 기간 안에서만 집계합니다.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs whitespace-nowrap text-right">
              <thead><tr><th className="py-3 text-left">연월</th>
                {topFields.map(cat => <th key={cat.label} className="px-2">{cat.label}</th>)}
              </tr></thead>
              <tbody>{metrics.months.map(month => (
                <tr key={month.label} className="border-t">
                  <th className="text-left">{month.label}</th>
                  {topFields.map(cat => {
                    const items = month.items.filter(r => r.cats.includes(cat.label));
                    const label = month.label + ' ' + cat.label;
                    return <td key={cat.label}>
                      <button type="button" aria-label={label + ' ' + items.length + '건'} onClick={() => drill(label, items)}
                        className="w-full p-2.5 text-right hover:underline"
                        style={{ backgroundColor: 'rgba(0,0,0,' + (.28 * items.length / month.items.length) + ')' }}>
                        {items.length}건
                      </button>
                    </td>;
                  })}
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>}
        <div className="grid gap-6 sm:grid-cols-2">
          {[
            { title: '주요 정책 키워드', groups: metrics.keywords.slice(0, 16) },
            { title: '정책 분야 간 동시 언급 상위 10쌍', groups: metrics.pairs.slice(0, 10) },
          ].map(({ title, groups }) => (
            <section key={title} className="space-y-3">
              <h2 className="font-semibold">{title}</h2>
              <div className="flex flex-wrap gap-2">
                {!groups.length && <span className="text-sm">해당 기록이 없습니다.</span>}
                {groups.map(g => <button key={g.label} type="button" className={chip} onClick={() => drill(g.label, g.items)}>
                  {g.label} {g.items.length}건
                </button>)}
              </div>
            </section>
          ))}
        </div>
        <section className="space-y-3">
          <h2 className="font-semibold">최근 국무회의 주요 의제 및 지시</h2>
          <p className="text-xs text-neutral-600">선택 기간 중 국무회의로 확인된 공식 연설문과 브리핑 · 최신 자료 8건까지</p>
          {!metrics.meetings.length && <p className="text-sm">해당 기간에 확인된 국무회의 자료가 없습니다.</p>}
          <div className="divide-y border-y">
            {metrics.meetings.slice(0, 8).map(({ label, items }) => {
              const doc = docs.get(label);
              return (
                <button type="button" key={label} onClick={() => drill(doc?.title || label, items)}
                  className="w-full block py-3 text-left space-y-1 hover:bg-neutral-50">
                  <span className="block text-neutral-600 text-xs">{items[0].date} · 발언 {items.length}건</span>
                  <span className="block text-sm font-medium">{doc?.title || label}</span>
                  <span className="line-clamp-2 text-sm text-neutral-600">{items[0].quote}</span>
                </button>
              );
            })}
          </div>
        </section>
      </div>}
    </div>
  );
}
