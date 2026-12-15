import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Square, Mic } from 'lucide-react';

type VoiceRecognition = {lang:string;interimResults:boolean;continuous:boolean;processLocally?:boolean;start:()=>void;stop:()=>void;abort:()=>void;onresult:((e:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void)|null;onerror:((e:{error:string})=>void)|null;onend:(()=>void)|null};
type VoiceWindow = Window & {SpeechRecognition?:new()=>VoiceRecognition;webkitSpeechRecognition?:new()=>VoiceRecognition};

export const SearchScopeContext = React.createContext<{
  officialOnly: boolean;
  setOfficialOnly: (on: boolean) => void;
} | null>(null);

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (q: string) => void;
  onStop: () => void;
  busy: boolean;
  placeholder: string;
  autoFocus?: boolean;
  onFocusChange?: (focused: boolean) => void;
  searchMode?: 'basic' | 'ai';
  searchModeLoading?: boolean;
  onChangeSearchMode?: (mode: 'basic' | 'ai') => void;
}

export const PromptComposer: React.FC<Props> = ({
  value,
  onChange,
  onSubmit,
  onStop,
  busy,
  placeholder,
  autoFocus,
  onFocusChange,
  searchMode = 'basic',
  searchModeLoading = false,
  onChangeSearchMode,
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const scope = React.useContext(SearchScopeContext);
  const voiceRef = useRef<VoiceRecognition|null>(null);
  const [listening,setListening]=useState(false);
  const [voiceNote,setVoiceNote]=useState('');
  const voiceCtor = typeof window !== 'undefined' ? (window as VoiceWindow).SpeechRecognition || (window as VoiceWindow).webkitSpeechRecognition : undefined;
  useEffect(()=>()=>{voiceRef.current?.abort()},[]);
  const voice=()=>{
    if(listening){voiceRef.current?.stop();return;}
    if(!voiceCtor){setVoiceNote('이 브라우저는 음성 인식을 지원하지 않습니다. 휴대전화 키보드의 마이크를 이용해 주세요.');return;}
    if(!window.confirm('브라우저 음성 인식을 사용합니다. 브라우저에 따라 음성이 음성 인식 제공업체로 전송될 수 있습니다. 인식 결과는 검색 전 수정할 수 있습니다. 계속할까요?'))return;
    const r=new voiceCtor();voiceRef.current=r;r.lang='ko-KR';r.interimResults=false;r.continuous=false;
    r.onresult=e=>{const t=Array.from(e.results).map(x=>x[0]?.transcript||'').join(' ').trim();if(t)onChange([value.trim(),t].filter(Boolean).join(' '));};
    r.onerror=e=>{setVoiceNote('음성 입력을 사용할 수 없습니다 ('+e.error+'). 키보드로 질문할 수 있습니다.');setListening(false);};
    r.onend=()=>{setListening(false);voiceRef.current=null;};
    try{r.start();setListening(true);setVoiceNote('듣는 중입니다. 음성 인식 결과를 확인한 뒤 검색하세요.');}catch{setListening(false);setVoiceNote('음성 인식을 시작하지 못했습니다.');}
  };

  useEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      el.style.height = 'auto';
      // 빈 입력창은 한 줄 높이로 (긴 안내 문구가 좁은 화면에서 줄바꿈돼도 늘어나지 않게)
      if (!value) return;
      el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [value]);

  const submit = () => {
    const q = value.trim();
    if (!q || busy) return;
    onSubmit(q);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) onStop();
        else submit();
      }}
      className="w-full"
    >
      <div className="relative rounded-[28px] bg-[#FFFFFF] border border-[#E5E5E5] shadow-[0_2px_12px_rgba(0,0,0,0.05)] focus-within:border-[#C9C9C9] transition-colors pl-5 pr-24 py-3.5">
        <textarea
          ref={ref}
          rows={1}
          value={value}
          autoFocus={autoFocus}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder}
          aria-label="대통령의 공개 발언과 정책에 대해 질문하기"
          className="block w-full resize-none bg-transparent placeholder:truncate whitespace-pre-wrap text-[16px] leading-[1.6] text-[#171717] placeholder:text-[#9A9A9A] focus:outline-none max-h-[200px] overflow-y-auto"
        />
        <button type="button" onClick={voice} disabled={busy} title="브라우저 음성 입력" aria-label={listening?"음성 입력 종료":"음성으로 질문"} aria-pressed={listening} className={`absolute right-[54px] bottom-3 w-9 h-9 flex items-center justify-center rounded-full ${listening?"bg-[#171717] text-white":"text-[#737373] hover:bg-[#F4F4F4]"} disabled:opacity-40`}><Mic className="w-4 h-4" /></button>
        <button
          type="submit"
          aria-label={busy ? '답변 출력 멈추기' : '질문 보내기'}
          disabled={!busy && !value.trim()}
          className="absolute right-3 bottom-3 w-9 h-9 rounded-full bg-[#171717] text-white flex items-center justify-center hover:bg-[#333] disabled:bg-[#D4D4D4] transition-colors"
        >
          {busy ? <Square className="w-3.5 h-3.5 fill-current" /> : <ArrowUp className="w-[18px] h-[18px] stroke-[2.4]" />}
        </button>
      </div>
      {onChangeSearchMode && (
        <div className="mt-2 flex items-center justify-between px-2" role="group" aria-label="검색 방식 선택">
          <div className="inline-flex items-center rounded-full border border-[#E5E5E5] bg-[#FAFAFA] p-0.5 text-[12px]">
            <button
              type="button"
              data-search-mode="basic"
              disabled={searchModeLoading || busy}
              aria-pressed={searchMode === 'basic'}
              onClick={() => onChangeSearchMode('basic')}
              className={`px-2.5 py-1 rounded-full transition-colors disabled:opacity-50 ${
                searchMode === 'basic'
                  ? 'bg-[#171717] text-white font-medium'
                  : 'text-[#666666] hover:text-[#171717]'
              }`}
            >
              기본 검색
            </button>
            <button
              type="button"
              data-search-mode="ai"
              disabled={searchModeLoading || busy}
              aria-pressed={searchMode === 'ai'}
              onClick={() => onChangeSearchMode('ai')}
              className={`px-2.5 py-1 rounded-full transition-colors disabled:opacity-50 ${
                searchMode === 'ai'
                  ? 'bg-[#171717] text-white font-medium'
                  : 'text-[#666666] hover:text-[#171717]'
              }`}
            >
              {searchModeLoading ? '연결 확인 중…' : 'AI 심층 분석'}
            </button>
          </div>
        </div>
      )}
      {scope && (
        <div className="mt-2 px-2 text-xs text-[#666] flex flex-wrap items-start gap-x-4 gap-y-2">
          <label className="inline-flex gap-1.5 items-center cursor-pointer">
            <input type="checkbox" checked={scope.officialOnly} disabled={busy} className="accent-black"
              onChange={e => scope.setOfficialOnly(e.target.checked)} />
            질문 검색에 공식 자료만 사용
          </label>
          {onChangeSearchMode && (
            <details className="flex-1 min-w-[116px]">
              <summary className="cursor-pointer">검색 방식 안내</summary>
              <p className="mt-2 leading-relaxed">
                기본 검색은 브라우저에서 공개 자료를 찾습니다. AI 심층 분석을 켜면 질문과 이전 대화 일부, 검색 조건, 발췌문과 집계가
                분석 서버를 거쳐 OpenAI로 전송될 수 있습니다. 연결에 실패하면 기본 검색으로 돌아갑니다.
              </p>
            </details>
          )}
        </div>
      )}
      {voiceNote && <div role="status" className="mt-1 px-2 text-xs text-[#737373]">{voiceNote} <button type="button" onClick={()=>setVoiceNote('')} className="underline">닫기</button></div>}
    </form>
  );
};
