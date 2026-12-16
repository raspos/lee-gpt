import { useId, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import type { TopicAnalysisReport, TopicEvidenceQuote, WordsAndActionsAnalysis } from '../../engine/topicAnalysis';
import { date, number, TopicSource, type OpenDocument } from './TopicSource';

// Keep the engine's matching vocabulary intact. Only the reading view uses plain-language labels.
const plainPrinciples: Record<string, string> = {
  '비거주 다주택·투기 수요 억제': '투기 목적의 주택 매입 억제',
  '공적주택·실수요 주택 공급 확대': '실수요자를 위한 주택 공급 확대',
  '집값 급락 시 공공 매입 완충 대비': '집값 급락에 대비한 공공 매입 준비',
  '농어촌·소멸위기 지역 기본소득 시범 추진': '농어촌 기본소득 시범사업',
  '재생에너지 수익의 지역 주민 소득 환원': '재생에너지 수익을 지역 주민과 공유',
  '안전성 전제 실용적 원전·SMR 활용 및 협력': '원전 활용과 국제 협력',
  '불요불급한 지출 구조조정과 재정 여력 관리': '지출을 조정해 재정 여력 확보',
  '민생·성장 마중물로서 적극적 재정 역할': '민생과 경제 성장을 위한 재정 지출 확대',
  '국익 중심의 한미 동맹 및 통상·산업 협력 병행': '한미 동맹과 통상·산업 협력',
  '주주 중심 지배구조 개선과 일반 투자자 보호': '주주와 일반 투자자의 권리 보호',
  '주가조작·불공정거래 무관용 엄단': '주가조작과 불공정 거래에 대한 처벌 강화',
  '수도권 일극 극복 및 5극 3특 다극 체제 전환': '수도권 집중 완화와 5극 3특 체제 전환',
  '첨단 반도체 경쟁력 확보와 전력·인재 인프라 확충': '반도체 산업 경쟁력 강화',
  '에너지 고속도로 구축을 통한 RE100·재생에너지 확대': '전력망 확충과 재생에너지 확대',
  '수사·기소 분리 및 기소권 남용 통제': '수사와 기소의 분리, 기소권 남용 방지',
  '가계대출 관리와 취약차주 채무조정 병행': '가계대출 관리와 취약 차주 채무 조정',
  '일터 사망사고·산업재해 근절 및 근로감독 강화': '산업재해 예방과 근로감독 강화',
  '임금체불 근절 및 노동권·노동시간 개선': '임금 체불 방지와 노동 조건 개선',
};

function principleHeadline(label: string, quarters: number) {
  const plain = plainPrinciples[label];
  if (!plain) return <>{label} · {quarters}개 분기에 걸쳐 언급</>;
  const objectParticle = (plain.charCodeAt(plain.length - 1) - 0xac00) % 28 ? '을' : '를';
  return <>{plain}{objectParticle} <em>{quarters}개 분기</em>에 걸쳐 언급했습니다</>;
}

type Axis = TopicAnalysisReport['analyses'][keyof TopicAnalysisReport['analyses']];
const sections = [
  ['01', '변화', '말의 변화'], ['02', '일관성', '이어진 입장'], ['03', '자리별', '자리별 발언'],
  ['04', '빈도', '언급 빈도 변화'], ['05', '이행', '발언과 후속 조치'],
] as const;
const periods = [['early', '이전'], ['recent', '최근']] as const;

function Card({ axis, headline, children, details }: {
  axis: Axis; headline: ReactNode; children?: ReactNode; details?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const title = sections[Number(axis.code) - 1][2];
  return (
    <section data-analysis-card={axis.code} tabIndex={-1} id={'analysis-' + axis.code}
      aria-labelledby={id + '-headline'} className="tr-card">
      <div className="tr-kicker"><span>{axis.code}</span>{title}</div>
      <h3 id={id + '-headline'}>{headline}</h3>
      {children}
      {(details || axis.detailAnalysis || axis.caveat) && <>
        <button type="button" className="tr-toggle" data-evidence-toggle
          aria-label={title + (open ? ' 근거 접기' : ' 근거 보기')}
          aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '근거 접기' : '근거 보기'} <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!open} className="tr-details">
          {open && <>
            {details}
            {axis.detailAnalysis && <><h4>상세 분석</h4><p>{axis.detailAnalysis}</p></>}
            {axis.caveat && <p className="tr-note">{axis.caveat}</p>}
          </>}
        </div>
      </>}
    </section>
  );
}

