import React,{useState} from 'react';
import { SUGGESTED_QUESTIONS } from '../../engine/suggestedQuestions';

const topics=['부동산','금융권 이자','가계부채','생산적 금융','자본시장','경제성장','반도체','재생에너지','지역 균형발전','노동','한미 관계','골프'];
const modes=[
  ['최근 발언','최근 어떤 발언을 했나요?'],['과거 발언','과거 발언을 보여줘'],['변화 비교','발언을 취임 초기와 최근으로 비교해줘'],
  ['월별 추이','월별 발언 빈도는?'],['정책 이행','관련 정책은 실제로 시행됐나요?'],['세 줄 요약','발언 세 줄로 요약해줘'],['표로 보기','발언 표로 정리해줘'],['연관 정책','함께 언급된 정책은?']
];
const ready=[
  '최근 경제 정책 주간 브리핑','대통령이 가장 많이 언급한 경제 정책은?','미국과 중국 중 더 많이 언급한 나라는?',
  '부동산 월별 발언 빈도는?','반도체 발언이 가장 많았던 달은?','부동산과 함께 언급된 정책은?',
  '부동산 발언을 취임 초기와 최근으로 비교해줘','가계부채 관련 발언은? 그리고 실제로 시행됐나요?'
];
export function QuestionHelper({onPick,hasConversation=false,disabled=false}:{onPick:(q:string)=>void;hasConversation?:boolean;disabled?:boolean}){
  const [open,setOpen]=useState(false);
  const [topic,setTopic]=useState('부동산');
  const [custom,setCustom]=useState('');
  const [mode,setMode]=useState(0);
  const [category,setCategory]=useState('전체');
  const [period,setPeriod]=useState('전체');
  const generated=[period==='전체'?'':period,custom.trim()||topic,modes[mode][1]].filter(Boolean).join(' ');
  const choose=(q:string)=>{onPick(q);setOpen(false);};
  return <div className="relative text-sm">
    <div className="flex justify-center"><button type="button" disabled={disabled} onClick={()=>setOpen(!open)} aria-expanded={open} className="px-3 py-1.5 rounded-full border border-[#E5E5E5] text-xs text-[#525252] hover:bg-[#F5F5F5] disabled:opacity-40">{hasConversation ? '질문 도우미' : '주제 탐색 도우미'} {open?'−':'+'}</button></div>
    {open&&<div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/20 p-0 sm:p-5" onClick={()=>setOpen(false)}>
      <section role="dialog" aria-modal="true" aria-label="주제 탐색 도우미" onClick={e=>e.stopPropagation()} className="w-full max-w-xl max-h-[82dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-2xl p-5 space-y-5 shadow-xl">
        <header className="flex items-center justify-between"><h2 className="text-lg font-semibold">{hasConversation ? '어떤 질문을 이어가 볼까요?' : '주제·질문 탐색 도우미'}</h2><button type="button" onClick={()=>setOpen(false)} className="p-2 text-[#737373]" aria-label="닫기">닫기</button></header>
        {hasConversation&&<div className="space-y-2"><h3 className="text-xs font-medium text-[#737373]">직전 답변 활용</h3><div className="flex flex-wrap gap-2">{['세 줄로 요약해줘','표로 정리해줘','과거 발언 보여줘','직접 발언만 보여줘','연합뉴스는 제외해줘','숫자가 들어간 발언만 보여줘'].map(q=><button key={q} type="button" onClick={()=>choose(q)} className="rounded-full bg-[#F4F4F4] px-3 py-2 text-xs">{q}</button>)}</div></div>}
        <div className="space-y-2"><h3 className="text-xs font-medium text-[#737373]">주제</h3><div className="flex flex-wrap gap-1.5">{topics.map(t=><button key={t} type="button" onClick={()=>{setTopic(t);setCustom('')}} aria-pressed={!custom&&topic===t} className={'px-3 py-1.5 rounded-full text-xs '+(!custom&&topic===t?'bg-[#171717] text-white':'bg-[#F4F4F4]')}>{t}</button>)}</div><input value={custom} onChange={e=>setCustom(e.target.value)} placeholder="직접 주제 입력" className="w-full border rounded-xl px-3 py-2 text-sm"/></div>
        <div className="space-y-2"><h3 className="text-xs font-medium text-[#737373]">질문 유형</h3><div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{modes.map(([label],i)=><button key={label} type="button" onClick={()=>setMode(i)} aria-pressed={mode===i} className={'px-2 py-2 rounded-lg text-xs '+(mode===i?'bg-[#171717] text-white':'bg-[#F4F4F4]')}>{label}</button>)}</div></div>
        <div className="flex gap-2 items-center"><label className="text-xs text-[#737373]" htmlFor="help-period">기간</label><select id="help-period" value={period} onChange={e=>setPeriod(e.target.value)} className="rounded-lg border p-2 text-xs">{['전체','최근 30일','취임 초기','2025년','2026년'].map(t=><option key={t}>{t}</option>)}</select></div>
        <div className="flex gap-2 items-center bg-[#F8F8F8] rounded-xl p-3"><p className="flex-1">{generated}</p><button type="button" onClick={()=>choose(generated)} className="bg-[#171717] text-white rounded-lg px-3 py-2 shrink-0 text-xs">입력</button></div>
        <div className="space-y-2"><h3 className="text-xs font-medium text-[#737373]">분석 질문 예시</h3>{ready.map(q=><button key={q} type="button" onClick={()=>choose(q)} className="block text-left w-full px-2 py-2 hover:bg-[#F4F4F4] rounded-lg">{q} <span className="text-[#999]">↗</span></button>)}</div>
        <div className="space-y-2"><div className="flex justify-between items-center"><h3 className="text-xs text-[#737373]">분야별 질문</h3><select value={category} onChange={e=>setCategory(e.target.value)} className="border rounded-lg p-1.5 text-xs">{['전체',...new Set(SUGGESTED_QUESTIONS.map(s=>s.category))].map(t=><option key={t}>{t}</option>)}</select></div>{SUGGESTED_QUESTIONS.filter(s=>category==='전체'||s.category===category).slice(0,category==='전체'?8:30).map(s=><button key={s.q} type="button" onClick={()=>choose(s.q)} className="block w-full text-left p-2 rounded-lg hover:bg-[#F4F4F4]">{s.q}</button>)}</div>
      </section>
    </div>}
  </div>;
}
