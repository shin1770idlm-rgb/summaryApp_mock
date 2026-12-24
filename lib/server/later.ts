import { after } from "next/server";

/**
 * 画面に返したあとで行う処理（閲覧の記録など）。返事を待たせない。
 * Next.js の after を使う（返したあとも、処理が終わるまでサーバーは止まらない）。使えないところでは、そのまま実行する
 */
export function later(fn: () => Promise<unknown>): void {
  try { after(async () => { await fn().catch(() => {}); }); }
  catch { void fn().catch(() => {}); }
}
