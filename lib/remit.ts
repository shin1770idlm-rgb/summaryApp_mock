/**
 * 送金一覧の入金チェック（本部のみ）：店舗・日ごとに、実際の入金が送金金額と一致したかを記録する。
 * ok：一致を確認（r はそのときの送金金額。日計表が後で変わったら「要再確認」にする）、a：実際の入金金額（ずれがあったとき）
 */
export type Dep = { ok?: true; r?: number; a?: number };
export type DepState = "none" | "ok" | "stale" | "diff" | "match";

/** チェックの状態：未確認・一致（確認済み）・要再確認（確認後に送金金額が変わった）・差額あり・入金額＝送金額 */
export function depState(remit: number | null, d: Dep | undefined): DepState {
  if (!d || remit === null) return "none";
  if (d.a !== undefined) return d.a === remit ? "match" : "diff";
  if (d.ok) return d.r === undefined || d.r === remit ? "ok" : "stale";
  return "none";
}
/** 差額（実際の入金 − 送金金額）。入金額が入っていなければ 0 */
export const depDiff = (remit: number | null, d: Dep | undefined) => (d?.a !== undefined && remit !== null ? d.a - remit : 0);

/** サーバー側の検証：{ store, day, v: { ok: true, r } | { a } | null } の並び（最大 400 件） */
export function checkDepItems(v: unknown, ids: Set<string>, days: number): { store: string; day: number; v: Dep | null }[] | null {
  if (!Array.isArray(v) || !v.length || v.length > 400) return null;
  const int = (x: unknown) => typeof x === "number" && Number.isInteger(x) && Math.abs(x) < 1e10;
  const out: { store: string; day: number; v: Dep | null }[] = [];
  for (const it of v) {
    if (!it || typeof it !== "object") return null;
    const { store, day, v: dv } = it as { store?: unknown; day?: unknown; v?: unknown };
    if (typeof store !== "string" || !ids.has(store) || !Number.isInteger(day) || (day as number) < 1 || (day as number) > days) return null;
    if (dv === null) { out.push({ store, day: day as number, v: null }); continue; }
    if (!dv || typeof dv !== "object") return null;
    const d = dv as Record<string, unknown>;
    if (d.a !== undefined) { if (!int(d.a)) return null; out.push({ store, day: day as number, v: { a: d.a as number } }); continue; }
    if (d.ok === true && (d.r === undefined || int(d.r))) { out.push({ store, day: day as number, v: { ok: true, ...(d.r !== undefined ? { r: d.r as number } : {}) } }); continue; }
    return null;
  }
  return out;
}
