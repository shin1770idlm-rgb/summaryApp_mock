"use client";
import { useEffect } from "react";

/** ダイアログの背景（画面全体をおおう暗い部分）の目印 */
const OVERLAY = ".ov, .emp-back, .sx .back";

/**
 * ダイアログを開いている間は、後ろの画面がスクロールしないようにする（全画面共通）。Esc キーで手前のダイアログを閉じる。
 * ダイアログの中を下までスクロールしても後ろの画面は動かず、閉じると元の位置に戻る。
 * iPhone の Safari でも止まるよう、body を固定して今のスクロール位置を保つ
 */
export default function DialogScrollLock() {
  useEffect(() => {
    let locked = false, y = 0, raf = 0;
    const b = document.body, h = document.documentElement;
    const lock = () => {
      if (locked) return;
      locked = true; y = window.scrollY;
      const sw = window.innerWidth - h.clientWidth; // スクロールバーの幅（消えたぶん画面が横にずれないように）
      Object.assign(b.style, { position: "fixed", top: `-${y}px`, left: "0", right: "0", width: "100%", paddingRight: sw > 0 ? `${sw}px` : "" });
      h.style.overflow = "hidden";
    };
    const unlock = () => {
      if (!locked) return;
      locked = false;
      Object.assign(b.style, { position: "", top: "", left: "", right: "", width: "", paddingRight: "" });
      h.style.overflow = "";
      window.scrollTo(0, y);
    };
    const check = () => { raf = 0; if (document.querySelector(OVERLAY)) lock(); else unlock(); };
    // Esc で、いちばん手前のダイアログを閉じる（背景を押したのと同じ。各ダイアログの「閉じる前の確認」もそのまま効く）。
    // ダイアログ側で Esc を受けて閉じた場合は、少し待って残っているときだけ押す（二重に閉じない）
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      const all = document.querySelectorAll<HTMLElement>(OVERLAY);
      const top = all[all.length - 1];
      if (!top) return;
      setTimeout(() => { if (top.isConnected) top.dispatchEvent(new MouseEvent("click", { bubbles: true })); }, 0);
    };
    window.addEventListener("keydown", onKey);
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(check); });
    mo.observe(b, { childList: true, subtree: true });
    check();
    return () => { window.removeEventListener("keydown", onKey); mo.disconnect(); if (raf) cancelAnimationFrame(raf); unlock(); };
  }, []);
  return null;
}
