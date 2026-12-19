"use client";
import { ReactNode, useEffect, useRef } from "react";

/**
 * 大きめのダイアログ（日計表の「円グラフ」「月次の経費」など）。
 * ✕・「閉じる」・Esc・外側のクリックで閉じる（この上に別のダイアログが開いているときは、Esc と外側のクリックではそちらを優先する）
 */
export default function PanelDialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const top = () => { const all = document.querySelectorAll(".ov"); return all[all.length - 1] === ref.current; };
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape" && top()) onClose(); };
    window.addEventListener("keydown", h);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // 後ろの画面がスクロールしないように
    return () => { window.removeEventListener("keydown", h); document.body.style.overflow = prev; };
  }, [onClose]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ov pd-ov" ref={ref} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget && top()) onClose(); }}>
      <div className={"pd" + (wide ? " wide" : "")}>
        <div className="pd-head">
          <b>{title}</b>
          <button type="button" className="pd-x" aria-label="閉じる" onClick={onClose}>✕</button>
        </div>
        <div className="pd-body">{children}</div>
        <div className="pd-foot"><button type="button" onClick={onClose}>閉じる</button></div>
      </div>
    </div>
  );
}
