/**
 * 目標設定（本部）：対象の月の目標を決めるための、店舗ごとの実績のまとめ。
 * 昨年同月（M−12）・前月（M−1）・昨年の前月（M−13）・一昨年同月（M−24）・一昨年の前月（M−25）の売上・来客・客単価と、前月の昨年比から出した目安
 */
export type TgCell = {
  sales: number; cust: number;   // 売上（税抜）・来客（入力済みの日まで）
  days: number; n: number;       // 入力済みの最後の日・その月の日数
  lySales: number; lyCust: number; // 昨年同月の、同じ日数までの売上・来客（なければ 0）
} | null;
export type TgStore = {
  id: string; name: string;
  ly: TgCell;    // 昨年同月
  pm: TgCell;    // 前月（lySales・lyCust は昨年の前月の同じ日数まで）
  lypm: TgCell;  // 昨年の前月
  ly2?: TgCell;  // 一昨年同月（2年前）
  ly2pm?: TgCell; // 一昨年の前月
  cur: { s: number; c: number; u: number; set: boolean }; // 今の目標（月ごとの目標がなければ店舗の目標）
};

/** 前月 "YYYY-MM" から n か月ずらす */
export function shiftMonth(m: string, n: number) {
  const [y, mo] = m.split("-").map(Number), d = new Date(y, mo - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export const unitOf = (c: TgCell | undefined) => (c && c.cust ? c.sales / c.cust : NaN);
/** 増減：差と率（%） */
export const diff = (a: number, b: number) => ({ d: a - b, r: b ? ((a - b) / b) * 100 : NaN });

/**
 * 目安：昨年同月 ×（前月の昨年比）。前月の昨年比は、前月の入力済みの日までを昨年の前月の同じ日数と比べる。
 * 昨年同月がなければ前月の実績（前月が途中なら月の日数に引き延ばす）。どちらもなければ NaN
 */
export function suggest(s: TgStore) {
  const ratio = (cur: number, ly: number) => (cur && ly ? cur / ly : NaN);
  const rs = s.pm ? ratio(s.pm.sales, s.pm.lySales) : NaN, rc = s.pm ? ratio(s.pm.cust, s.pm.lyCust) : NaN;
  const full = (c: TgCell, k: "sales" | "cust") => (c && c.days ? (c[k] * c.n) / c.days : NaN);
  let sales = NaN, cust = NaN, basis = "";
  if (s.ly && s.ly.sales) {
    sales = s.ly.sales * (Number.isFinite(rs) ? rs : 1); cust = s.ly.cust * (Number.isFinite(rc) ? rc : 1);
    basis = Number.isFinite(rs) ? "昨年同月 × 前月の昨年比" : "昨年同月（前月の昨年比がないため）";
  } else if (s.pm && s.pm.sales) {
    sales = full(s.pm, "sales"); cust = full(s.pm, "cust");
    basis = s.pm.days < s.pm.n ? "前月の実績（月末までに引き延ばし）" : "前月の実績";
  }
  const r100 = (v: number, u: number) => (Number.isFinite(v) ? Math.round(v / u) * u : NaN);
  const S = r100(sales, 10000), C = r100(cust, 1);
  return { sales: S, cust: C, unit: C ? Math.round(S / C) : NaN, basis, rs: Number.isFinite(rs) ? rs * 100 : NaN, rc: Number.isFinite(rc) ? rc * 100 : NaN };
}

/** サーバー側の検証：店舗ID → { s, c, u }（0 以上の整数・上限つき） */
export function checkTargets(v: unknown, ids: Set<string>): Record<string, { s: number; c: number; u: number }> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const ok = (x: unknown) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e11;
  const out: Record<string, { s: number; c: number; u: number }> = {};
  for (const [id, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!ids.has(id) || !raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (!ok(r.s) || !ok(r.c) || !ok(r.u)) return null;
    out[id] = { s: r.s as number, c: r.c as number, u: r.u as number };
  }
  return Object.keys(out).length ? out : null;
}
