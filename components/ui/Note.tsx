"use client";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * 画面の下などに置く説明文。短いものはそのまま、長いもの（約90文字より多い）は1行だけ見せて「？ 説明を見る」で開く。
 * 開いた／閉じたはこの端末に覚えない（毎回たたんだ状態から）
 */
export default function Note({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { const t = ref.current?.textContent ?? ""; setLong(t.length > 90); }, [children]);
  return (
    <div className={"note ui-note" + (long ? " long" : "") + (long && !open ? " shut" : "") + (className ? " " + className : "")}>
      {long && <button type="button" className="ui-note-btn" aria-expanded={open} onClick={() => setOpen(!open)}><span aria-hidden="true">?</span>{open ? "説明を閉じる" : "説明を見る"}</button>}
      <div ref={ref} className="ui-note-body">{children}</div>
    </div>
  );
}