function Quotes({ label, items, open }: {
  label: string; items?: TopicEvidenceQuote[]; open: OpenDocument;
}) {
  if (!items?.length) return null;
  return <><h4>{label}</h4>
    {items.map(q => <TopicSource key={q.id} item={q} onOpenDocument={open} />)}
  </>;
}

function PeriodSources({ report, open }: { report: TopicAnalysisReport; open: OpenDocument }) {
  const [selected, setSelected] = useState<'early' | 'recent'>();
  const [limit, setLimit] = useState(5);
  const comparison = report.analyses.fadeOut.comparison;
  if (!comparison) return null;
  const range = selected && comparison[selected];
  const rows = range ? report.timeline.filter(t => t.date >= range.start && t.date <= range.end) : [];
  return <>
    <div className="tr-meta">
      {periods.map(([key, label]) => <button type="button" className="tr-link" key={key}
        aria-expanded={selected === key} disabled={!comparison[key].count}
        onClick={() => { setSelected(selected === key ? undefined : key); setLimit(5); }}>
        {label} 발언 {number(comparison[key].count)}건 <ChevronDown size={15} aria-hidden />
      </button>)}
    </div>
    {rows.slice(0, limit).map(item => <TopicSource item={item} key={item.id} onOpenDocument={open} />)}
    {limit < rows.length && <button type="button" className="tr-link" onClick={() => setLimit(limit + 10)}>
      발언 더 보기 ({limit} / {number(rows.length)})
    </button>}
  </>;
}

type PolicyItem = WordsAndActionsAnalysis['items'][number];
const statusLabels = { pending: '미확인', in_progress: '진행 중', completed: '확인' };

function sortedSteps(item: PolicyItem) {
  return [...item.steps].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
}

function PolicySummary({ item, onTrack }: { item: PolicyItem; onTrack: (id: string) => void }) {
  const steps = sortedSteps(item);
  const pending = steps.filter(s => s.status === 'pending');
  const known = steps.filter(s => s.status !== 'pending');
  const quantities = known.filter(s => /공급 목표 발표|발주 계획|준공·입주 사례/.test(s.stage));
  const district = quantities.find(s => s.stage === '준공·입주 사례')?.detail.match(/[가-힣]+구(?=\s)/)?.[0];
  // A reported target, an order plan and one occupancy case are different measures.
  // Never add them or use them to derive an achievement rate.
  return (
    <div className="tr-action">
      {quantities.length ? <>
        <dl className="tr-quantities">
          {quantities.map(s => {
            const amount = s.detail.match(/(?:연평균\s*)?(?:약\s*)?[\d,.]+\s*만?\s*(?:호|세대)/)?.[0];
            return <div key={s.stage}><dt>{s.stage}</dt><dd>{amount || s.detail}</dd></div>;
          })}
        </dl>
        {quantities.some(s => s.stage.includes('사례')) &&
          <p className="tr-note">준공·입주는 {district ? district + ' ' : ''}개별 단지 사례입니다. 이 수치만으로 전국 공급량이나 목표 달성률은 알 수 없습니다.</p>}
      </> : <>
        <strong>{item.title}</strong>
        <ol className="tr-dates">
          {known.filter((_, i) => i === 0 || i === known.length - 1).map(s =>
            <li key={s.stage}><time>{date(s.date)}</time><span>{s.stage}{s.status === 'in_progress' && ' · 진행 중'}</span></li>)}
        </ol>
      </>}
      {!!pending.length && <p className="tr-pending"><b>미확인</b> {pending.map(s => s.stage).join(' · ')}</p>}
      {item.policyId && <button type="button" className="tr-link" onClick={() => onTrack(item.policyId!)}>
        정책 이행 추적표 보기 <ArrowUpRight size={16} aria-hidden /></button>}
    </div>
  );
}

function jump(code: string) {
  const card = document.getElementById('analysis-' + code);
  card?.focus({ preventScroll: true });
  card?.scrollIntoView({ block: 'start' });
}

