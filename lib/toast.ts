/**
 * 画面の右下（スマートフォンは下）に小さく出て消える知らせ（トースト）。どの画面からでも toast("保存しました") で出す。
 * kind：ok（緑・既定）／info（青）／error（赤。少し長く出す）
 */
export type ToastKind = "ok" | "info" | "error";
export type ToastMsg = { id: number; text: string; kind: ToastKind };
export const TOAST_EVENT = "app-toast";
let seq = 0;
export function toast(text: string, kind: ToastKind = "ok") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ToastMsg>(TOAST_EVENT, { detail: { id: ++seq, text, kind } }));
}
