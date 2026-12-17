import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronRight, RotateCcw, Search } from 'lucide-react';
import type { TrackedPolicy, TrackerDataset, TrackerDirective } from '../types';
import './trackerReport.css';

interface TrackerViewProps {
  trackerData: TrackerDataset | null;
  selectedPolicyId: string;
  onSelectPolicyId: (id: string) => void;
  onOpenDocument: (docId: string) => void;
}

// 과제 후보(task_status)와 후속 문서 후보(followup_status)는 집계 단위가 다르다.
const followups = {
  direct: {
    label: '직접 연결 확인',
    note: '공식 문서가 지시와 후속 조치를 직접 연결합니다. 연결을 확인한 단계와 과제 전체의 완료 여부는 구분합니다.',
  },
  action: {
    label: '관련 조치 확인·직접 연결 미확인',
    note: '지시 내용과 일치하는 조치가 일부 또는 전부 확인됐습니다. 이 지시로 이뤄졌는지, 과제가 완료됐는지는 확인되지 않았습니다.',
  },
  candidate: {
    label: '문서 후보만 있음',
    note: '관련 문서 후보를 찾았지만 요청한 조치가 이뤄졌다는 근거는 부족합니다.',
  },
  none: {
    label: '문서 후보 없음',
    note: '조회한 공개 자료에서 요청한 조치와 대조할 문서 후보를 찾지 못했습니다.',
  },
};
function followupOf(policy: TrackedPolicy): keyof typeof followups {
  // 데이터가 갱신되는 동안 이전 형식의 캐시도 표시한다.
  return policy.followup_status || (policy.direct_link ? 'direct' :
    policy.related_followup_docs.some(d => !d.other_basis) ? 'candidate' : 'none');
}

