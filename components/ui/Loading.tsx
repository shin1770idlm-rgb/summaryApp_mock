/** 読み込み中の表示：表やカードの形をした薄いグレーが光る（スケルトン）。読み上げには label を伝える */
export default function Loading({ label = "読み込み中…", rows = 4, kind = "table" }: { label?: string; rows?: number; kind?: "table" | "cards" }) {
  return (
    <div className={"skel " + kind} role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {kind === "cards"
        ? <div className="skel-cards">{Array.from({ length: rows }, (_, i) => <div key={i} className="skel-card"><i /><i /><i /></div>)}</div>
        : <>
            <i className="skel-h" />
            {Array.from({ length: rows }, (_, i) => <i key={i} className="skel-r" style={{ width: `${92 - (i % 3) * 9}%` }} />)}
          </>}
      <small className="skel-l" aria-hidden="true">{label}</small>
    </div>
  );
}
