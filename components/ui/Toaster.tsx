"use client";
import { useEffect, useState } from "react";
import { TOAST_EVENT, toast, type ToastMsg } from "@/lib/toast";

/**
 * トーストを出す場所（app/layout.tsx に1つだけ置く）。同時に3件まで、数秒で消える。
 * 各画面の「〜しました」の知らせ（.okmsg）も、出たとき・文が変わったときにトーストで知らせる（画面の中には出さない。globals.css）
 */
export default function Toaster() {
  const [list, setList] = useState<ToastMsg[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const m = (e as CustomEvent<ToastMsg>).detail;
      setList((l) => [...l.filter((x) => x.text !== m.text), m].slice(-3));
      setTimeout(() => setList((l) => l.filter((x) => x.id !== m.id)), m.kind === "error" ? 5000 : 2600);
    };
    window.addEventListener(TOAST_EVENT, on);
    const seen = new WeakMap<Element, string>();
    let raf = 0;
    const scan = () => {
      raf = 0;
      document.querySelectorAll(".okmsg").forEach((el) => {
        const t = (el.textContent ?? "").trim();
        if (t && seen.get(el) !== t) toast(t);
        seen.set(el, t);
      });
    };
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(scan); });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => { window.removeEventListener(TOAST_EVENT, on); mo.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return (
    <div className="toaster" role="status" aria-live="polite">
      {list.map((m) => (
        <div key={m.id} className={"toast-i " + m.kind} onClick={() => setList((l) => l.filter((x) => x.id !== m.id))}>
          <span className="toast-ic" aria-hidden="true">{m.kind === "error" ? "!" : m.kind === "info" ? "i" : "✓"}</span>{m.text}
        </div>
      ))}
    </div>
  );
}
