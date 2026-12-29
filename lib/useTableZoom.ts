"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 拡大・縮小の範囲（見やすさで決めた固定の値）。
 * 最小 45%＝全体を見渡す表示（半月分が1画面に入る。これより小さくしても文字は小さくならないので、ここで止める）。
 * 最大 150%＝文字が約15px、マスが指で押しやすい大きさ（200% ではスマホに2〜3日分しか入らない）
 */
export const ZOOM_MIN = 0.45, ZOOM_MAX = 1.5;
/** ＋／− のボタンで切り替える大きさ（全体 → コンパクト → ふだん → 拡大）。指の操作はこの間を自由に動かせる */
export const ZOOM_STEPS = [0.45, 0.65, 1, 1.25, 1.5] as const;
const clampZ = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));

/**
 * 表示の段階。縮小しても文字を小さくしすぎない代わりに、表に出す中身を減らす（文字が欄からはみ出して見切れないように）。
 * n＝ふだん（90%以上。文字は画面の上で9px以上）、c＝コンパクト（50〜90%）、o＝全体を見渡す（50%未満＝最小の45%）
 */
export type ZoomLevel = "n" | "c" | "o";
export const zoomLevel = (z: number): ZoomLevel => (z >= 0.9 ? "n" : z >= 0.5 ? "c" : "o");

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

/**
 * 表だけの拡大・縮小（ページ全体は拡大しない）。
 * - スマホ：表の上で2本指を広げる／つまむ（指の間の位置を中心に拡大・縮小）
 * - パソコン：表の上で Ctrl（Mac は ⌘ でも可）＋ホイール、トラックパッドのピンチ
 * - ボタン：step（＋／−。ZOOM_STEPS の段階を順に）、fit（表の横幅を画面に合わせる）、set(1)（元の大きさ）
 * 返す ref を表の枠（スクロールする要素）に付ける。表は枠の中の selector の要素。
 * 枠は読み込みの後に初めて表示されることがあるので、枠が表示された時点で指の操作をつなぐ（callback ref）。
 * 大きさは CSS の zoom で変え、枠には --zi（1÷倍率。文字の大きさの下限に使う）を付ける。端末ごとに覚える（key）
 */
export function useTableZoom(key: string, selector = "table") {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const ref = useCallback((n: HTMLElement | null) => setEl(n), []);
  const [z, setZ] = useState(1);
  const zr = useRef(1);
  useEffect(() => {
    // 以前の範囲で覚えた大きさは、いまの範囲に収める
    try { const v = Number(localStorage.getItem(key)); if (v > 0) { const c = clampZ(v); zr.current = c; setZ(c); } } catch { /* 覚えられない端末では毎回 100% */ }
  }, [key]);
  const save = useCallback((v: number) => { try { localStorage.setItem(key, String(v)); } catch { /* なし */ } }, [key]);

  /** 大きさを変える（cx・cy＝枠の中で、動かしたくない点。省略すると枠の真ん中）。commit＝false はピンチの途中（段階が変わるときだけ画面を作り直す） */
  const apply = useCallback((nz: number, cx?: number, cy?: number, commit = true) => {
    const v = clampZ(nz), t = el?.querySelector<HTMLElement>(selector);
    if (el && t) {
      const ox = cx ?? el.clientWidth / 2, oy = cy ?? el.clientHeight / 2, k = v / zr.current;
      const sl = (el.scrollLeft + ox) * k - ox, st = (el.scrollTop + oy) * k - oy;
      t.style.zoom = String(v);
      el.style.setProperty("--zi", String(1 / v));
      el.scrollLeft = Math.max(0, sl); el.scrollTop = Math.max(0, st);
    }
    const crossed = zoomLevel(v) !== zoomLevel(zr.current);
    zr.current = v;
    if (commit) { setZ(v); save(v); } else if (crossed) setZ(v);
  }, [el, selector, save]);

  // 2本指のピンチ・Ctrl＋ホイール（枠が表示されたらつなぐ）
  useEffect(() => {
    const w = el;
    if (!w) return;
    let start: { d: number; z: number } | null = null, raf = 0, pend: [number, number, number] | null = null;
    const dist = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const mid = (e: TouchEvent) => { const r = w.getBoundingClientRect(); return [(e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top]; };
    const flush = () => { raf = 0; if (pend) apply(pend[0], pend[1], pend[2], false); pend = null; };
    const onStart = (e: TouchEvent) => { if (e.touches.length === 2) { start = { d: dist(e) || 1, z: zr.current }; if (e.cancelable) e.preventDefault(); } };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      if (!start) start = { d: dist(e) || 1, z: zr.current }; // 1本目でスクロールを始めてから2本目を置いたとき
      if (e.cancelable) e.preventDefault(); // ページ全体の拡大・スクロールをさせない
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
    w.addEventListener("gesturestart", noGesture, { passive: false } as AddEventListenerOptions);
    w.addEventListener("gesturechange", noGesture, { passive: false } as AddEventListenerOptions);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      w.removeEventListener("touchstart", onStart); w.removeEventListener("touchmove", onMove);
      w.removeEventListener("touchend", onEnd); w.removeEventListener("touchcancel", onEnd);
      w.removeEventListener("wheel", onWheel); w.removeEventListener("gesturestart", noGesture); w.removeEventListener("gesturechange", noGesture);
    };
  }, [el, apply, save]);

  /** 表の横幅を、枠の横幅に合わせる（期間の全日を1画面に）。段階が変わると表の横幅も変わるので、合うまで数回やり直す */
  const fit = useCallback(async () => {
    for (let i = 0; i < 4; i++) {
      const t = el?.querySelector<HTMLElement>(selector);
      if (!el || !t) return;
      const natural = t.getBoundingClientRect().width / zr.current;
      if (!(natural > 0)) return;
      const v = clampZ(el.clientWidth / natural);
      if (Math.abs(v - zr.current) < 0.01) break;
      apply(v, 0, 0);
      el.scrollLeft = 0;
      await frame();
    }
  }, [el, selector, apply]);

  /** ＋（dir＝1）／−（dir＝−1）：いまの大きさの次の段階へ */
  const step = (dir: 1 | -1) => {
    const c = zr.current, next = dir > 0 ? ZOOM_STEPS.find((v) => v > c + 0.005) : [...ZOOM_STEPS].reverse().find((v) => v < c - 0.005);
    apply(next ?? (dir > 0 ? ZOOM_MAX : ZOOM_MIN));
  };
  return { ref, z, level: zoomLevel(z), set: (v: number) => apply(v), step, fit: () => void fit() };
}