const labels = {
  paragraphs: '검토한 지시 문단',
  confirmed: '추적 과제',
  direct: followups.direct.label,
  action: followups.action.label,
  documents: followups.candidate.label,
  none: followups.none.label,
  unverified: '후속 조치 미확인',
  candidate: '검토 대기',
  reviewed: '검토 결과',
  excluded: '지시 아님',
  held: '근거 부족',
  duplicate: '중복 기록',
  additional: '추가 지시',
  archived: '이전 기록',
};
type View = Exclude<keyof typeof labels, 'excluded' | 'held' | 'duplicate' | 'additional'>;
const count = (n: number) => n.toLocaleString('ko-KR') + '건';
const date = (s: string) => s ? s.replace(/-/g, '.') : '미확인';
const unique = (entries: string[]) => [...new Set(entries.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
const defaults = { outcome: '', query: '', days: '', ministry: '', category: '', stage: '', flag: '' };
const filters = [
  ['repeat', '반복 지시', (p: TrackedPolicy) => p.repeat_directive_count > 1],
  ['overdue', '명시 기한 경과', (p: TrackedPolicy) => p.overdue],
  ['announced', '발표 후 시행 미확인', (p: TrackedPolicy) => p.announced_not_implemented],
  ['recent', '최근 확인된 후속 조치 · 30일', (p: TrackedPolicy) => p.recent_followup],
] as const;

function Source({ url, label = '원문 보기' }: { url?: string; label?: string }) {
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">
    {label} <ArrowUpRight size={15} aria-hidden />
  </a> : null;
}

function MinistryCoverage({ coverage }: { coverage: TrackerDataset['coverage'] }) {
  if (!coverage.by_ministry?.length) return null;
  return <details className="pt-coverage">
    <summary>부처·기관별 본문 확보 현황</summary>
    <p>수집한 후속 자료를 문서 주소별로 한 번씩 셌습니다. 최근 공개일은 본문을 확보한 문서 중 가장 최근의 공개일입니다.</p>
    <p>미확보 건수가 많은 순입니다. 기관이 명확하지 않은 자료는 미분류로 모았습니다.</p>
    <div className="pt-coverage-scroll" role="region" aria-label="부처·기관별 문서 수" tabIndex={0}>
      <table aria-label="부처·기관별 본문 확보 현황">
        <thead><tr>
          <th scope="col">기관명</th>
          <th scope="col">수집</th>
          <th scope="col">확보</th>
          <th scope="col">미확보</th>
          <th scope="col">최근 공개일</th>
        </tr></thead>
        <tbody>{coverage.by_ministry.map(row => (
          <tr key={row.ministry} data-coverage-ministry={row.ministry}>
            <th scope="row">{row.ministry}</th>
            <td>{row.collected.toLocaleString('ko-KR')}</td>
            <td>{row.usable.toLocaleString('ko-KR')}</td>
            <td>{row.skipped.toLocaleString('ko-KR')}</td>
            <td>{row.last_usable_published
              ? <time dateTime={row.last_usable_published}>{date(row.last_usable_published)}</time>
              : '미확인'}</td>
          </tr>
        ))}</tbody>
        <tfoot><tr>
          <th scope="row">합계</th>
          <td>{coverage.collected.toLocaleString('ko-KR')}</td>
          <td>{coverage.usable.toLocaleString('ko-KR')}</td>
          <td>{coverage.skipped.toLocaleString('ko-KR')}</td>
          <td>{date(coverage.to)}</td>
        </tr></tfoot>
      </table>
    </div>
    <p>본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.</p>
  </details>;
}

function Directive({ row, open }: { row: TrackerDirective; open: (id: string) => void }) {
  return <>
    {row.directive_date && row.directive_date !== row.date && <p className="pt-muted">자료 게시일 · {date(row.date)}</p>}
    <p>{row.text}</p>
    {(row.target || row.action) && <p className="pt-meta">
      {row.target && <span>지시 대상 · {row.target}</span>}
      {row.action && <span>요청 사항 · {row.action}</span>}
    </p>}
    {row.speaker_evidence && <blockquote>화자 확인 · {row.speaker_evidence} <Source url={row.url} label="브리핑 원문" /></blockquote>}
    {row.target_evidence && <blockquote>{row.target_evidence} <Source url={row.target_source_url} label="지시 대상 근거" /></blockquote>}
    {row.deadline && <p className="pt-muted">명시 기한 · {date(row.deadline)} {row.deadline_text}</p>}
    {row.reason && <p className="pt-muted">{row.reason}</p>}
    <div className="pt-links">
      {row.doc_id && <button type="button" onClick={() => open(row.doc_id)}>전문 보기</button>}
      <Source url={row.url} />
      {row.secondary_urls?.map((url, i) => <Source key={url} url={url} label={'추가 출처 ' + (i + 1)} />)}
    </div>
  </>;
}

function PolicyDetail({ policy: p, coverage, open, back, related, select }: {
  related: TrackedPolicy[];
  select: (id: string) => void;
  policy: TrackedPolicy; coverage: TrackerDataset['coverage']; open: (id: string) => void; back: () => void;
}) {
  const confirmed = p.task_status === 'confirmed';
  const status = followupOf(p);
  const pending = p.stages.filter(s => s.status === 'pending');
  const records = [
    ...p.directives.map(row => ({ date: row.directive_date || row.date, row })),
    ...p.events.map(event => ({ date: event.date, event })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const eventSources = new Set(p.events.filter(e => e.independently_verified).map(e => e.url));
  const docs = p.related_followup_docs.filter(d => d.explicit_citation || !eventSources.has(d.url)).sort((a, b) =>
    Number(b.explicit_citation) - Number(a.explicit_citation) || a.published_date.localeCompare(b.published_date));
  return <>
    <button type="button" className="pt-back" onClick={back}><ArrowLeft size={17} aria-hidden /> 목록으로</button>
    <div className="pt-meta">{labels[p.task_status]} · {p.policy_major}</div>
    <h1>{p.title}</h1>
    {!confirmed && <p className="pt-warning">{p.review
      ? '이 기록은 별도 추적 과제로 집계하지 않습니다.'
      : '추적 과제 집계에서 제외한 ' + labels[p.task_status] + '입니다.'}</p>}
    {related.length > 0 && <div className="pt-links">
      {related.map(t => <button type="button" key={t.policy_id} onClick={() => select(t.policy_id)}>
        {labels[t.task_status]} · {t.title} <ChevronRight size={16} aria-hidden />
      </button>)}
    </div>}
    {p.verification_reason && (confirmed || !p.review) && !(confirmed && p.unverified) && <p>{p.verification_reason}</p>}
    {confirmed && <dl className="pt-info">
      <div><dt>최초 지시일</dt><dd>{date(p.first_directive_date)}</dd></div>
      <div><dt>최근 지시일</dt><dd>{date(p.latest_directive_date)}</dd></div>
      <div><dt>마지막 자료 확인일</dt><dd>{date(p.last_verified_date)}</dd></div>
      <div><dt>확인된 담당 부처</dt><dd>{p.ministries.join(' · ') || '미확인'}</dd></div>
      <div><dt>명시 기한</dt><dd>{p.has_explicit_deadline ? (p.directives.find(d => d.deadline === p.target_deadline)?.deadline_text || date(p.target_deadline)) : '미확인'}
        {p.overdue && <span className="pt-warning"> · 명시 기한 경과</span>}</dd></div>
      <div><dt>최초 지시 후 경과</dt><dd>{p.first_directive_date ? p.elapsed_days_since_first_directive + '일' : '미확인'}</dd></div>
    </dl>}
    {confirmed && <div className="pt-note" data-followup-status={status}>
      <strong>{followups[status].label}</strong>
      <p>{followups[status].note}</p>
      {p.first_directive_date && coverage.from && p.first_directive_date < coverage.from &&
        <p>지시일부터 첫 수집 본문 이전까지는 대조할 자료가 없습니다.</p>}
      {p.unverified && <p>공개 자료에서 후속 조치 미확인 · 실제 미이행을 뜻하지 않습니다.</p>}
      {p.announced_not_implemented && <strong>발표 후 시행 미확인</strong>}
      <p>조회 범위 · {date(coverage.from)} ~ {date(coverage.to)}<br />{coverage.description}</p>
      <p>마지막 확인일 · {date(p.last_verified_date)}</p>
    </div>}
    {records.length > 0 && <section>
      <h2>{confirmed ? "지시와 관련 사건" : "검토한 원문"}</h2>
      {confirmed && <p className="pt-muted">날짜순으로 정리했습니다. 지시와 직접 연결된 자료는 근거 문장을 함께 표시합니다.</p>}
      <ol className="pt-sequence">
        {records.map((record, i) => 'row' in record ?
          <li key={record.row.paragraph_id} data-record-date={record.date} data-directive={record.row.paragraph_id}>
            <div className="pt-meta"><time>{date(record.date)}</time><b>{confirmed ? '지시' : '검토 문단'}</b>
              {confirmed && record.row.speaker + ' · '}{record.row.kind}</div>
            <h3>{record.row.title}</h3>
            <Directive row={record.row} open={open} />
          </li> :
          <li key={i} data-record-date={record.date} data-event={record.event.stage}
            data-action-evidence={record.event.independently_verified ? 'independent' : undefined}>
            <div className="pt-meta"><time dateTime={record.date}>{date(record.date)}</time><b>{record.event.stage}</b></div>
            {record.event.independently_verified && <p className="pt-action-note">
              관련 조치 확인 · 날짜는 근거 문서 공개일입니다. 지시와의 직접 연결이나 과제 완료 여부는 확인되지 않았습니다.
            </p>}
            {record.event.scope && <p className="pt-muted">확인 범위 · {record.event.scope}</p>}
            <p>{record.event.detail}</p>
            {record.event.evidence && (record.event.independently_verified || record.event.evidence !== record.event.detail) &&
              <blockquote>{record.event.evidence}</blockquote>}
            <Source url={record.event.url} label={record.event.independently_verified ? '조치 확인 원문' : '사건 근거'} />
          </li>)}
      </ol>
    </section>}
    {pending.length > 0 && <section>
      <h2>근거 미확인 단계</h2>
      {pending.map(s => <p key={s.stage}><strong>{s.stage}</strong> · {s.detail}</p>)}
    </section>}
    {docs.length > 0 && <section>
      <h2>{p.direct_link ? '직접 연결 근거와 관련 자료' : docs.every(d => d.other_basis) ? '다른 정책의 후속 조치' : '관련 문서 후보'}</h2>
      {docs.some(d => !d.other_basis && !d.explicit_citation) &&
        <p className="pt-muted">문서 후보는 추가 확인을 위한 자료입니다. 후속 조치나 지시 이행의 근거로 집계하지 않습니다.</p>}
      {docs.map(d => {
        const direct = p.direct_link && d.explicit_citation && d.evidence && d.speech_url && d.url;
        return <article key={d.doc_id} className="pt-doc" data-link-type={direct ? 'direct' : d.other_basis ? 'other' : 'related'}>
          <div className="pt-meta"><b>{direct ? '직접 연결 확인' : d.other_basis ? '관련 자료 · 직접 연결 미확인 · 후보 집계 제외' : '문서 후보 · 관련 자료 · 직접 연결 미확인'}</b>
            <time>{date(d.published_date)}</time>{d.ministry}</div>
          <h3>{d.title}</h3>
          {direct ? <>
            <Source url={d.speech_url} label="대통령 지시 근거" />
            <blockquote>{d.speech_excerpt}</blockquote>
            <Source url={d.url} label="후속 조치 근거" />
            {d.evidence_context && d.evidence_context !== d.evidence && <blockquote>{d.evidence_context}</blockquote>}
            <blockquote>{d.evidence}</blockquote>
            {d.corroboration_excerpt && <>
              <Source url={d.corroboration_url} label="지시일 확인 자료" />
              <blockquote>{d.corroboration_excerpt}</blockquote>
            </>}
          </> : <>
            {d.other_basis && <blockquote>별도 근거 · {d.other_basis}</blockquote>}
            <p className="pt-muted">{d.summary}</p>
            <Source url={d.url} label="공식 문서" />
          </>}
        </article>;
      })}
    </section>}
    {(p.legislation_bill || p.budget_status) && <section>
      <h2>법령과 예산</h2>
      {p.legislation_bill && <p>{p.legislation_bill}</p>}
      {p.budget_status && <p>{p.budget_status}</p>}
    </section>}
    <button type="button" className="pt-back" onClick={back}><ArrowLeft size={17} aria-hidden /> 목록으로</button>
  </>;
}

export function TrackerView({ trackerData, selectedPolicyId, onSelectPolicyId, onOpenDocument }: TrackerViewProps) {
  const [view, setView] = useState<View>('confirmed');
  const [filter, setFilter] = useState(defaults);
  const root = useRef<HTMLDivElement>(null);
  const returning = useRef('');
  const detail = selectedPolicyId && trackerData?.policies.find(p =>
    p.policy_id === selectedPolicyId || p.aliases?.includes(selectedPolicyId));
  useLayoutEffect(() => {
    const row = !detail && returning.current && document.getElementById(returning.current);
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'center' });
      returning.current = '';
    } else root.current?.scrollIntoView({ block: 'start' });
  }, [detail, trackerData]);

  const groups = useMemo(() => {
    const all = trackerData?.policies ?? [];
    const confirmed = all.filter(p => p.task_status === 'confirmed');
    // A paragraph can carry distinct directives for more than one task.
    const byParagraph = new Map<string, { row: TrackerDirective; tasks: TrackedPolicy[] }>();
    for (const policy of all) {
      for (const row of policy.directives || []) {
        const entry = byParagraph.get(row.paragraph_id);
        if (entry) entry.tasks.push(policy);
        else byParagraph.set(row.paragraph_id, { row, tasks: [policy] });
      }
    }
    return {
      confirmed,
      direct: confirmed.filter(p => followupOf(p) === 'direct'),
      action: confirmed.filter(p => followupOf(p) === 'action'),
      documents: confirmed.filter(p => followupOf(p) === 'candidate'),
      none: confirmed.filter(p => followupOf(p) === 'none'),
      unverified: confirmed.filter(p => p.unverified),
      reviewed: all.filter(p => !!p.review),
      candidate: all.filter(p => p.task_status === 'candidate'),
      archived: all.filter(p => p.task_status === 'archived'),
      paragraphs: [...byParagraph.values()].sort((a, b) => b.row.date.localeCompare(a.row.date)),
    };
  }, [trackerData]);

  if (!trackerData) return <p role="status" className="p-8">추적 자료를 불러오는 중입니다…</p>;
  const { coverage, methodology_note, summary, exclusion_reasons } = trackerData;
  if (!coverage) return <p role="alert" className="p-8">새 추적 자료가 필요합니다. 페이지를 새로고침해 주세요.</p>;
  const back = () => onSelectPolicyId('');
  if (detail) return <div className="tracker-report pt-detail" ref={root}>
    <PolicyDetail policy={detail} coverage={coverage} open={onOpenDocument} back={back}
      select={onSelectPolicyId} related={trackerData.policies.filter(t =>
        t.policy_id === detail.review?.link || t.policy_id === detail.split_from ||
        t.split_from === detail.policy_id || (t.review?.link === detail.policy_id && t.task_status === 'duplicate'))} />
  </div>;
  if (selectedPolicyId) return <div className="tracker-report" ref={root}>
    <p role="alert">이 주소의 과제를 찾을 수 없습니다.</p><button type="button" onClick={back}>목록으로</button>
  </div>;

  const show = (id: string, row: string) => { returning.current = row; onSelectPolicyId(id); };
  const selectView = (next: View) => { setView(next); setFilter(defaults); };
  const selectedStatus = view === 'documents' ? 'candidate' :
    view === 'direct' || view === 'action' || view === 'none' ? view : null;
  const isTask = view === 'confirmed' || view === 'unverified' || !!selectedStatus;
  const base = view === 'paragraphs' ? [] : groups[view];
  const needle = filter.query.replace(/\s/g, '').toLowerCase();
  const matches = (text: string) => text.replace(/\s/g, '').toLowerCase().includes(needle);
  const predicate = filters.find(([id]) => filter.flag === id)?.[2];
  const policies = base.filter(p =>
    (!filter.outcome || p.review?.outcome === filter.outcome) &&
    (!filter.days || (p.unverified && p.elapsed_days_since_first_directive >= Number(filter.days))) &&
    (!filter.ministry || p.ministries.includes(filter.ministry)) &&
    (!filter.category || p.policy_major === filter.category) &&
    (!filter.stage || p.current_stage === filter.stage) &&
    (!predicate || predicate(p)) &&
    (!needle || matches([p.title, ...p.ministries, ...p.directives.map(d => d.text)].join(' '))));
  const paragraphs = view === 'paragraphs' ? groups.paragraphs.filter(({ row }) =>
    !needle || matches([row.title, row.text, row.target].join(' '))) : [];

  function metric(key: View) {
    return <button type="button" key={key} data-tracker-view={key} aria-pressed={view === key}
      onClick={() => selectView(key)}><span>{labels[key]}</span> <b>{count(groups[key].length)}</b></button>;
  }
  function options(key: 'category' | 'stage' | 'ministry', label: string, values: string[]) {
    return <select aria-label={label} value={filter[key]}
      onChange={e => setFilter({ ...filter, [key]: e.target.value })}>
      <option value="">{label} 전체</option>
      {unique(values).map(value => <option key={value}>{value}</option>)}
    </select>;
  }

  return <div className="tracker-report" ref={root}>
    <h1>정책 이행 추적</h1>
    <p className="pt-muted">본문을 확보한 후속 자료의 공개 기간 · {date(coverage.from)} ~ {date(coverage.to)}</p>
    <p className="pt-muted pt-definition">{coverage.description}</p>
    <nav className="pt-counts" aria-label="집계별 근거 목록">
      {metric('paragraphs')}{metric('confirmed')}
    </nav>
    <h2 className="pt-followup-heading">추적 과제별 후속 자료 확인 결과</h2>
    <nav className="pt-counts pt-followups" aria-label="후속 조치 확인 상태별 과제">
      {metric('direct')}{metric('action')}{metric('documents')}{metric('none')}
    </nav>
    <p className="pt-muted pt-definition">한 과제는 한 번만 셉니다. 후속 조치 미확인에는 문서 후보만 있는 과제와 후보가 없는 과제가 포함됩니다.</p>
    <div className="pt-modes">
      {metric('unverified')}{metric('reviewed')}{metric('candidate')}{!!groups.archived.length && metric('archived')}
    </div>
    <MinistryCoverage coverage={coverage} />
    <details>
      <summary>집계 기준과 조회 범위</summary>
      <p>지시로 표시된 문단 {count(summary.raw_directive_paragraphs)} 중 {count(summary.excluded_directive_paragraphs)}을 제외하고
        {' '}{count(groups.paragraphs.length)}을 검토했습니다.</p>
      {!!exclusion_reasons?.length && <p>제외 사유 · {exclusion_reasons.map(r => r.reason + ' ' + count(r.count)).join(' · ')}</p>}
      <p>같은 지시를 묶어 과제 하나로 셉니다. 같은 문단 안에서도 지시 대상과 행동이 다르면 과제를 나눕니다. 검토 결과는 후보 단위로 셉니다. 근거 부족·지시 아님·중복 기록은 확정 과제에서 제외합니다.</p>
      {Object.values(followups).map(item => <p key={item.label}><b>{item.label}</b> · {item.note}</p>)}
      <p>{methodology_note}</p>
    </details>

    <section aria-label="목록 필터">
      <div className="pt-meta pt-filter-head">
        <h2>{labels[view]} <span data-tracker-count>{count(policies.length + paragraphs.length)}</span></h2>
        <button type="button" onClick={() => setFilter(defaults)}><RotateCcw size={14} aria-hidden /> 조건 초기화</button>
      </div>
      {selectedStatus && <p className="pt-muted pt-definition">{followups[selectedStatus].note}</p>}
      {view === 'unverified' && <p className="pt-muted pt-definition">공개 자료에서 후속 조치를 확인하지 못했습니다. 실제 미이행을 뜻하지 않습니다.</p>}
      <div className="pt-search">
        <Search size={17} aria-hidden />
        <input type="search" aria-label="근거 목록 검색" value={filter.query}
          placeholder={view === 'paragraphs' ? '지시 내용·제목 검색' : '과제명·담당 부처·지시 내용 검색'}
          onChange={e => setFilter({ ...filter, query: e.target.value })} />
      </div>
      {view === 'reviewed' && <>
        <p className="pt-muted">후보마다 원문과 판정 근거를 확인할 수 있습니다. 같은 과제에 추가된 지시도 각각 검토한 기록으로 셉니다.</p>
        <div className="pt-modes" aria-label="검토 결과 필터">
          {(['confirmed', 'held', 'excluded', 'duplicate'] as const).map(key =>
            <button type="button" key={key} data-review={key} aria-pressed={filter.outcome === key}
              onClick={() => setFilter({ ...filter, outcome: filter.outcome === key ? '' : key })}>
              {key === 'confirmed' ? '지시 확인' : labels[key]} {count(summary.review_outcomes?.[key] ?? 0)}
            </button>)}
        </div>
      </>}
      {isTask && <>
        <div className="pt-controls">
          <select aria-label="후속 조치 미확인 기간" value={filter.days}
            disabled={selectedStatus === 'action' || selectedStatus === 'direct'}
            onChange={e => setFilter({ ...filter, days: e.target.value })}>
            <option value="">미확인 기간 전체</option>
            {[30, 60, 90].map(n => <option key={n} value={n}>지시 후 {n}일 이상 미확인</option>)}
          </select>
          {options('ministry', '담당 부처', base.flatMap(p => p.ministries))}
          {options('category', '분야', base.map(p => p.policy_major))}
          {options('stage', '단계', base.map(p => p.current_stage))}
        </div>
        <div className="pt-modes" role="group" aria-label="취재 조건">
          {filters.map(([id, label]) => <button type="button" key={id} data-tracker-filter={id}
            aria-pressed={filter.flag === id} onClick={() => setFilter({ ...filter, flag: filter.flag === id ? '' : id })}>
            {label}</button>)}
        </div>
      </>}
    </section>

    <div className="pt-results">
      {!paragraphs.length && !policies.length && <p role="status">조건에 맞는 기록이 없습니다.</p>}
      {paragraphs.map(({ row, tasks }) => <article key={row.paragraph_id} data-paragraph-id={row.paragraph_id}>
        <div className="pt-meta"><time>{date(row.date)}</time>{row.status === 'confirmed' && row.speaker + ' · '}{row.kind}</div>
        <h3>{row.title}</h3>
        <Directive row={row} open={onOpenDocument} />
        {tasks.map((policy, i) => <button key={policy.policy_id} type="button" id={'paragraph-' + row.paragraph_id + '-' + i}
          onClick={() => show(policy.policy_id, 'paragraph-' + row.paragraph_id + '-' + i)}>
          {labels[policy.task_status]} {tasks.length > 1 ? i + 1 : ''} 보기 <ChevronRight size={16} aria-hidden /></button>)}
      </article>)}
      {policies.map(p => <button type="button" key={p.policy_id} className="pt-result" data-policy-id={p.policy_id}
        id={'policy-' + p.policy_id} onClick={() => show(p.policy_id, 'policy-' + p.policy_id)}>
        <span>
          <span className="pt-meta">{view === 'reviewed' && <b>{labels[p.task_status]}</b>} {p.policy_major} · {p.task_status === 'confirmed' ? p.ministries.join(' · ') || '담당 부처 미확인' : date(p.directives[0]?.date || '')}</span>
          <strong>{p.title}</strong>
          <span className="pt-meta">
            {p.task_status === 'confirmed' && p.first_directive_date && <span>{date(p.first_directive_date)}부터 {p.elapsed_days_since_first_directive}일 경과</span>}
            {p.task_status === 'confirmed' && <b data-followup-status={followupOf(p)}>{followups[followupOf(p)].label}</b>}
            {p.overdue && <b className="pt-warning">명시 기한 경과</b>}
            {p.repeat_directive_count > 1 && <span>지시 {p.repeat_directive_count}회</span>}
          </span>
        </span><ChevronRight size={18} aria-hidden />
      </button>)}
    </div>
  </div>;
}
