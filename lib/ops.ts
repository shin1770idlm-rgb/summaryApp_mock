/**
 * 店舗運営の計算（シフト・勤怠、棚卸、本部ダッシュボード）。画面に依存しない。
 * 日計表の計算（logic.ts）と同じデータ（State）を使う。
 */
import { Calc, Item, MonthData, State, calc } from "./logic";

const num = (v: unknown) => +(v as number) || 0;
export const daysIn = (month: string) => { const [y, m] = month.split("-").map(Number); return new Date(y, m, 0).getDate(); };
export const prevMonth = (month: string) => { const [y, m] = month.split("-").map(Number); const d = new Date(y, m - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
export const ymd = (month: string, day: number) => `${month}-${String(day).padStart(2, "0")}`;

/* ================= シフト・勤怠 ================= */

/** 時刻を「15:30」の形で表示する（24時以降は 25:00 のまま） */
export function fmtH(h: number) {
  if (!Number.isFinite(h)) return "";
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}
export function parseShift(v: string | undefined): { st: number; en: number } | null {
  if (!v) return null;
  const [a, b] = v.split("-").map(Number);
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? { st: a, en: b } : null;
}
/**
 * シフト予定を、日計表の勤務時間（開始・終了）に写す。すでに実績が入っている人は上書きしない。
 * 書き換えた件数を返す
 */
export function applyShifts(m: MonthData, days: number[]): number {
  let k = 0;
  days.forEach((d) => {
    const row = m.shifts?.[d];
    if (!row) return;
    Object.entries(row).forEach(([key, v]) => {
      const sh = parseShift(v);
      if (!sh) return;
      const a = (m.days[d] ??= {});
      if (num(a[key + "st"]) || num(a[key + "en"])) return;
      a[key + "st"] = sh.st; a[key + "en"] = sh.en; k++;
    });
  });
  return k;
}

/**
 * 打刻：今の時刻を、勤務日（朝6時までは前の日の営業として扱う）と時刻（15分単位で丸め）にする
 */
export const DAY_CHANGE = 6;
export function punchNow(now = new Date()) {
  let h = now.getHours() + now.getMinutes() / 60;
  const d = new Date(now);
  if (h < DAY_CHANGE) { d.setDate(d.getDate() - 1); h += 24; }
  const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  return { month, day: d.getDate(), h: Math.round(h * 4) / 4 };
}

/* ================= 棚卸 ================= */

export const ITEM_CATS = ["食材", "飲料", "消耗品"];
/** 原価の計算に入れる品目（食材・飲料） */
export const isCostItem = (it: Item) => it.cat === "食材" || it.cat === "飲料";
const filled = (q: unknown) => q !== undefined && q !== null && q !== "";

type Pos = { date: string; qty: number };
/** すべての月から、品目の最後の棚卸（日付と数量）を探す。before（"2026-11-30" など）より前に限る */
export function lastCount(S: State, itemId: number, before?: string): Pos | null {
  let best: Pos | null = null;
  Object.entries(S.data).forEach(([mon, m]) => Object.entries(m.stock?.counts ?? {}).forEach(([d, row]) => {
    const q = row[itemId];
    if (!filled(q)) return;
    const date = ymd(mon, +d);
    if (before && date >= before) return;
    if (!best || date > best.date) best = { date, qty: num(q) };
  }));
  return best;
}
/** 月の棚卸金額（その月の中で、品目ごとに最後に数えた数量 × 単価）。棚卸がなければ NaN */
export function countValue(S: State, month: string, costOnly = true) {
  const m = S.data[month];
  const counts = m?.stock?.counts ?? {};
  const days = Object.keys(counts).map(Number).sort((a, b) => b - a);
  if (!days.length) return NaN;
  let v = 0, any = false;
  S.items.forEach((it) => {
    if (costOnly && !isCostItem(it)) return;
    const d = days.find((x) => filled(counts[x][it.id]));
    if (d === undefined) return;
    v += num(counts[d][it.id]) * (it.price || 0); any = true;
  });
  return any ? v : NaN;
}
/** その日の棚卸金額（数えた品目だけ）。分類ごとの小計つき */
export function dayValue(S: State, month: string, day: number) {
  const row = S.data[month]?.stock?.counts[day] ?? {};
  const byCat: Record<string, number> = {};
  let total = 0, n = 0;
  S.items.forEach((it) => {
    if (!filled(row[it.id])) return;
    const v = num(row[it.id]) * (it.price || 0);
    byCat[it.cat] = (byCat[it.cat] || 0) + v; total += v; n++;
  });
  return { total, byCat, n };
}
/**
 * 実際原価（棚卸を反映した原価）＝ 月初在庫（前月の棚卸金額）＋ 当月仕入（日計表の食材・飲料）− 月末在庫（当月の棚卸金額）
 */
export function actualCost(S: State, c: Calc) {
  const open = countValue(S, prevMonth(S.month)), close = countValue(S, S.month);
  const buy = c.t.food;
  const cost = (Number.isFinite(open) ? open : 0) + buy - (Number.isFinite(close) ? close : 0);
  return { open, close, buy, cost, rate: c.t.as ? cost / c.t.as : NaN, ok: Number.isFinite(open) && Number.isFinite(close) };
}

/* ================= 本部ダッシュボード ================= */

/** 1店舗・1か月の主な数値（すべて税抜） */
export function storeKpi(S: State) {
  const c = calc(S);
  const t = c.t;
  const labor = t.staff + t.ab;
  const r = (a: number) => (t.as ? a / t.as : NaN);
  const ac = actualCost(S, c);
  return {
    sales: t.as, target: S.salesT, doneTarget: t.doneS, cust: t.ac, custT: S.custT,
    unit: t.ac ? t.as / t.ac : NaN, unitT: S.unitT,
    food: t.food, foodRate: r(t.food), foodT: S.foodT,
    labor, laborRate: r(labor), laborT: S.laborT,
    flRate: r(t.food + labor), cost: t.cost, profit: t.as - t.cost, profitRate: r(t.as - t.cost),
    ly: t.doneLy, last: c.last, days: c.n,
    daily: c.rows.map((x) => Math.round(x.as)),
    stockValue: ac.close,                 // 当月の棚卸金額（食材・飲料）。未入力なら NaN
    actualRate: ac.ok ? ac.rate : NaN,    // 棚卸を反映した原価率（前月と当月の棚卸があるとき）
  };
}
export type StoreKpi = ReturnType<typeof storeKpi>;
