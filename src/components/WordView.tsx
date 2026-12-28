import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUpDown, ChevronDown, Search, Share2 } from 'lucide-react';
import { companionWords, compareWords, neighbors, scopes, windows, wordHash, wordOptions,
  type Hit, type Period, type Scope, type WordOptions, type WordRow } from '../engine/wordUsage';
import { sourceKind, sourceLabel } from '../engine/sourceLabels';
import type { DocumentMeta } from '../types';
import './wordView.css';

const num = (n: number) => n.toLocaleString('ko-KR');
const date = (s: string) => s.replace(/-/g, '.');
const share = (p: Period) => p.share == null ? '자료 없음' : p.share.toFixed(2) + '%';
const range = (p: Period) => date(p.start) + ' – ' + date(p.end);
const count = (p: Period) => p.total ? num(p.count) + '회' : '자료 없음';

let pending: Promise<WordRow[]> | undefined;
function useRows() {
  const [rows, setRows] = useState<WordRow[]>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setError(false);
    pending ??= fetch('./data/signal_evidence.json', { cache: 'no-cache' })
      .then(res => {
        if (!res.ok) throw Error();
        return res.json();
      }).then((data: WordRow[]) => {
        if (!Array.isArray(data) || !data.length) throw Error();
        return data;
      }).catch(e => { pending = undefined; throw e; });
    pending.then(result => { if (current) setRows(result); }, () => { if (current) setError(true); });
    return () => { current = false; };
  }, [attempt]);
  return { rows, error, retry: () => retry(a => a + 1) };
}

export function WordPreview({ term, official }: { term: string; official: boolean }) {
  const { rows, error } = useRows();
  const result = useMemo(() => rows && compareWords(rows, {
    term, days: 30, source: official ? 'official' : 'all',
  }), [term, rows, official]);
  return <a className="wu-preview" href={wordHash({ term, source: official ? 'official' : 'all' })}>
    <span><b>‘{term}’ 사용 빈도</b>
      <small>{result ? <>직전 30일 {count(result.before)} → 최근 30일 {count(result.after)} · {official ? '공식 자료' : '공식 자료와 뉴스'}의 직접 인용 기준</>
        : error ? '비교 화면에서 다시 확인하세요' : '단어 사용 횟수를 집계하고 있습니다…'}</small>
    </span>
    <span>전후 맥락 보기 <ArrowRight size={16} aria-hidden /></span>
  </a>;
}

function Excerpt({ hit, short = false }: { hit: Hit; short?: boolean }) {
  const { row: { quote }, spans } = hit;
  const [startHit, endHit] = spans[0];
  const sentence = quote.lastIndexOf('” “', startHit);
  const stop = quote.indexOf('” “', endHit);
  const startText = sentence < 0 ? 0 : sentence + 2;
  const endText = stop < 0 ? quote.length : stop + 1;
  const left = short ? Math.max(startText, startHit - 52) : 0;
  const right = short ? Math.min(endText, endHit + 70) : quote.length;
  let cursor = left;
  const parts = [];
  for (const [start, end] of spans) {
    if (start >= right) break;
    parts.push(<Fragment key={start}>{quote.slice(cursor, start)}<mark>{quote.slice(start, Math.min(right, end))}</mark></Fragment>);
    cursor = end;
  }
  return <>{left > startText && '…'}{parts}{quote.slice(cursor, right)}{right < endText && '…'}</>;
}

function PeriodCard({ p, label, peak, onSelect, selected }: {
  p: Period; label: string; peak: number; onSelect: () => void; selected: boolean;
}) {
  const first = p.rows[0];
  return <button type="button" className="wu-period" onClick={onSelect} aria-pressed={selected}
    aria-label={label + ' ' + range(p) + ' ' + count(p) + ' 발언 ' + p.rows.length + '건 보기'}>
    <span className="wu-label">{label} {p.partial && '· 일부 기간'}</span>
    <span className="wu-date">{range(p)}</span>
    <strong>{count(p)}</strong>
    <span className="wu-rate">{p.total > 0 && <>{num(p.rows.length)}건 / {num(p.total)}건 · {share(p)}</>}</span>
    <span className="wu-track" aria-hidden><i style={{ width: ((p.share || 0) * 100 / peak) + '%' }} /></span>
    {first ? <span className="wu-example"><small>{date(first.row.date)} · 최근 사용 예</small>
      <Excerpt hit={first} short /></span> : <span className="wu-example">{p.total ? '이 기간에는 해당 표현이 없습니다.' : '이 조건에 맞는 수록 발언이 없습니다.'}</span>}
  </button>;
}

