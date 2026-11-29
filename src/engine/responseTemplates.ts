/**
 * 자연어 문장 라이브러리
 *
 * 원칙
 * - 근거가 없으면 템플릿을 쓰지 않는다: 모든 {변수}가 채워져야 쓸 수 있고, when 조건을 만족해야 한다.
 * - 한 답변에서 같은 문장을 다시 쓰지 않는다 (사용한 id 기록).
 * - 대통령의 심리·의도를 추측하거나 가치 판단을 덧붙이는 문장은 넣지 않는다.
 * - 서비스의 설명 문장과 대통령의 발언(인용 블록)은 구분된다. 템플릿은 서비스 문장에만 쓰인다.
 */
import { hashString } from './normalize';
import type { AnswerIntent } from './types';

export interface TemplateCtx {
  intent: AnswerIntent;
  count: number;
  facetCount: number;
  exactMissing: boolean;
  allReported: boolean;
  hasDirect: boolean;
  spanDays: number;
  hasTracker: boolean;
  hasStats: boolean;
  usedContext: boolean;
}

export type Slot =
  | 'intro_direct'
  | 'intro_single'
  | 'intro_facets'
  | 'intro_stance'
  | 'intro_recent'
  | 'intro_change'
  | 'intro_impl'
  | 'intro_impl_none'
  | 'intro_numeric'
  | 'intro_time'
  | 'intro_overview'
  | 'intro_compare'
  | 'intro_directive'
  | 'intro_context'
  | 'intro_latest'
  | 'intro_summary'
  | 'intro_summary_facets'
  | 'trans_background'
  | 'lead_speech'
  | 'lead_sns'
  | 'lead_briefing_quote'
  | 'lead_briefing_indirect'
  | 'lead_news_quote'
  | 'lead_news_indirect'
  | 'lead_same_doc'
  | 'trans_more'
  | 'trans_later'
  | 'trans_earlier'
  | 'trans_contrast'
  | 'trans_impl'
  | 'trans_stats'
  | 'notice_exact_missing'
  | 'notice_related_only'
  | 'notice_reported'
  | 'notice_change'
  | 'notice_impl'
  | 'notice_stats'
  | 'notice_overview'
  | 'none'
  | 'none_hint'
  | 'close_summary'
  | 'close_topic'
  | 'close_impl'
  | 'close_change'
  | 'close_sources'
  | 'also_in';

interface Template {
  id: string;
  slot: Slot;
  text: string;
  when?: (c: TemplateCtx) => boolean;
}

