import { scopeLabel, type AnswerSnapshot } from '../../engine/shareAnswer';

interface Props {
  snapshot: AnswerSnapshot | 'loading' | 'invalid';
  onClose: () => void;
}

export function SharedAnswer({ snapshot, onClose }: Props) {
  return (
    <main className="flex-1 overflow-y-auto">
      <article className="mx-auto max-w-[760px] px-5 py-8 space-y-5 break-words">
        <button type="button" onClick={onClose} className="text-sm text-[#666] underline">새 질문으로 이동</button>
        {typeof snapshot === 'string' ? (
          <p role="status">{snapshot === 'loading' ? '공유 답변을 불러오는 중입니다.' : '공유 주소가 불완전하거나 지원하지 않는 형식입니다.'}</p>
        ) : (
          <>
            <h1 className="text-xl font-bold">{snapshot.question}</h1>
            <p className="text-sm text-[#666]">{scopeLabel(snapshot.topic, snapshot.scope)}</p>
            <p className="rounded-xl bg-[#F4F4F4] p-3 text-sm">
              공유자가 링크에 저장한 답변입니다. 링크 내용은 수정될 수 있으므로 인용 전 원문을 확인해 주세요.
            </p>
            <div className="whitespace-pre-wrap leading-7">{snapshot.body}</div>
            <h2 className="pt-4 font-semibold">공유 당시 근거 {snapshot.sources.length}건</h2>
            <ol className="space-y-4 text-sm">
              {snapshot.sources.map((s, i) => (
                <li key={i} className="space-y-1">
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">
                    [{s.n}] {s.date} · {s.label} ↗
                  </a>
                  <p className="text-[#666]">{s.excerpt}</p>
                </li>
              ))}
            </ol>
          </>
        )}
      </article>
    </main>
  );
}
