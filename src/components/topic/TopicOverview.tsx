import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpDown, Check, ChevronDown, Share2 } from 'lucide-react';
import type { TopicAnalysisReport } from '../../engine/topicAnalysis';
import { date, number, TopicSource, type OpenDocument } from './TopicSource';
import { WordPreview } from '../WordView';

type ListMode = 'closed' | 'featured' | 'all';

export function TopicOverview({ report, onOpenDocument, onBackHome }: {
  report: TopicAnalysisReport;
  onOpenDocument: OpenDocument;
  onBackHome: () => void;
}) {
  const { stats } = report;
  const [share, setShare] = useState('');
  const [scope, setScope] = useState(false);
  const [official, setOfficial] = useState(false);
  const [directive, setDirective] = useState(false);
  const [direct, setDirect] = useState(false);
  const [month, setMonth] = useState('');
  const [mode, setMode] = useState<ListMode>(report.isCustom ? 'all' : 'closed');
  const [oldest, setOldest] = useState(false);
  useEffect(() => {
    if (!share) return;
    const timer = window.setTimeout(() => setShare(''), 2200);
    return () => window.clearTimeout(timer);
  }, [share]);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShare('복사됨');
    } catch {
      setShare('주소창에서 복사해 주세요');
    }
  };

  // Use exactly the same rows for the count, histogram and detail list.
  const rows = useMemo(() => report.timeline.filter(row =>
    (!official || row.official) && (!directive || row.isDirective) && (!direct || row.quotable)
  ), [report, official, directive, direct]);
  const months = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = row.date.slice(0, 7);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return report.monthly.map(({ month }) => ({ key: month, count: counts.get(month) || 0 }));
  }, [report, rows]);
  const peak = Math.max(1, ...months.map(m => m.count));
  const chart = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = chart.current;
    if (!node) return;
    const revealLatest = () => { node.scrollLeft = node.scrollWidth; };
    revealLatest();
    const observer = new ResizeObserver(revealLatest);
    observer.observe(node);
    return () => observer.disconnect();
  }, [report]);
  const visible = useMemo(() => rows.filter(row =>
    (!month || row.date.startsWith(month)) && (mode !== 'featured' || row.isFeatured)
  ).sort((a, b) => oldest ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)),
  [rows, month, mode, oldest]);
  const openList = (key = '') => { setMode('all'); setMonth(key); };
  const closeList = () => { setMode('closed'); setMonth(''); };

  return (
    <header>
      <div className="tr-between tr-tools">
        <button type="button" onClick={onBackHome}><ArrowLeft size={16} aria-hidden /> 다른 주제</button>
        <button type="button" onClick={copyLink} aria-label="분석 페이지 공유">
          {share === '복사됨' ? <Check size={15} aria-hidden /> : <Share2 size={15} aria-hidden />}
          <span role="status">{share || '공유'}</span>
        </button>
      </div>
      <h1>{report.title}</h1>
      <div className="tr-meta tr-totals">
        <button type="button" onClick={() => openList()}>발언 {number(rows.length)}건</button>
        <span>{stats.periodLabel}</span>
        <button type="button" aria-expanded={scope} aria-controls="topic-scope"
          onClick={() => setScope(!scope)}>집계 기준 <ChevronDown size={14} aria-hidden /></button>
      </div>
      <div id="topic-scope" hidden={!scope} className="tr-inset tr-note">
        <p>{report.scopeNote} 이틀 이내에 반복 인용된 같은 발언은 한 번만 셉니다.</p>
        <p>정책 신호는 한 발언을 여러 분야에 포함할 수 있습니다. 타임라인은 주제별로 연관 검색어를 함께 찾습니다.</p>
        <p>전체 기간 · 문서 {number(stats.documentCount)}건 · 교차 출처 {number(stats.sourceCount)}건 ·
          직접 인용 {number(stats.directCount)}건 · 간접 인용 {number(stats.indirectCount)}건 · 지시 {number(stats.directiveCount)}건</p>
        <p>{report.aiEnriched ? 'AI 보강 분석' : '수록 자료 기반 자동 집계'} · {date(stats.updatedAt)} 갱신</p>
      </div>
      {months.length > 0 &&
        <div ref={chart} className="tr-chart" role="group" aria-label="월별 발언 수. 월을 선택하면 해당 발언을 볼 수 있습니다.">
          {months.map(({ key, count }) => {
            const [year, mm] = key.split('-');
            const label = year + '년 ' + Number(mm) + '월 ' + count + '건';

            return (
              <button type="button" key={key} data-monthly-bar={key} title={label}
                aria-label={label} aria-pressed={month === key}
                onClick={() => openList(key === month ? '' : key)}>
                <span className="tr-well">
                  <i style={{ height: (count * 100 / peak) + '%' }}>
                    {(count > 0 || key === month) && <span>{count}</span>}
                  </i>
                </span>
                <span className="tr-tick">{year.slice(2)}.{mm}</span>
              </button>
            );
          })}
        </div>}
      <div className="tr-filters">
        {([
          ['공식 자료만 보기', official, setOfficial],
          ['직접 인용만', direct, setDirect],
          ['지시만', directive, setDirective],
        ] as const).map(([label, checked, set]) =>
          <label key={label}><input type="checkbox" checked={checked}
            onChange={e => { set(e.target.checked); openList(month); }} />{label}</label>
        )}
      </div>
      <div className="tr-between tr-list-tools">
        {mode === 'closed' ? <>
          <span className="tr-note">발언 수·그래프·목록에만 적용</span>
          <button type="button" onClick={() => setMode(rows.some(r => r.isFeatured) ? 'featured' : 'all')}
            data-timeline-expand>{rows.some(r => r.isFeatured) ? '대표 발언 보기' : '발언 목록 보기'} <ChevronDown size={15} aria-hidden /></button>
        </> : <>
          <b>{month ? date(month) : mode === 'featured' ? '대표 발언' : '전체 발언'} {number(visible.length)}건</b>
          <div className="tr-meta">
            {month && <button type="button" onClick={() => openList()}>월 선택 해제</button>}
            {!month && rows.some(row => row.isFeatured) &&
              <button type="button" data-timeline-expand onClick={() => setMode(mode === 'all' ? 'featured' : 'all')}>
                {mode === 'all' ? '대표 발언만' : '전체 보기'}</button>}
            <button type="button" data-timeline-sort-toggle onClick={() => setOldest(!oldest)}>
              <ArrowUpDown size={14} aria-hidden />{oldest ? '오래된순' : '최신순'}</button>
            <button type="button" onClick={closeList}>목록 접기</button>
          </div>
        </>}
      </div>
      {mode !== 'closed' && <div className="tr-timeline">
        {!visible.length && <p>조건에 맞는 발언이 없습니다.</p>}
        {visible.map(item => <div key={item.id} data-timeline-date={item.date}>
          <TopicSource item={item} onOpenDocument={onOpenDocument} />
        </div>)}
        {!!visible.length && <button type="button" onClick={closeList}>목록 접기</button>}
      </div>}
      <WordPreview term={report.shortLabel || report.title} official={official} />
    </header>
  );
}