const T: Template[] = [
  // ── 도입: 직접 발언
  { id: 'id1', slot: 'intro_direct', text: '{topic}와 관련해 가장 직접적으로 관련된 발언은 다음과 같습니다.', when: (c) => c.count >= 1 && !c.exactMissing },
  { id: 'id2', slot: 'intro_direct', text: '이재명 대통령은 {topic}에 대해 {count}차례 공개적으로 언급한 기록이 확인됩니다.', when: (c) => c.count >= 2 && !c.exactMissing },
  { id: 'id3', slot: 'intro_direct', text: '확인된 공개 발언 가운데 {topic}와 직접 맞닿은 내용을 정리했습니다.', when: (c) => c.count >= 2 },
  { id: 'id4', slot: 'intro_direct', text: '취임 이후 공개 발언을 살펴보면 {topic}와 관련된 언급이 {count}건 확인됩니다.', when: (c) => c.count >= 2 },
  { id: 'id6', slot: 'intro_direct', text: '이재명 대통령은 {topic}와 관련해 여러 차례 입장을 밝혔습니다.', when: (c) => c.count >= 3 && !c.exactMissing },
  { id: 'id7', slot: 'intro_direct', text: '{topic}에 관한 발언 중 질문과 가장 가까운 것부터 보겠습니다.', when: (c) => c.count >= 2 },
  { id: 'id8', slot: 'intro_direct', text: '관련 발언은 주로 {kinds}에서 확인됩니다.', when: (c) => c.count >= 2 },
  // ── 도입: 근거 1건
  { id: 'is1', slot: 'intro_single', text: '{topic}와 직접 관련된 발언은 현재 1건이 확인됩니다.' },
  { id: 'is2', slot: 'intro_single', text: '확보된 공개 발언에서 {topic}를 직접 다룬 기록은 한 건입니다.' },
  { id: 'is3', slot: 'intro_single', text: '{topic}에 대해서는 다음 발언 하나가 가장 직접적인 근거입니다.' },
  { id: 'is4', slot: 'intro_single', text: '관련 기록은 많지 않지만, {date}의 발언에서 {topic}가 직접 언급됩니다.' },
  // ── 도입: 세부 방향(소제목)이 둘 이상
  { id: 'if1', slot: 'intro_facets', text: '이재명 대통령의 {topic} 관련 공개 발언에서는 {facets}{facetJosa} 방향이 확인됩니다.' },
  { id: 'if2', slot: 'intro_facets', text: '취임 이후 공개 발언을 살펴보면 {topic}와 관련해 크게 {facetCount}가지 흐름이 보입니다. {facets}입니다.' },
  { id: 'if3', slot: 'intro_facets', text: '{topic}에 관한 발언은 {facets}{facetJosa} 두 갈래로 나눠 볼 수 있습니다.', when: (c) => c.facetCount === 2 },
  { id: 'if4', slot: 'intro_facets', text: '핵심부터 말씀드리면, 공개 발언에서 확인되는 방향은 {facets}입니다.' },
  { id: 'if5', slot: 'intro_facets', text: '{topic}와 관련된 발언은 {facets}에 무게가 실려 있습니다.' },
  // ── 도입: 정책 입장
  { id: 'ist1', slot: 'intro_stance', text: '{topic}에 대한 입장은 다음 발언들에서 확인할 수 있습니다.' },
  { id: 'ist2', slot: 'intro_stance', text: '공개 발언을 기준으로 보면 {topic}에 관한 정책 방향은 아래와 같이 정리됩니다.' },
  { id: 'ist3', slot: 'intro_stance', text: '{topic}와 관련해 이재명 대통령이 밝힌 방향을 원문 중심으로 정리했습니다.' },
  { id: 'ist4', slot: 'intro_stance', text: '{topic}에 대한 입장은 {count}건의 공개 발언에서 확인됩니다.', when: (c) => c.count >= 2 },
  { id: 'ist5', slot: 'intro_stance', text: '확인된 발언으로 보면 {topic}에 대한 정책 방향은 비교적 분명하게 드러납니다.', when: (c) => c.count >= 3 && c.hasDirect },
  // ── 도입: 최근 동향
  { id: 'ir1', slot: 'intro_recent', text: '{topic}에 관한 가장 최근 발언은 {date}에 나왔습니다.' },
  { id: 'ir2', slot: 'intro_recent', text: '최근 발언을 날짜순으로 보면, 가장 가까운 기록은 {date}입니다.' },
  { id: 'ir3', slot: 'intro_recent', text: '최근 공개 발언 중 {topic}와 관련된 내용은 다음과 같습니다.' },
  { id: 'ir4', slot: 'intro_recent', text: '자료 기준일({maxDate})에 가까운 발언부터 정리했습니다.' },
  // ── 도입: 정책 변화
  { id: 'ic1', slot: 'intro_change', text: '{topic} 관련 발언을 시간순으로 정리해보겠습니다.' },
  { id: 'ic2', slot: 'intro_change', text: '{first}부터 {last}까지 {topic} 관련 발언을 순서대로 보겠습니다.' },
  { id: 'ic3', slot: 'intro_change', text: '시기별로 {topic} 관련 발언의 강조점을 비교해보겠습니다.', when: (c) => c.count >= 2 },
  { id: 'ic4', slot: 'intro_change', text: '{topic}에 관한 발언은 {first}에 처음 확인되고, 가장 최근 기록은 {last}입니다.', when: (c) => c.count >= 2 },
  // ── 도입: 정책 이행
  { id: 'im1', slot: 'intro_impl', text: '이 질문은 발언과 실제 정책 이행을 나눠 살펴볼 필요가 있습니다.' },
  { id: 'im2', slot: 'intro_impl', text: '{policy} 과제는 이행 추적 자료 기준으로 현재 ‘{stage}’ 단계입니다.' },
  { id: 'im3', slot: 'intro_impl', text: '대통령 지시 이후 진행 상황을 단계별로 보면 다음과 같습니다.' },
  { id: 'im4', slot: 'intro_impl', text: '확인된 자료를 기준으로 지시·발표·입법·시행 단계를 나눠 정리했습니다.' },
  { id: 'imn1', slot: 'intro_impl_none', text: '{topic}와 관련해 이행 단계를 추적하고 있는 정책 과제는 아직 없습니다.' },
  { id: 'imn2', slot: 'intro_impl_none', text: '{topic}는 현재 이행 추적 대상 과제에 포함돼 있지 않아, 확인된 것은 발언·지시 단계까지입니다.' },
  { id: 'imn3', slot: 'intro_impl_none', text: '현재 확인된 것은 {topic}에 관한 발언과 지시이며, 실제 시행 여부를 보여주는 추적 자료는 확보되지 않았습니다.' },
  // ── 도입: 수치
  { id: 'in1', slot: 'intro_numeric', text: '{topic}와 관련된 공식 통계와 발언 속 수치를 나눠 정리했습니다.', when: (c) => c.hasStats },
  { id: 'in2', slot: 'intro_numeric', text: '공식 통계 기준으로 먼저 보고, 이어서 대통령 발언에 나온 수치를 보겠습니다.', when: (c) => c.hasStats },
  { id: 'in3', slot: 'intro_numeric', text: '{topic}와 관련해 발언에 등장하는 구체적인 수치는 다음과 같습니다.', when: (c) => !c.hasStats },
  { id: 'in4', slot: 'intro_numeric', text: '이 질문에 직접 연결되는 공식 통계는 확보돼 있지 않아, 발언에 나온 수치를 중심으로 말씀드리겠습니다.', when: (c) => !c.hasStats },
  // ── 도입: 특정 시점·회의
  { id: 'it1', slot: 'intro_time', text: '{time} {event}에서 확인되는 발언은 다음과 같습니다.' },
  { id: 'it2', slot: 'intro_time', text: '{time}의 {event} 기록을 기준으로 정리했습니다.' },
  { id: 'it3', slot: 'intro_time', text: '{event} 발언 중 질문과 관련된 내용은 {count}건입니다.', when: (c) => c.count >= 2 },
  { id: 'it4', slot: 'intro_time', text: '해당 시기({time}) 공개 발언을 살펴보겠습니다.' },
  // ── 도입: 종합
  { id: 'io1', slot: 'intro_overview', text: '취임 이후 공개 발언을 기준으로 {scope} 가운데 언급이 많은 주제를 정리했습니다.' },
  { id: 'io2', slot: 'intro_overview', text: '중복된 보도를 하나로 묶어 발언 단위로 세어 보면, {scope} 가운데 {first}의 언급이 가장 많습니다.' },
  { id: 'io3', slot: 'intro_overview', text: '{scope}과 관련된 공개 발언을 주제별로 나눠 보면 다음과 같습니다.' },
  // ── 도입: 비교
  { id: 'icm1', slot: 'intro_compare', text: '{topic} 관련 발언을 주제별로 나눠 비교해보겠습니다.' },
  { id: 'icm2', slot: 'intro_compare', text: '비교 기준을 주제로 두고 각각의 발언을 정리했습니다.' },
  // ── 도입: 지시
  { id: 'idr1', slot: 'intro_directive', text: '{topic}와 관련해 확인되는 지시 사항은 다음과 같습니다.' },
  { id: 'idr2', slot: 'intro_directive', text: '공개된 회의 발언과 브리핑에서 {topic} 관련 지시는 {count}건 확인됩니다.', when: (c) => c.count >= 2 },
  { id: 'idr3', slot: 'intro_directive', text: '{topic}에 대해서는 회의 석상에서 구체적인 주문이 나왔습니다.', when: (c) => c.hasDirect || c.count >= 1 },
  { id: 'idr4', slot: 'intro_directive', text: '대통령이 {topic}와 관련해 지시한 내용을 시간 역순으로 정리했습니다.', when: (c) => c.count >= 2 },
  { id: 'idr5', slot: 'intro_directive', text: '{org}{orgJosa} 관련된 지시는 다음과 같습니다.' },
  // ── 도입: 후속 질문 문맥
  { id: 'ix1', slot: 'intro_context', text: '앞서 질문하신 {topic}를 이어서 살펴보겠습니다.' },
  { id: 'ix2', slot: 'intro_context', text: '직전 질문의 주제인 {topic}를 기준으로 답변드리겠습니다.' },
  { id: 'ix3', slot: 'intro_context', text: '{topic}에 이어서 말씀드리면 다음과 같습니다.' },

  // ── 도입: 핵심 요약 (건수 + 가장 최근 시점)
  { id: 'su1', slot: 'intro_summary', text: '{topic}와 관련된 공개 발언은 {count}건 확인되며, 가장 최근 발언은 {date}에 나왔습니다.' },
  { id: 'su2', slot: 'intro_summary', text: '{topic}에 대해서는 {count}차례 언급한 기록이 있습니다. 가장 최근은 {date}입니다.' },
  { id: 'su3', slot: 'intro_summary', text: '{topic} 관련 발언은 {count}건이 확인됩니다. {date} 발언부터 최신순으로 정리했습니다.' },
  { id: 'sf1', slot: 'intro_summary_facets', text: '{topic}와 관련된 공개 발언은 {count}건 확인되며, 주로 {facets}에 관한 내용입니다. 가장 최근 발언은 {date}에 나왔습니다.' },
  { id: 'sf2', slot: 'intro_summary_facets', text: '{topic}에 대한 발언은 {facets}에 무게가 실려 있습니다. {date} 발언부터 최신순으로 정리했습니다.' },
  // ── 도입: 최신 발언 우선
  { id: 'il1', slot: 'intro_latest', text: '가장 최근인 {date} 발언부터 살펴보겠습니다.' },
  { id: 'il2', slot: 'intro_latest', text: '{topic}에 관한 가장 최근 발언은 {date}에 나왔습니다. 이 발언부터 보겠습니다.' },
  { id: 'il3', slot: 'intro_latest', text: '최신 발언({date})을 먼저 보고, 이전 발언과 함께 정리하겠습니다.' },
  { id: 'tb1', slot: 'trans_background', text: '이전 발언에서도 같은 방향이 확인됩니다.' },
  { id: 'tb2', slot: 'trans_background', text: '앞서 나온 발언을 함께 보면 정책의 흐름을 확인할 수 있습니다.' },
  { id: 'tb3', slot: 'trans_background', text: '그 이전에는 다음과 같은 발언이 있었습니다.' },
  // ── 근거 소개: 연설·회의 발언 원문
  { id: 'ls1', slot: 'lead_speech', text: '{date} {venue}에서는 다음과 같이 말했습니다.' },
  { id: 'ls2', slot: 'lead_speech', text: '{date} {venue}에서 이렇게 밝혔습니다.' },
  { id: 'ls3', slot: 'lead_speech', text: '{venue}({date})에서 한 발언입니다.' },
  { id: 'ls4', slot: 'lead_speech', text: '{date} {venue}의 해당 대목은 다음과 같습니다.' },
  { id: 'ls5', slot: 'lead_speech', text: '{date}에는 {venue}에서 같은 주제를 언급했습니다.' },
  { id: 'ls6', slot: 'lead_speech', text: '구체적인 발언을 보면, {date} {venue}에서 이렇게 말했습니다.' },
  // ── 근거 소개: 공식 SNS
  { id: 'ln1', slot: 'lead_sns', text: '{date} 공식 SNS에서 다음과 같이 밝혔습니다.' },
  { id: 'ln2', slot: 'lead_sns', text: '{date}에는 공식 SNS에 이렇게 썼습니다.' },
  { id: 'ln3', slot: 'lead_sns', text: '{date} 공식 SNS 게시물의 해당 부분입니다.' },
  { id: 'ln4', slot: 'lead_sns', text: '{date} 직접 작성한 SNS 글에서도 이 주제가 나옵니다.' },
  { id: 'ln5', slot: 'lead_sns', text: '{date} 공식 SNS에서는 다음과 같이 적었습니다.' },
  { id: 'ln6', slot: 'lead_sns', text: '같은 주제는 {date} 공식 SNS에서도 확인됩니다.' },
  // ── 근거 소개: 브리핑 직접 인용
  { id: 'lbq1', slot: 'lead_briefing_quote', text: '{date} {venue}에 따르면 이 대통령은 다음과 같이 말했습니다.' },
  { id: 'lbq2', slot: 'lead_briefing_quote', text: '{date} 대통령실 브리핑은 이 대통령의 발언을 이렇게 전했습니다.' },
  { id: 'lbq3', slot: 'lead_briefing_quote', text: '{venue}({date})에서 전해진 대통령의 발언입니다.' },
  { id: 'lbq4', slot: 'lead_briefing_quote', text: '{date} 대통령실 브리핑에 소개된 발언은 다음과 같습니다.' },
  // ── 근거 소개: 브리핑 간접 화법
  { id: 'lbi1', slot: 'lead_briefing_indirect', text: '{date} {venue}에서는 다음과 같은 내용이 전해졌습니다.' },
  { id: 'lbi2', slot: 'lead_briefing_indirect', text: '{date} 대통령실 브리핑은 이 대통령의 발언 요지를 이렇게 전했습니다.' },
  { id: 'lbi3', slot: 'lead_briefing_indirect', text: '{venue}({date})에 따르면 다음과 같습니다.' },
  { id: 'lbi4', slot: 'lead_briefing_indirect', text: '발언 원문은 공개되지 않았지만, {date} 대통령실 브리핑이 그 요지를 전했습니다.' },
  // ── 근거 소개: 언론 보도 직접 인용
  { id: 'lyq1', slot: 'lead_news_quote', text: '{date} 당시 연합뉴스 보도에 따르면 이재명 대통령은 다음과 같이 발언했습니다.' },
  { id: 'lyq2', slot: 'lead_news_quote', text: '{date} 연합뉴스 보도에 따르면 이 대통령은 이렇게 말했습니다.' },
  { id: 'lyq3', slot: 'lead_news_quote', text: '공식 원문은 확인되지 않지만, {date} 연합뉴스는 이 대통령의 발언을 다음과 같이 전했습니다.' },
  { id: 'lyq4', slot: 'lead_news_quote', text: '{date} 연합뉴스가 보도한 이 대통령의 발언입니다.' },
  // ── 근거 소개: 언론 보도 간접 화법
  { id: 'lyi1', slot: 'lead_news_indirect', text: '{date} 연합뉴스는 다음과 같이 보도했습니다.' },
  { id: 'lyi2', slot: 'lead_news_indirect', text: '공식 원문은 확인되지 않으며, {date} 연합뉴스 보도가 전한 내용은 다음과 같습니다.' },
  { id: 'lyi3', slot: 'lead_news_indirect', text: '{date} 연합뉴스 보도에 따르면 다음과 같습니다.' },
  // ── 같은 문서 이어서
  { id: 'ld1', slot: 'lead_same_doc', text: '같은 자리에서는 이런 언급도 있었습니다.' },
  { id: 'ld2', slot: 'lead_same_doc', text: '같은 게시물에서는 다음 내용도 이어집니다.' },
  { id: 'ld3', slot: 'lead_same_doc', text: '같은 날 발언에는 다음 대목도 있습니다.' },

  // ── 연결
  { id: 'tm1', slot: 'trans_more', text: '이와 관련해 또 하나 주목할 만한 발언이 있습니다.' },
  { id: 'tm2', slot: 'trans_more', text: '비슷한 맥락의 발언은 다른 자리에서도 확인됩니다.' },
  { id: 'tm3', slot: 'trans_more', text: '같은 주제를 다룬 발언이 하나 더 있습니다.' },
  { id: 'tm4', slot: 'trans_more', text: '함께 볼 만한 발언도 있습니다.' },
  { id: 'tl1', slot: 'trans_later', text: '이후에도 같은 주제가 언급됐습니다.' },
  { id: 'tl2', slot: 'trans_later', text: '시간이 지나 같은 주제를 다시 꺼냈습니다.' },
  { id: 'tl3', slot: 'trans_later', text: '이어서 더 최근의 발언을 보겠습니다.' },
  { id: 'tl4', slot: 'trans_later', text: '그 뒤에는 다음과 같은 발언이 나왔습니다.' },
  { id: 'te1', slot: 'trans_earlier', text: '그보다 앞선 발언도 있습니다.' },
  { id: 'te2', slot: 'trans_earlier', text: '처음 이 주제가 확인되는 시점은 그보다 이릅니다.' },
  { id: 'tc1', slot: 'trans_contrast', text: '앞선 발언과 비교하면 강조점에 차이가 있습니다.', when: (c) => c.intent === 'change' && c.count >= 2 },
  { id: 'tc2', slot: 'trans_contrast', text: '여기서 구분해야 할 점이 있습니다.' },
  { id: 'ti1', slot: 'trans_impl', text: '실제 정책 이행 상황도 함께 살펴보겠습니다.' },
  { id: 'ti2', slot: 'trans_impl', text: '이 발언 이후 확인된 정책 진행 단계는 다음과 같습니다.' },
  { id: 'ti3', slot: 'trans_impl', text: '발언이 실제 정책으로 이어졌는지는 이행 추적 자료로 확인할 수 있습니다.' },
  { id: 'ts1', slot: 'trans_stats', text: '관련 공식 통계에서는 다음과 같은 흐름이 확인됩니다.' },
  { id: 'ts2', slot: 'trans_stats', text: '공식 통계의 최근 수치는 다음과 같습니다.' },
  { id: 'ts3', slot: 'trans_stats', text: '같은 기간 공식 통계도 함께 보겠습니다.' },

  // ── 유의 사항
  { id: 'ne1', slot: 'notice_exact_missing', text: '다만 현재 확보된 공개 발언에서는 ‘{phrase}’라는 표현을 직접 확인하기 어렵습니다. 위 내용은 관련성이 높은 발언이며, {phrase}에 대한 직접적인 입장과는 구분할 필요가 있습니다.' },
  { id: 'ne2', slot: 'notice_exact_missing', text: '다만 ‘{phrase}’를 직접 언급한 발언은 현재 자료에서 확인되지 않습니다. 관련 정책 발언과 해당 표현에 대한 직접적인 입장은 구분해서 보셔야 합니다.' },
  { id: 'ne3', slot: 'notice_exact_missing', text: '현재 확보된 자료만으로는 ‘{phrase}’를 직접 다룬 발언을 찾기 어렵습니다. 이 자료만으로 그에 대한 구체적인 입장을 단정하기는 어렵습니다.' },
  { id: 'nr1', slot: 'notice_related_only', text: '질문과 정확히 일치하는 발언은 없지만, 관련성이 높은 정책 발언은 확인할 수 있습니다.' },
  { id: 'nr2', slot: 'notice_related_only', text: '직접적인 답이 되는 발언은 아니지만 가장 가까운 기록은 다음과 같습니다.' },
  { id: 'nrp1', slot: 'notice_reported', text: '위 내용은 대통령실 브리핑과 언론 보도가 전한 것으로, 발언 원문 전체가 공개된 자료는 아닙니다.', when: (c) => c.allReported },
  { id: 'nrp2', slot: 'notice_reported', text: '인용부호 없이 소개한 문장은 브리핑·보도가 요약해 전한 내용입니다.', when: (c) => !c.allReported },
  { id: 'nch1', slot: 'notice_change', text: '시기별 표현 차이는 확인되지만 정책 입장이 바뀌었다고 단정할 근거는 충분하지 않습니다.' },
  { id: 'nch2', slot: 'notice_change', text: '발언의 강조점은 시기마다 다르지만, 이것만으로 입장 변화라고 판단하기는 어렵습니다.' },
  { id: 'nch3', slot: 'notice_change', text: '같은 주제라도 발언한 자리와 맥락이 달라, 표현 차이를 입장 변화로 곧바로 해석하기는 어렵습니다.' },
  { id: 'nim1', slot: 'notice_impl', text: '현재 확인된 것은 정책 발표 단계이며, 실제 시행 여부는 추가 확인이 필요합니다.', when: (c) => !c.hasTracker },
  { id: 'nim2', slot: 'notice_impl', text: '이행 단계는 공식 발표와 부처 자료로 확인된 내용만 반영했습니다.', when: (c) => c.hasTracker },
  { id: 'nim3', slot: 'notice_impl', text: '발언과 실제 정책 이행 여부는 구분해서 보셔야 합니다.' },
  { id: 'nst1', slot: 'notice_stats', text: '통계는 발언과 별개의 공식 자료이며, 수치 변화가 특정 발언의 효과라는 뜻은 아닙니다.' },
  { id: 'nst2', slot: 'notice_stats', text: '통계와 발언 사이의 인과관계를 뜻하지는 않습니다.' },
  { id: 'nov1', slot: 'notice_overview', text: '같은 발언을 여러 매체가 전한 경우는 한 번으로 셌습니다.' },
  { id: 'nov2', slot: 'notice_overview', text: '건수는 중복 보도를 묶은 대통령 발언 문단 기준입니다.' },

  // ── 근거 없음
  { id: 'no1', slot: 'none', text: '현재 확보된 공개 발언에서는 {topic}와 직접 관련된 발언을 확인하기 어렵습니다.' },
  { id: 'no2', slot: 'none', text: '{topic}에 대해서는 취임 이후 공개 발언 자료에서 직접적인 근거를 찾지 못했습니다.' },
  { id: 'no3', slot: 'none', text: '질문하신 내용과 직접 연결되는 대통령 발언은 현재 자료에서 확인되지 않습니다.' },
  { id: 'no4', slot: 'none', text: '이 자료만으로 {topic}에 대한 대통령의 구체적인 입장을 단정하기는 어렵습니다.' },
  { id: 'nh1', slot: 'none_hint', text: '관련 표현을 바꾸거나 시기·회의를 함께 적어 다시 질문해 보세요.' },
  { id: 'nh2', slot: 'none_hint', text: '분야 전체의 흐름은 발언 타임라인에서 확인할 수 있습니다.' },
  { id: 'nh3', slot: 'none_hint', text: '발언 원문은 발언 아카이브에서 직접 찾아볼 수 있습니다.' },

  // ── 마무리
  { id: 'cs1', slot: 'close_summary', text: '정리하면, 공개 발언에서 확인되는 {topic}의 방향은 {facets}입니다.', when: (c) => c.facetCount >= 2 && !c.exactMissing },
  { id: 'cs2', slot: 'close_summary', text: '정리하면, {topic}와 관련한 발언은 {facets}에 집중돼 있습니다.', when: (c) => c.facetCount >= 2 },
  { id: 'cs3', slot: 'close_summary', text: '공개 발언에서 확인되는 핵심은 {facets}입니다.', when: (c) => c.facetCount >= 2 },
  { id: 'ct1', slot: 'close_topic', text: '관련 발언의 전체 맥락은 출처의 원문에서 확인할 수 있습니다.' },
  { id: 'ct2', slot: 'close_topic', text: '발언 원문과 날짜는 아래 출처에서 확인할 수 있습니다.' },
  { id: 'ct3', slot: 'close_topic', text: '각 발언의 앞뒤 문맥은 출처를 눌러 원문으로 확인할 수 있습니다.' },
  { id: 'ci1', slot: 'close_impl', text: '다만 발언과 실제 정책 이행 여부는 구분해야 합니다.' },
  { id: 'ci2', slot: 'close_impl', text: '세부 단계와 근거 문서는 정책 이행 추적에서 확인할 수 있습니다.', when: (c) => c.hasTracker },
  { id: 'cc1', slot: 'close_change', text: '시기별 전체 흐름은 발언 타임라인에서 이어서 볼 수 있습니다.' },
  { id: 'cc2', slot: 'close_change', text: '같은 주제의 다른 발언들은 발언 타임라인에 날짜순으로 정리돼 있습니다.' },
  { id: 'csr1', slot: 'close_sources', text: '관련 발언의 구체적인 내용은 아래 출처에서 확인할 수 있습니다.' },
  { id: 'csr2', slot: 'close_sources', text: '인용한 발언의 원문은 출처 목록에 정리했습니다.' },

  // ── 같은 발언의 다른 출처
  { id: 'ai1', slot: 'also_in', text: '같은 발언은 {n}건의 다른 자료에서도 확인됩니다.' },
];

