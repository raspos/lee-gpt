import React from 'react';
import { Activity, Archive, CheckCircle2, Clock, Database, ExternalLink, PanelLeftClose, SquarePen, Trash2, TextSearch } from 'lucide-react';
import type { ThreadRecord } from '../../hooks/useConversationHistory';

export type ViewId = 'ASK' | 'TOPIC' | 'SIGNAL' | 'TIMELINE' | 'TRACKER' | 'ARCHIVE' | 'DATA' | 'WORDS';

interface Props {
  open: boolean;
  activeView: ViewId;
  threads: ThreadRecord[];
  activeThreadId: string;
  onClose: () => void;
  onNew: () => void;
  onNavigate: (v: ViewId) => void;
  onOpenThread: (t: ThreadRecord) => void;
  onDeleteThread: (id: string) => void;
  onClearThreads: () => void;
}

const EXPLORE: { id: ViewId; label: string; icon: React.ReactNode }[] = [
  { id: 'SIGNAL', label: '정책 신호', icon: <Activity className="w-4 h-4" /> },
  { id: 'TIMELINE', label: '발언 타임라인', icon: <Clock className="w-4 h-4" /> },
  { id: 'WORDS', label: '단어 빈도와 맥락', icon: <TextSearch className="w-4 h-4" /> },
  { id: 'TRACKER', label: '정책 이행 추적', icon: <CheckCircle2 className="w-4 h-4" /> },
  { id: 'ARCHIVE', label: '발언 아카이브', icon: <Archive className="w-4 h-4" /> },
];

export const ChatSidebar: React.FC<Props> = ({
  open,
  activeView,
  threads,
  activeThreadId,
  onClose,
  onNew,
  onNavigate,
  onOpenThread,
  onDeleteThread,
  onClearThreads,
}) => {
  return (
    <>
      {open && <div className="fixed inset-0 z-40 bg-black/20 lg:hidden" onClick={onClose} aria-hidden="true" />}
      <aside
        aria-label="사이드바"
        aria-hidden={!open}
        {...(!open ? { inert: '' } : {})}
        className={`fixed lg:sticky top-0 left-0 z-50 h-[100dvh] w-[264px] shrink-0 bg-[#F9F9F9] flex flex-col transition-[transform,margin] duration-200 ease-out ${
          open ? 'translate-x-0 lg:ml-0' : '-translate-x-full lg:-ml-[264px]'
        }`}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="h-14 px-3 flex items-center justify-between">
          <button type="button" onClick={onClose} aria-label="사이드바 닫기" className="p-2 rounded-lg text-[#737373] hover:bg-[#ECECEC] hover:text-[#171717]">
            <PanelLeftClose className="w-5 h-5" />
          </button>
          <button type="button" onClick={onNew} aria-label="새 질문" className="p-2 rounded-lg text-[#737373] hover:bg-[#ECECEC] hover:text-[#171717]">
            <SquarePen className="w-5 h-5" />
          </button>
        </div>

        <div className="px-2">
          <button type="button" onClick={onNew} className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[14px] font-medium text-[#171717] hover:bg-[#ECECEC]">
            <SquarePen className="w-4 h-4" />
            새 주제 탐색
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pt-4 pb-2 space-y-6">
          <nav aria-label="탐색">
            <div className="px-3 pb-1 text-[12px] text-[#8A8A8A]">탐색</div>
            {EXPLORE.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onNavigate(m.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[14px] text-[#171717] ${activeView === m.id ? 'bg-[#E9E9E9] font-medium' : 'hover:bg-[#ECECEC]'}`}
              >
                <span className="text-[#737373]">{m.icon}</span>
                {m.label}
              </button>
            ))}
          </nav>

          <div>
            <div className="px-3 pb-1 flex items-center justify-between text-[12px] text-[#8A8A8A]">
              <span>최근 질문</span>
              {threads.length > 0 && (
                <button type="button" onClick={onClearThreads} className="hover:text-[#171717] underline underline-offset-2">
                  전체 삭제
                </button>
              )}
            </div>
            {threads.length === 0 ? (
              <p className="px-3 py-1 text-[12.5px] text-[#9A9A9A]">질문 기록은 이 기기에만 저장됩니다.</p>
            ) : (
              threads.map((t) => (
                <div
                  key={t.id}
                  className={`group flex items-center rounded-xl ${t.id === activeThreadId && activeView === 'ASK' ? 'bg-[#E9E9E9]' : 'hover:bg-[#ECECEC]'}`}
                >
                  <button type="button" onClick={() => onOpenThread(t)} className="flex-1 min-w-0 text-left px-3 py-2 text-[13.5px] text-[#171717] truncate" title={t.title}>
                    {t.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteThread(t.id)}
                    aria-label={`'${t.title}' 기록 삭제`}
                    className="p-2 mr-1 text-[#9A9A9A] hover:text-[#171717] opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="px-2 py-2 border-t border-[#ECECEC]" style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}>
          <button
            type="button"
            onClick={() => onNavigate('DATA')}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[14px] text-[#171717] ${activeView === 'DATA' ? 'bg-[#E9E9E9] font-medium' : 'hover:bg-[#ECECEC]'}`}
          >
            <Database className="w-4 h-4 text-[#737373]" />
            데이터 및 방법론
          </button>
          <a
            href="https://databrew.co.kr/"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[14px] text-[#737373] hover:bg-[#ECECEC] hover:text-[#171717]"
          >
            databrew
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </aside>
    </>
  );
};