export function TopicInsights({ report, onOpenDocument: open, onTrack }: {
  report: TopicAnalysisReport; onOpenDocument: OpenDocument; onTrack: (id: string) => void;
}) {
  const { policyShift: shift, consistency, messageContext: context, fadeOut: frequency, wordsAndActions: action } = report.analyses;
  const pair = shift.periods;
  const comparison = frequency.comparison;
  const compared = pair ? pair.early.count + pair.recent.count : 0;
  const { principles } = consistency;
  const venues = context.contexts;
  const leaders = venues.filter(v => v.count === venues[0].count);
  const same = pair?.early.focus && pair.early.focus === pair.recent.focus;
  const showFocus = pair?.early.focus && pair?.recent.focus;
  const policies = action.items;
  const target = policies.find(item => item.steps.some(s => s.stage === '공급 목표 발표' && s.status === 'completed'));
  const diff = comparison && Math.sign(comparison.recent.per30d - comparison.early.per30d);
  const shareDiff = comparison && Math.sign(comparison.recent.sharePct - comparison.early.sharePct);
  return (
    <div className="tr-insights">
      <div className="tr-between tr-caption">
        <h2>주제 분석</h2>
        <span className="tr-note">전체 기간 · 공식 자료와 언론 보도 포함</span>
      </div>
      <nav aria-label="분석 항목 바로가기" data-analysis-nav>
        {sections.map(([code, short, title]) =>
          <button type="button" key={code} aria-label={title} onClick={() => jump(code)}>
            <span>{short}</span><span>{title}</span>
          </button>)}
      </nav>

      <Card axis={shift} headline={
        !pair ? '두 시기를 비교할 발언이 부족합니다' :
        shift.changeType === '환경 변화 대응' ? shift.headline :
        same ? <>두 시기 모두 <em>{pair.early.focus}</em> 관련 발언이 가장 많았습니다</> :
        !showFocus || shift.status !== 'confirmed' ? '발언의 중심이 바뀌었다고 보기 어렵습니다' :
        <>이전에는 <em>{pair.early.focus}</em>, 최근에는 <em>{pair.recent.focus}</em> 언급이 가장 많았습니다</>
      } details={<>
        {pair && <p className="tr-note">비교에 쓰인 발언 중 지시는 이전 {pair.early.directives}건, 최근 {pair.recent.directives}건입니다. 세부 의제의 빈도만으로 입장 번복을 판단할 수 없습니다.</p>}
        <Quotes label="이전 발언" items={shift.earlyQuotes} open={open} />
        <Quotes label="최근 발언" items={shift.recentQuotes} open={open} />
        <Quotes label="함께 볼 발언" items={shift.counterQuotes} open={open} />
        {shift.counterNote && <p>{shift.counterNote}</p>}
      </>}>
        {pair ? <div className="tr-pair">
          {periods.map(([key, label]) => {
            const p = pair[key];
            return <div key={key} className="tr-period">
              <div className="tr-stamp"><b>{label}</b> {date(p.start)} – {date(p.end)}</div>
              {p.focus ? <div className="tr-result"><strong>{p.focus}</strong><span>{number(p.count)}건 중 <b>{number(p.focusCount)}건</b></span></div>
                : <p>비교 대상 {number(p.count)}건 · 세부 의제 미분류</p>}
            </div>;
          })}
        </div> : <p className="tr-note">{shift.summary}</p>}
        {!!compared && compared !== report.timeline.length && <p className="tr-note tr-scope">
          전체 {number(report.timeline.length)}건 중 정책 내용을 확인할 수 있는 {number(compared)}건을 비교했습니다.
        </p>}
      </Card>

      <Card axis={consistency} headline={
        principles.length ? principleHeadline(principles[0].principle, principles[0].periodCount) :
        '여러 분기에 걸쳐 반복된 입장을 확인하기 어렵습니다'
      } details={<>
        {principles.map(p => <Quotes key={p.principle} label={p.principle} items={p.quotes} open={open} />)}
        <Quotes label="함께 볼 발언" items={consistency.counterQuotes} open={open} />
        {consistency.counterNote && <p>{consistency.counterNote}</p>}
      </>}>
        {!!principles.length && <>
          <p className="tr-note">{principles[0].spanLabel}</p>
          {principles.slice(1).map(p => <div className="tr-principle" key={p.principle}>
            <strong>{plainPrinciples[p.principle] || p.principle}</strong>
            <p className="tr-note">{p.spanLabel}</p>
          </div>)}
        </>}
      </Card>

      <Card axis={context} headline={
        !venues.length ? '발언을 자리별로 비교할 자료가 부족합니다' :
        leaders.length === 1 ? <><em>{venues[0].contextName}</em>에서 가장 많이 언급했습니다</> :
          '가장 많이 언급한 자리가 여러 곳입니다'
      } details={venues.length > 0 && <>
        {venues.map(v => v.hasRepresentative === false
          ? <p key={v.contextName} className="tr-note">{v.contextName} · 대표 인용을 고를 수 있는 자료가 부족합니다.</p>
          : <Quotes label={v.contextName} key={v.contextName} items={[v.quote]} open={open} />)}
      </>}>
        {!!venues.length && <>
          <p className="tr-note">발언이 많은 순서로 가장 자주 언급한 세부 의제를 정리했습니다.</p>
          <dl className="tr-venues">
            {venues.map(v => <div key={v.contextName}>
              <dt>{v.contextName} <b>{number(v.count)}건</b></dt>
              <dd>{v.focusCount ? <>{v.focusLabel} <b>{number(v.focusCount)}건</b></>
                : <>지시 발언 <b>{v.directiveCount || 0}건</b></>}</dd>
            </div>)}
          </dl>
        </>}
      </Card>

      <Card axis={frequency} headline={!comparison ? '언급 빈도를 비교할 기간이 부족합니다' :
        diff === 0 ? '30일당 발언 수가 이전과 같습니다' :
        <>30일당 발언이 <em>{diff === 1 ? '늘었습니다' : '줄었습니다'}</em></>
      } details={<>
        {comparison && <p>각 기간의 주제 발언 수를 해당 기간의 일수로 나누고 30을 곱했습니다. 비중은 같은 기간 전체 발언에서 이 주제가 차지한 비율입니다.</p>}
        {comparison ? <PeriodSources report={report} open={open} /> : <p>{frequency.periodNote}</p>}
        {frequency.items.map(item => <div key={item.subtopic}>
          <h4>{item.subtopic}</h4>
          <p>30일당 {number(item.earlyPer30d)}건 → {number(item.recentPer30d)}건</p>
          <p>전체 중 {number(item.earlySharePct)}% → {number(item.recentSharePct)}% · 마지막 언급 {date(item.lastDate)}</p>
          {item.implementationNote && <p>{item.implementationNote}</p>}
          {item.sampleQuote && <TopicSource item={item.sampleQuote} onOpenDocument={open} />}
        </div>)}
      </>}>
        {comparison ? <>
          {shareDiff !== diff && <p>전체 발언에서 차지한 비중은 {shareDiff === 0 ? '같습니다.' : shareDiff === 1 ? '높아졌습니다.' : '낮아졌습니다.'}</p>}
          <div className="tr-pair">
            {periods.map(([key, label]) => {
              const p = comparison[key];
              return <div key={key} className="tr-period" data-frequency-period={key}>
                <div className="tr-stamp"><b>{label}</b> {date(p.start)} – {date(p.end)}</div>
                <div className="tr-rate"><strong>{number(p.per30d)}건</strong> / 30일</div>
                <p className="tr-note">전체 {number(p.total)}건 중 {number(p.count)}건 <b>({number(p.sharePct)}%)</b></p>
              </div>;
            })}
          </div>
        </> : <p className="tr-note">이전과 최근 모두 전체 발언 기록이 있어야 비교할 수 있습니다.</p>}
      </Card>

      <Card axis={action} headline={
        target && target.steps.some(s => s.stage === '착공 실적' && s.status === 'pending')
          ? '공급 목표는 발표됐지만 착공 실적은 확인되지 않았습니다' :
        target ? target.title :
        !policies.some(p => p.policyId) ? '발언과 연결된 후속 자료를 찾지 못했습니다' :
        policies.length > 1 ? '관련 정책 ' + policies.length + '건의 진행 상황을 확인했습니다' :
        '정책 추적표에 ‘' + policies[0].statusStage + '’ 단계로 기록됐습니다'
      } details={policies.length > 0 && <>
        {policies.map(item => <div key={item.title}>
          <h4>{item.title}</h4>
          {item.sourceQuote && <TopicSource item={item.sourceQuote} onOpenDocument={open} />}
          <ol className="tr-steps">{sortedSteps(item).map((s, i) =>
            <li key={i}><div className="tr-meta">
              <b>{s.stage}</b><span>{statusLabels[s.status]}</span>{s.date && <time>{date(s.date)}</time>}
            </div><p>{s.detail}</p></li>
          )}</ol>
          {item.unverifiedNote && <p className="tr-note">{item.unverifiedNote}</p>}
        </div>)}
      </>}>
        {policies.map(item => <PolicySummary key={item.title} item={item} onTrack={onTrack} />)}
        {policies.some(p => p.policyId) && <p className="tr-note">주제와 관련된 정책입니다. 발언과 조치의 직접 연결 여부는 추적표에서 확인하세요.</p>}
      </Card>
    </div>
  );
}