/** 추가 문장 묶음: 질문 유형별 짧은 연결 표현 (조건 없이 쓰이되 반복은 금지) */
const EXTRA: Template[] = [
  { id: 'x1', slot: 'trans_more', text: '다른 자리에서도 비슷한 취지의 발언이 나왔습니다.' },
  { id: 'x2', slot: 'trans_more', text: '여기에 더해 다음 발언도 있습니다.' },
  { id: 'x3', slot: 'trans_later', text: '같은 주제는 이후 발언에서도 이어집니다.' },
  { id: 'x4', slot: 'trans_earlier', text: '시기를 거슬러 올라가면 다음 발언이 있습니다.' },
  { id: 'x5', slot: 'lead_speech', text: '{venue}({date}) 발언의 해당 부분을 옮기면 다음과 같습니다.' },
  { id: 'x6', slot: 'lead_sns', text: '{date}에 올린 공식 SNS 글에는 다음 내용이 있습니다.' },
  { id: 'x7', slot: 'lead_briefing_indirect', text: '{date} 브리핑에서 전해진 지시 내용은 다음과 같습니다.' },
  { id: 'x8', slot: 'lead_news_quote', text: '{date} 연합뉴스 보도에 실린 이 대통령의 발언은 다음과 같습니다.' },
  { id: 'x9', slot: 'close_topic', text: '출처를 누르면 원문과 날짜, 자료 유형을 확인할 수 있습니다.' },
  { id: 'x10', slot: 'intro_direct', text: '{topic}에 관해 확인되는 대통령 발언을 정리하면 다음과 같습니다.' },
  { id: 'x11', slot: 'intro_recent', text: '{topic}에 대한 최근 언급을 먼저 보겠습니다.' },
  { id: 'x12', slot: 'intro_change', text: '{topic} 관련 발언이 시기에 따라 어떻게 이어졌는지 보겠습니다.' },
  { id: 'x13', slot: 'intro_directive', text: '{topic}와 관련한 대통령의 주문을 정리했습니다.' },
  { id: 'x14', slot: 'intro_time', text: '{time} 기록 가운데 {event} 관련 발언을 정리했습니다.' },
  { id: 'x15', slot: 'notice_reported', text: '브리핑·보도가 전한 문장은 대통령 발언의 요지이며, 원문 그대로가 아닐 수 있습니다.' },
  { id: 'x16', slot: 'none', text: '현재 자료에서는 {topic}에 관한 대통령의 직접 발언이 확인되지 않습니다.' },
  { id: 'x17', slot: 'close_impl', text: '발표된 계획과 실제 시행은 별개의 단계로 확인해야 합니다.' },
  { id: 'x18', slot: 'intro_impl', text: '{policy} 과제의 진행 상황을 지시부터 시행까지 나눠 보겠습니다.' },
  { id: 'x19', slot: 'intro_stance', text: '{topic}에 대한 정책 방향은 다음 발언들에 담겨 있습니다.' },
  { id: 'x20', slot: 'intro_single', text: '{topic}를 직접 다룬 발언은 {date}의 기록 한 건입니다.' },
];

