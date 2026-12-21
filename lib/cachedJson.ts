/**
 * 画面を速く出すための控え：前回サーバーから受け取った内容を、タブを閉じると消える sessionStorage に置き、
 * 次に開いたときはまずそれを出してから、最新の内容に置きかえる（stale-while-revalidate）。
 * キーは「nikkei-hyo-next-v1:」で始め、本部のログアウト・店舗のログアウトで消える（共用の端末に残さない）
 */
const KEY = process.env.NEXT_PUBLIC_STORE_KEY || "nikkei-hyo-next-v1";
const MAX = 1_500_000; // 大きすぎる内容は置かない（sessionStorage の容量を使い切らないように）
const k = (name: string) => `${KEY}:${name}`;

export function readCache<T>(name: string): T | null {
  try { const v = sessionStorage.getItem(k(name)); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
}
export function writeCache(name: string, v: unknown) {
  try { const t = JSON.stringify(v); if (t.length <= MAX) sessionStorage.setItem(k(name), t); else sessionStorage.removeItem(k(name)); } catch { /* 置けなくても動く */ }
}