function Trend({ months, selected, onSelect }: {
  months: Period[]; selected: string; onSelect: (m: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) ref.current.scrollLeft = ref.current.scrollWidth; }, [months]);
  const peak = Math.max(1, ...months.map(m => m.count));
  return <div className="wu-trend" ref={ref} role="group" aria-label="월별 사용 횟수">
    {months.map(m => {
      const key = m.start.slice(0, 7);
      return <button key={key} type="button" aria-pressed={selected === key}
        aria-label={key + ' ' + count(m) + ' 보기'} onClick={() => onSelect(key)}>
        <span className="wu-well"><i style={{ height: (100 * m.count / peak) + '%' }}>
          <span>{m.total ? num(m.count) : '–'}</span></i></span>
        <span>{date(key.slice(2))}</span>
      </button>;
    })}
  </div>;
}

function Reading({ hit, doc, byId, open }: {
  hit: Hit; doc?: DocumentMeta; byId: ReadonlyMap<string, WordRow>; open: (id: string) => void;
}) {
  const { row } = hit;
  const { previous, next } = neighbors(row, byId);
  const [expanded, setExpanded] = useState(false);
  const kind = doc && sourceKind(doc);
  return <li data-remark={row.id}>
    <div className="wu-meta"><time>{date(row.date)}</time> · {kind ? sourceLabel(kind, 'reported_quote') : '출처 확인 중'} · {hit.spans.length}회</div>
    {expanded && previous && <p className="wu-side">앞 문단　{previous}</p>}
    <blockquote><Excerpt hit={hit} /></blockquote>
    {expanded && next && <p className="wu-side">뒤 문단　{next}</p>}
    <div className="wu-links">
      {(previous || next) && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? '문맥 접기' : '앞뒤 문단 보기'} <ChevronDown size={14} aria-hidden />
      </button>}
      {doc && <><button type="button" onClick={() => open(row.docId)}>문서 보기</button>
        <a href={doc.url} target="_blank" rel="noopener noreferrer">{doc.title || '출처 원문'} ↗</a></>}
    </div>
  </li>;
}

export function WordView({ hash, documents, onOpenDocument }: {
  hash: string; documents: DocumentMeta[]; onOpenDocument: (id: string) => void;
}) {
  const [options, setOptions] = useState(() => wordOptions(hash));
  const [input, setInput] = useState(options.term);
  const [copied, setCopied] = useState('');
  const { rows, error, retry } = useRows();
  const docs = useMemo(() => new Map(documents.map(d => [d.doc_id, d])), [documents]);
  const kinds = useMemo(() => new Map(documents.map(d => [d.doc_id, sourceKind(d)])), [documents]);
  const byId = useMemo(() => new Map(rows?.map(r => [r.paragraphId, r])), [rows]);
  const result = useMemo(() => {
    if (!rows || !docs.size) return;
    if (rows.some(r => r.quotable && !docs.has(r.docId))) return null;
    return compareWords(rows, options, kinds);
  }, [rows, options, docs, kinds]);
  useEffect(() => {
    if (result) {
      const address = wordHash({ ...options, at: result.after.start });
      window.history.replaceState(null, '', address);
      document.title = '‘' + options.term + '’ 빈도와 맥락 — 이재명GPT';
    }
  }, [options, result]);
  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(''), 2500);
    return () => window.clearTimeout(timeout);
  }, [copied]);
  const update = (change: Partial<WordOptions>) => {
    const next = { ...options, ...change };
    setOptions(next);
    if (change.term) setInput(change.term);
    setCopied('');
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied('주소 복사됨'); }
    catch { setCopied('주소창에서 복사하세요'); }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (input.trim()) update({ term: input.trim().replace(/\s+/g, ' ') });
  };
  return <article className="wu">
    <div className="wu-between">
      <h1>단어 빈도와 맥락</h1>
      <button type="button" className="wu-share" disabled={!result} onClick={copy}>
        <Share2 size={15} aria-hidden /><span role="status">{copied || '조건 공유'}</span>
      </button>
    </div>
    <p className="wu-note">같은 표현을 언제, 어떤 문장에서 썼는지 비교합니다.</p>
    <form onSubmit={submit}>
      <Search size={19} aria-hidden />
      <input type="search" maxLength={60} value={input} onChange={e => setInput(e.target.value)}
        aria-label="비교할 단어나 구절" placeholder="단어나 짧은 구절을 입력하세요" />
      <button type="submit" disabled={!input.trim()}>비교</button>
    </form>
    <div className="wu-samples">{['권한', '독재', '부동산', '금리', '야당', '수능'].map(term =>
      <button key={term} type="button" aria-pressed={options.term === term} onClick={() => update({ term })}>{term}</button>)}</div>
    {error ? <p role="alert">발언 자료를 불러오지 못했습니다. <button type="button" onClick={retry}>다시 시도</button></p>
      : result === null ? <p role="alert">발언과 출처 자료의 버전이 다릅니다. <button type="button" onClick={() => window.location.reload()}>다시 불러오기</button></p>
      : !result ? <p role="status">발언과 출처를 대조하고 있습니다…</p>
      : <Results key={wordHash(options)} {...{result, options, update, docs, byId, onOpenDocument}} />}
  </article>;
}

