/**
 * 店舗運営の計算（シフト・勤怠、在庫・発注、本部ダッシュボード）。画面に依存しない。
 * 日計表の計算（logic.ts）と同じデータ（State）を使う。
 */
import { Calc, Item, MonthData, Order, State, calc, emptyMonth, splitHours, step05 } from "./logic";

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
/** "15", "15:30", "1530", "15.5" を時刻（時間の数）に直す。読めなければ NaN */
function parseTime(t: string): number {
  const s = t.trim();
  let m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m) return +m[1] + +m[2] / 60;
  m = /^(\d{1,2})(\d{2})$/.exec(s);
  if (m && s.length >= 3) return +m[1] + +m[2] / 60;
  return /^\d{1,2}(\.\d+)?$/.test(s) ? +s : NaN;
}
/**
 * シフトの入力（"15-24", "17:30-1:00", "1730〜2400" など）を、保存用の "17.5-25" に直す。
 * 空なら ""、読めなければ null。終了が開始より前なら、日付をまたいだとみなして +24 する
 */
export function parseShiftInput(raw: string): string | null {
  const s = raw.normalize("NFKC").replace(/\s/g, "").replace(/[〜~ー–—]/g, "-");
  if (!s) return "";
  const parts = s.split("-");
  if (parts.length !== 2) return null;
  const st = parseTime(parts[0]);
  let en = parseTime(parts[1]);
  if (!Number.isFinite(st) || !Number.isFinite(en) || st >= 24 || en > 30) return null;
  if (en <= st) en += 24;
  if (en - st > 16) return null;
  const r = (x: number) => Math.round(x * 4) / 4; // 15分刻み
  return `${r(st)}-${r(en)}`;
}
export function parseShift(v: string | undefined): { st: number; en: number } | null {
  if (!v) return null;
  const [a, b] = v.split("-").map(Number);
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? { st: a, en: b } : null;
}
export const showShift = (v: string | undefined) => { const p = parseShift(v); return p ? `${fmtH(p.st)}-${fmtH(p.en)}` : ""; };

export type Member = { key: string; kind: "st" | "pt"; id: number; n: string; w?: number };
/** シフト表に並べる人（社員 → アルバイトの順）。key は "s1" / "p2"（日計表の勤務時間の項目名と同じ接頭辞） */
export const members = (S: State): Member[] => [
  ...S.staffs.map((p) => ({ key: "s" + p.id, kind: "st" as const, id: p.id, n: p.n })),
  ...S.parts.map((p) => ({ key: "p" + p.id, kind: "pt" as const, id: p.id, n: p.n, w: p.w })),
];

/** アルバイトの予定給与（日計表と同じ計算：0.5時間刻み・22時以降は1.25倍。休憩は予定に含めない） */
export function partPay(w: number, st: number, en: number) {
  const { f, b } = splitHours(st, en);
  return step05(f) * w + step05(b) * w * 1.25;
}

