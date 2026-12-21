"use client";
import { useEffect } from "react";

/** ダイアログの背景（画面全体をおおう暗い部分）の目印 */
const OVERLAY = ".ov, .emp-back, .sx .back";

/**
 * ダイアログを開いている間は、後ろの画面がスクロールしないようにする（全画面共通）。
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
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(check); });
    mo.observe(b, { childList: true, subtree: true });
    check();
    return () => { mo.disconnect(); if (raf) cancelAnimationFrame(raf); unlock(); };
  }, []);
  return null;
}