function Results({ result, options, update, docs, byId, onOpenDocument }: {
  result: ReturnType<typeof compareWords>; options: WordOptions; update: (o: Partial<WordOptions>) => void;
  docs: Map<string, DocumentMeta>; byId: Map<string, WordRow>;
  onOpenDocument: (id: string) => void;
}) {
  const { before, after, delta, months, all } = result;
  const { days, source, term } = options;
  const [selected, select] = useState('both');
  const [limit, setLimit] = useState(8);
  const [oldest, setOldest] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const jump = (value: string) => {
    select(value);
    setLimit(8);
    requestAnimationFrame(() => list.current?.scrollIntoView({ block: 'start' }));
  };
  const companions = useMemo(() => companionWords([...byId.values()], term, before, after),
    [byId, term, before, after]);
  const related = companions.find(item => selected === 'with:' + item.label);
  const peak = Math.max(before.share || 0, after.share || 0, 0.0001);
  const month = months.find(m => m.start.startsWith(selected));
  const period = month || (selected === 'all' ? all : selected === 'before' ? before : selected === 'after' ? after : null);
  const hits = related ? [...related.after, ...related.before] : period?.rows ?? [...after.rows, ...before.rows];
  const visible = (oldest ? hits.slice().reverse() : hits).slice(0, limit);
  const total = hits.reduce((sum, hit) => sum + hit.spans.length, 0);
  return <>
    <div className="wu-filters">
      <label>기준일 · 이후 첫날
        <input type="date" min={all.start} max={all.end} value={after.start}
          onChange={e => { if (e.target.validity.valid) update({ at: e.target.value || undefined }); }} />
      </label>
      <label>비교 기간<select aria-label="비교 기간" value={days} onChange={e => update({ days: Number(e.target.value) })}>
        {windows.map(n => <option key={n} value={n}>전후 {n}일씩</option>)}
      </select></label>
      <label>출처<select aria-label="출처" value={source} onChange={e => update({ source: e.target.value as Scope })}>
        {Object.entries(scopes).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </select></label>
      <button type="button" onClick={() => update({ at: undefined })}>최근 {days}일로</button>
    </div>
    <div className="wu-summary" aria-live="polite">
      <h2>‘{term}’ 사용 <span>{count(before)} → {count(after)}</span></h2>
      <p>{delta === null ? '자료가 없거나 수록 범위를 벗어난 기간이 있어 비중 변화를 계산하지 않았습니다.'
        : Math.abs(delta) < 0.005 ? '이 표현을 쓴 발언 비중은 소수 둘째 자리까지 같습니다.'
        : <>이 표현을 쓴 발언 비중이 <b>{Math.abs(delta).toFixed(2)}%p {delta > 0 ? '늘었습니다' : '줄었습니다'}</b>.</>}</p>
    </div>
    <div className="wu-grid">
      <PeriodCard p={before} label="이전" peak={peak} onSelect={() => jump('before')} selected={selected === 'before'} />
      <PeriodCard p={after} label="이후" peak={peak} onSelect={() => jump('after')} selected={selected === 'after'} />
    </div>
    <p className="wu-note">막대는 단어를 쓴 발언 수 ÷ 전체 대상 발언 수입니다. 기간을 누르면 근거를 볼 수 있습니다.</p>
    <details className="wu-method">
      <summary>집계 기준과 한계</summary>
      <p>수록 범위 {range(all)} · {scopes[source]}. 발언록과 직접 작성한 SNS, 브리핑·뉴스에서 대통령이 직접 한 말로 확인된 인용문을 셉니다. 제목과 간접 설명은 제외합니다.</p>
      <p>같은 발언을 전한 여러 자료는 대표 문단 하나로 묶고 대표 출처로 분류합니다. 한 문단에 같은 표현이 세 번 나오면 사용 3회, 발언 1건입니다. 주제 분석의 관련어는 더하지 않습니다.</p>
      <p>띄어쓰기와 영문 대소문자는 구분하지 않습니다. ‘금리’에 ‘기준금리’처럼 합성어도 포함해 동음이의어가 섞일 수 있습니다. ‘전세’는 ‘전세계’를 제외하고 ‘전셋값’을 포함합니다. 영문 약어는 다른 영단어 안에서 세지 않습니다.</p>
      {term.replace(/\s/g, '') === '권한' && <p>‘권한’은 ‘고유권한’과 ‘권한행사’를 포함하고, ‘권한다’나 ‘집권한’처럼 동사로 쓰인 일부 형태는 제외합니다.</p>}
      <p>수록일 기준이라 보도일과 실제 발언일이 다를 수 있습니다. 최신일은 수집 중일 수 있고, 출처별 수집량도 달라집니다. 빈도 변화만으로 정책이나 입장이 바뀌었다고 판단할 수 없습니다.</p>
    </details>
    {companions.length > 0 && <section className="wu-history">
      <h2>함께 쓴 정책어</h2>
      <p className="wu-note">‘{term}’ 표현과 같은 문단에서 확인한 건수입니다. 이전 → 이후 순이며 두 기간을 합쳐 2건 이상 나온 정책어 중 상위 6개까지 표시합니다.</p>
      <div className="wu-pairs">{companions.map(item =>
        <button type="button" key={item.label} aria-pressed={item === related} onClick={() => jump('with:' + item.label)}>
          <b>{item.label}</b><span>{before.total ? item.before.length + '건' : '–'} → {after.total ? item.after.length + '건' : '–'}</span>
        </button>)}</div>
    </section>}
    <section className="wu-history">
      <div className="wu-between"><h2>월별 사용 횟수</h2>
        <button type="button" onClick={() => jump('all')}>전체 {count(all)} <ArrowRight size={15} aria-hidden /></button>
      </div>
      <p className="wu-note">{range(all)} · 월을 누르면 해당 발언이 열립니다. – 는 자료 없음</p>
      <Trend months={months} selected={selected} onSelect={jump} />
      {!!all.rows.length && <p className="wu-meta">수록 자료에서 처음 {date(all.rows[all.rows.length - 1].row.date)} · 최근 {date(all.rows[0].row.date)}</p>}
    </section>
    <div ref={list} className="wu-reading">
      <div className="wu-between"><h2>원문 맥락{related && ' · ' + term + ' + ' + related.label}</h2>
        <button type="button" onClick={() => setOldest(!oldest)}><ArrowUpDown size={14} aria-hidden />{oldest ? '오래된순' : '최신순'}</button>
      </div>
      <div className="wu-tabs">{[['both', '비교 기간'], ['before', '이전'], ['after', '이후'], ['all', '전체 기간']].map(([key, title]) =>
        <button key={key} type="button" aria-pressed={selected === key} onClick={() => { select(key); setLimit(8); }}>{title}</button>)}
      </div>
      <p className="wu-note" aria-live="polite">{period ? range(period) : date(before.start) + ' – ' + date(after.end)} · {scopes[source]} · <b>{num(hits.length)}건 · {num(total)}회</b></p>
      {!hits.length && <div className="wu-empty">
        <p>{!(period?.total ?? before.total + after.total) ? '선택한 기간과 출처에 수록된 발언이 없습니다.' :
          '이 기간의 발언에서 ‘' + term + '’ 표현을 찾지 못했습니다.'}</p>
        {all.rows.length > 0 && <button type="button" onClick={() => jump('all')}>전체 기간 {num(all.rows.length)}건 보기</button>}
      </div>}
      <ol>{visible.map(hit => <Reading key={hit.row.id} hit={hit} doc={docs.get(hit.row.docId)} byId={byId} open={onOpenDocument} />)}</ol>
      {visible.length < hits.length && <button type="button" className="wu-more" onClick={() => setLimit(limit + 12)}>
        발언 더 보기 · {num(visible.length)} / {num(hits.length)}건</button>}
    </div>
  </>;
}