/** その月のシフト予定と、実績（日計表の勤務時間）の集計 */
export function shiftPlan(S: State, c: Calc) {
  const m = S.data[S.month] ?? emptyMonth();
  const n = daysIn(S.month);
  const per: Record<string, { days: number; h: number; pay: number; actH: number; actDays: number }> = {};
  const byDay: { d: number; heads: number; h: number; pay: number; tS: number }[] = [];
  const M = members(S);
  M.forEach((p) => (per[p.key] = { days: 0, h: 0, pay: 0, actH: 0, actDays: 0 }));
  for (let d = 1; d <= n; d++) {
    const row = m.shifts?.[d] ?? {};
    let heads = 0, h = 0, pay = 0;
    M.forEach((p) => {
      const sh = parseShift(row[p.key]);
      if (!sh) return;
      const hh = sh.en - sh.st, pp = p.kind === "pt" ? partPay(p.w || 0, sh.st, sh.en) : 0;
      heads++; h += hh; pay += pp;
      const q = per[p.key]; q.days++; q.h += hh; q.pay += pp;
    });
    byDay.push({ d, heads, h, pay, tS: c.rows[d - 1]?.tS ?? 0 });
  }
  // 実績：日計表に入っている勤務時間（休憩を除く）
  Object.entries(c.st).forEach(([id, q]) => { const k = per["s" + id]; if (k) { k.actH = q.h; k.actDays = q.d; } });
  Object.entries(c.pt).forEach(([id, q]) => { const k = per["p" + id]; if (k) { k.actH = q.h; k.actDays = c.rows.filter((r) => (r.pcs as Record<string, unknown>)[id]).length; } });
  const partPlan = byDay.reduce((q, x) => q + x.pay, 0);
  const laborPlan = c.totSal + partPlan;            // 予定人件費 = 社員の月給合計 + アルバイトの予定給与
  return { per, byDay, partPlan, laborPlan, laborPlanRate: S.salesT ? laborPlan / (S.salesT) : NaN };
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

/* ================= 在庫・発注 ================= */

export const ITEM_CATS = ["食材", "飲料", "消耗品"];
/** 原価の計算に入れる品目（食材・飲料） */
export const isCostItem = (it: Item) => it.cat === "食材" || it.cat === "飲料";

type Pos = { date: string; qty: number };
/** すべての月から、品目の最後の棚卸（日付と数量）を探す。upTo（"2026-11-30" など）以前に限る */
export function lastCount(S: State, itemId: number, upTo?: string): Pos | null {
  let best: Pos | null = null;
  Object.entries(S.data).forEach(([mon, m]) => Object.entries(m.stock?.counts ?? {}).forEach(([d, row]) => {
    const q = row[itemId];
    if (q === undefined || q === null || (q as unknown) === "") return;
    const date = ymd(mon, +d);
    if (upTo && date > upTo) return;
    if (!best || date > best.date) best = { date, qty: num(q) };
  }));
  return best;
}
/** すべての発注を、日付つきで並べる */
export function allOrders(S: State) {
  const out: (Order & { month: string; date: string })[] = [];
  Object.entries(S.data).forEach(([mon, m]) => (m.stock?.orders ?? []).forEach((o) => out.push({ ...o, month: mon, date: ymd(mon, o.day) })));
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
}
/**
 * 品目ごとの在庫の状態：最後の棚卸の数量に、そのあとの入荷を足したものを「現在の在庫（見込み）」とする。
 * pending は、まだ入荷していない発注（依頼・発注済み）の数量
 */
export function stockStatus(S: State) {
  const orders = allOrders(S);
  return S.items.map((it) => {
    const lc = lastCount(S, it.id);
    let now = lc ? lc.qty : NaN;
    let pending = 0;
    orders.forEach((o) => {
      if (o.itemId !== it.id) return;
      if (o.st === "rcv") { const rd = ymd(o.month, o.rcvDay ?? o.day); if (lc && rd > lc.date) now += o.qty; }
      else pending += o.qty;
    });
    const low = Number.isFinite(now) && now <= it.min;
    const suggest = low ? Math.max(0, Math.ceil(it.par - now - pending)) : 0;
    return { it, last: lc, now, pending, low, suggest };
  });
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
    const d = days.find((x) => counts[x][it.id] !== undefined && (counts[x][it.id] as unknown) !== "");
    if (d === undefined) return;
    v += num(counts[d][it.id]) * (it.price || 0); any = true;
  });
  return any ? v : NaN;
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
/** 発注書の文面（取引先ごと）。LINE・メール・FAX に貼り付けて使う */
export function orderSheet(store: string, vendor: string, lines: { it: Item; qty: number }[], date: string) {
  const [y, m, d] = date.split("-");
  return [`【発注書】${store}`, `${y}年${+m}月${+d}日`, `${vendor || "取引先未設定"} 御中`, "", ...lines.map((l) => `・${l.it.n}　${l.qty}${l.it.unit}`), "", "よろしくお願いいたします。"].join("\n");
}

/* ================= 本部ダッシュボード ================= */

/** 1店舗・1か月の主な数値（すべて税抜） */
export function storeKpi(S: State) {
  const c = calc(S);
  const t = c.t;
  const labor = t.staff + t.ab;
  const r = (a: number) => (t.as ? a / t.as : NaN);
  const st = stockStatus(S);
  return {
    sales: t.as, target: S.salesT, doneTarget: t.doneS, cust: t.ac, custT: S.custT,
    unit: t.ac ? t.as / t.ac : NaN, unitT: S.unitT,
    food: t.food, foodRate: r(t.food), foodT: S.foodT,
    labor, laborRate: r(labor), laborT: S.laborT,
    flRate: r(t.food + labor), cost: t.cost, profit: t.as - t.cost, profitRate: r(t.as - t.cost),
    ly: t.doneLy, last: c.last, days: c.n,
    daily: c.rows.map((x) => Math.round(x.as)),
    lowStock: st.filter((x) => x.low).length,
    openOrders: allOrders(S).filter((o) => o.st !== "rcv").length,
  };
}
export type StoreKpi = ReturnType<typeof storeKpi>;