export const TEMPLATE_LIBRARY: Template[] = [...T, ...EXTRA];

export const TEMPLATE_COUNT = TEMPLATE_LIBRARY.length;

export class TemplatePicker {
  private used = new Set<string>();
  private usedText = new Set<string>();
  constructor(private seed: string, private ctx: TemplateCtx) {}

  /** 조건과 변수를 모두 만족하는 템플릿 하나를 골라 채운다. 없으면 null (문장을 만들지 않음) */
  pick(slot: Slot, vars: Record<string, string | number | undefined>): string | null {
    const cands = TEMPLATE_LIBRARY.filter(
      (t) => t.slot === slot && !this.used.has(t.id) && (!t.when || t.when(this.ctx)) && this.varsOk(t.text, vars)
    );
    if (cands.length === 0) return null;
    const idx = hashString(`${this.seed}|${slot}|${this.used.size}`) % cands.length;
    // 같은 문장 반복 방지
    for (let k = 0; k < cands.length; k++) {
      const t = cands[(idx + k) % cands.length];
      const filled = this.fill(t.text, vars);
      if (this.usedText.has(filled)) continue;
      this.used.add(t.id);
      this.usedText.add(filled);
      return filled;
    }
    return null;
  }

  private varsOk(text: string, vars: Record<string, string | number | undefined>): boolean {
    const keys = text.match(/\{(\w+)\}/g) || [];
    return keys.every((k) => {
      const v = vars[k.slice(1, -1)];
      return v !== undefined && v !== '' && v !== null;
    });
  }

