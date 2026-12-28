"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export const ZOOM_MIN = 0.25, ZOOM_MAX = 2;
const clampZ = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));

/**
 * 表だけの拡大・縮小（ページ全体は拡大しない）。
 * - スマホ：表の上で2本指を広げる／つまむ（指の間の位置を中心に拡大・縮小）
 * - パソコン：表の上で Ctrl（Mac は ⌘ でも可）＋ホイール、トラックパッドのピンチ
 * - ボタン：zoomBy（＋／−）、fit（表の横幅を画面に合わせる）、set(1)（元の大きさ）
 * 大きさは CSS の zoom で変える（位置の固定・スクロールの長さもそのまま正しく動く）。端末ごとに覚える（key）
 */
export function useTableZoom(wrap: { current: HTMLElement | null }, table: { current: HTMLElement | null }, key: string) {
  const [z, setZ] = useState(1);
  const zr = useRef(1);
  useEffect(() => {
    try { const v = Number(localStorage.getItem(key)); if (v >= ZOOM_MIN && v <= ZOOM_MAX) { zr.current = v; setZ(v); } } catch { /* 覚えられない端末では毎回 100% */ }
  }, [key]);
  const save = useCallback((v: number) => { try { localStorage.setItem(key, String(v)); } catch { /* なし */ } }, [key]);

  /** 大きさを変える（cx・cy＝表の枠の中で、動かしたくない点。省略すると枠の真ん中） */
  const apply = useCallback((nz: number, cx?: number, cy?: number, commit = true) => {
    const w = wrap.current, t = table.current, v = clampZ(nz);
    if (w && t) {
      const ox = cx ?? w.clientWidth / 2, oy = cy ?? w.clientHeight / 2, k = v / zr.current;
      const sl = (w.scrollLeft + ox) * k - ox, st = (w.scrollTop + oy) * k - oy;
      t.style.zoom = String(v);
      w.scrollLeft = Math.max(0, sl); w.scrollTop = Math.max(0, st);
    }
    zr.current = v;
    if (commit) { setZ(v); save(v); }
  }, [wrap, table, save]);

  // 2本指のピンチ・Ctrl＋ホイール
  useEffect(() => {
    const w = wrap.current;
    if (!w) return;
    let start: { d: number; z: number } | null = null, raf = 0, pend: [number, number, number] | null = null;
    const dist = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const mid = (e: TouchEvent) => { const r = w.getBoundingClientRect(); return [(e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top]; };
    const flush = () => { raf = 0; if (pend) apply(pend[0], pend[1], pend[2], false); pend = null; };
    const onStart = (e: TouchEvent) => { if (e.touches.length === 2) { start = { d: dist(e) || 1, z: zr.current }; e.preventDefault(); } };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault(); // ページ全体の拡大をさせない
      const [cx, cy] = mid(e);
      pend = [start.z * (dist(e) / start.d), cx, cy];
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const onEnd = (e: TouchEvent) => {
      if (!start || e.touches.length >= 2) return;
      start = null;
      if (raf) { cancelAnimationFrame(raf); flush(); }
      setZ(zr.current); save(zr.current);
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = w.getBoundingClientRect();
      apply(zr.current * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
    };
    const noGesture = (e: Event) => e.preventDefault(); // iPhone の Safari：表の上でのページの拡大を止める
    w.addEventListener("touchstart", onStart, { passive: false });
    w.addEventListener("touchmove", onMove, { passive: false });
    w.addEventListener("touchend", onEnd);
    w.addEventListener("touchcancel", onEnd);
    w.addEventListener("wheel", onWheel, { passive: false });
    w.addEventListener("gesturestart", noGesture);
    w.addEventListener("gesturechange", noGesture);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      w.removeEventListener("touchstart", onStart); w.removeEventListener("touchmove", onMove);
      w.removeEventListener("touchend", onEnd); w.removeEventListener("touchcancel", onEnd);
      w.removeEventListener("wheel", onWheel); w.removeEventListener("gesturestart", noGesture); w.removeEventListener("gesturechange", noGesture);
    };
  }, [wrap, apply, save]);

  /** 表の横幅を、枠の横幅に合わせる（期間の全日を1画面に） */
  const fit = useCallback(() => {
    const w = wrap.current, t = table.current;
    if (!w || !t) return;
    const natural = t.getBoundingClientRect().width / zr.current;
    if (natural > 0) { apply(w.clientWidth / natural, 0, 0); w.scrollLeft = 0; }
  }, [wrap, table, apply]);

  return { z, set: (v: number) => apply(v), zoomBy: (k: number) => apply(zr.current * k), fit };
}
