import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Square } from 'lucide-react';
import { RollingPlaceholder } from './RollingPlaceholder';

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (q: string) => void;
  onStop: () => void;
  busy: boolean;
  rolling: boolean;
  placeholder: string;
  autoFocus?: boolean;
}

export const PromptComposer: React.FC<Props> = ({ value, onChange, onSubmit, onStop, busy, rolling, placeholder, autoFocus }) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const [focused, setFocused] = useState(false);
  const [suggestion, setSuggestion] = useState('');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  const submit = () => {
    const q = value.trim() || (rolling && !focused ? suggestion : '');
    if (!q || busy) return;
    onSubmit(q);
  };

  const rollingActive = rolling && !focused && value.length === 0;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) onStop();
        else submit();
      }}
      className="w-full"
    >
      <div className="relative rounded-[28px] bg-[#FFFFFF] border border-[#E5E5E5] shadow-[0_2px_12px_rgba(0,0,0,0.05)] focus-within:border-[#C9C9C9] transition-colors pl-5 pr-14 py-3.5">
        <textarea
          ref={ref}
          rows={1}
          value={value}
          autoFocus={autoFocus}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={rolling ? '' : placeholder}
          aria-label="대통령의 공개 발언과 정책에 대해 질문하기"
          className="block w-full resize-none bg-transparent text-[16px] leading-[1.6] text-[#171717] placeholder:text-[#9A9A9A] focus:outline-none max-h-[200px] overflow-y-auto"
        />
        {rolling && value.length === 0 && (
          <RollingPlaceholder active={rollingActive} onCurrent={setSuggestion} staticText={placeholder} focused={focused} />
        )}
        <button
          type="submit"
          aria-label={busy ? '답변 출력 멈추기' : '질문 보내기'}
          disabled={!busy && !value.trim() && !(rolling && !focused)}
          className="absolute right-3 bottom-3 w-9 h-9 rounded-full bg-[#171717] text-white flex items-center justify-center hover:bg-[#333] disabled:bg-[#D4D4D4] transition-colors"
        >
          {busy ? <Square className="w-3.5 h-3.5 fill-current" /> : <ArrowUp className="w-[18px] h-[18px] stroke-[2.4]" />}
        </button>
      </div>
    </form>
  );
};