  private fill(text: string, vars: Record<string, string | number | undefined>): string {
    // 치환 값 바로 뒤의 조사만 받침에 맞게 고친다
    return text.replace(/\{(\w+)\}(와|과|를|을|는|은|가|이(?!라는|에|번|후|어|며|자|미|나|든|라|고|룬|른)|로|으로)?/g, (_m, k: string, j?: string) => {
      const val = String(vars[k]);
      if (!j) return val;
      const pairs: Record<string, [string, string]> = {
        와: ['과', '와'], 과: ['과', '와'], 를: ['을', '를'], 을: ['을', '를'], 는: ['은', '는'], 은: ['은', '는'],
        가: ['이', '가'], 이: ['이', '가'], 로: ['으로', '로'], 으로: ['으로', '로'],
      };
      const [withB, without] = pairs[j];
      if (j === '로' || j === '으로') {
        const last = val.slice(-1);
        const code = last.charCodeAt(0);
        const jong = code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 : 0;
        return val + (jong !== 0 && jong !== 8 ? '으로' : '로');
      }
      return val + pickJosa(val, withB, without);
    });
  }
}

function pickJosa(word: string, withBatchim: string, without: string): string {
  const last = word.replace(/[)」’]+$/, '').slice(-1);
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0 ? withBatchim : without;
  if (/[0-9]/.test(last)) return /[013678]/.test(last) ? withBatchim : without;
  if (/[A-Za-z]/.test(last)) return /[lmnr]/i.test(last) ? withBatchim : without;
  return without;
}
