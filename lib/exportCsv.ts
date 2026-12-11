/**
 * データ出力：日計表の実績を、分析しやすい「1行1件」の CSV にする。
 * Excel でそのまま開けるよう、UTF-8（BOM付き）・改行 CRLF。数値は桁区切りなしの数値で出す
 */
import { CATS, DOW, MONTHLY_CATS, State, Vendor, breakSplit, breakTotal, calc, monthlyTotal, parseBreaks, splitHours } from "./logic";
import { isHoliday } from "./shift";

export type ExportKind = "daily" | "monthly" | "expense" | "attendance";
export const EXPORT_KINDS: { key: ExportKind; label: string; desc: string }[] = [
  { key: "daily", label: "日別の実績", desc: "1日1行。来客・売上（税込・税抜）・目標・原価・人件費・勤務時間・天候など" },
  { key: "monthly", label: "月別の集計", desc: "1か月1行。売上・目標達成率・客単価・原価率・人件費率・FL率・月次経費・利益など" },
  { key: "expense", label: "取引先別の経費", desc: "1件1行。日付・分類・取引先・支払方法・金額（月額の経費は月単位で1行）" },
  { key: "attendance", label: "人別の勤怠", desc: "1人1日1行。開始・終了・勤務時間（前半・後半）・休憩・人件費" },
];

const r0 = (v: number) => (Number.isFinite(v) ? Math.round(v) : "");
const r1 = (v: number) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : "");
const r2 = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : "");
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : "");
const num = (v: unknown) => +(v as number) || 0;
const hhmm = (h: number) => { if (!h && h !== 0) return ""; const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };

type Cell = string | number | null | undefined;
const esc = (v: Cell) => { if (v === null || v === undefined) return ""; const s = String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** 表を CSV の文字列にする（先頭に BOM） */
export const toCsv = (head: string[], rows: Cell[][]) => "﻿" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";

type StoreMonth = { id: string; name: string; S: State; has: boolean }; // S.month が対象の月
const dateOf = (month: string, d: number) => `${month}-${String(d).padStart(2, "0")}`;

/* ---------- 日別の実績 ---------- */
export const DAILY_HEAD = ["店舗ID", "店舗名", "日付", "年", "月", "日", "曜日", "祝日", "店休日", "天候",
  "来客_前半", "来客_後半", "来客計", "目標来客",
  "現計_前半(税込)", "現計_後半(税込)", "信計_前半(税込)", "信計_後半(税込)", "外売り(税込)", "税込売上合計", "8%売上(税込)", "10%売上(税込)",
  "実績売上(税抜)", "目標売上(税抜)", "目標達成率(%)", "客単価(税抜)", "昨年同日売上(税抜)", "昨年比(%)",
  ...Object.entries(CATS).filter(([k]) => !MONTHLY_CATS.includes(k)).map(([, v]) => v),
  "現金経費計", "現金売上(税込)", "送金額", "食材飲料原価", "原価率(%)",
  "社員人件費", "アルバイト人件費", "人件費計", "人件費率(%)", "FL率(%)",
  "社員勤務時間", "アルバイト勤務時間", "社員休憩時間", "アルバイト休憩時間"];
export function dailyRows(list: StoreMonth[]): Cell[][] {
  const out: Cell[][] = [];
  list.forEach(({ id, name, S }) => {
    const c = calc(S), [y, m] = S.month.split("-").map(Number);
    c.rows.forEach((r) => {
      const dt = new Date(y, m - 1, r.d), a = r.a as Record<string, unknown>, labor = r.staff + r.ab;
      out.push([id, name, dateOf(S.month, r.d), y, m, r.d, DOW[r.w], isHoliday(dt) ? "祝" : "", r.cl ? "休" : "", (a.w as string) ?? "",
        num(a.c1), num(a.c2), r.ac, r0(r.tC),
        num(a.g1), num(a.g2), num(a.x1), num(a.x2), num(a.o), r.inc, r.hasT ? r.t8 : "", r.hasT ? r.t10 : "",
        r.as, r0(r.tS), pct(r.as, r.tS), r.ac ? r0(r.as / r.ac) : "", r.hasLy ? r0(r.ly) : "", r.hasLy ? pct(r.as, r.ly) : "",
        ...Object.keys(CATS).filter((k) => !MONTHLY_CATS.includes(k)).map((k) => r[k]),
        r.out, r.cash, r.remit, r.food, pct(r.food, r.as),
        r0(r.staff), r0(r.ab), r0(labor), pct(labor, r.as), pct(r.food + labor, r.as),
        r2(r.staffH), r2(r.partH), r2(r.staffR), r2(r.partR)]);
    });
  });
  return out;
}

/* ---------- 月別の集計 ---------- */
export const MONTHLY_HEAD = ["店舗ID", "店舗名", "年月", "年", "月", "暦日数", "営業日数", "入力済みの日数",
  "来客計", "目標来客", "税込売上合計", "実績売上(税抜)", "目標売上(税抜)", "目標達成率(%)", "客単価(税抜)", "目標客単価", "昨年同月売上(税抜)", "昨年比(%)",
  "食材飲料原価", "原価率(%)", "目標原価率(%)", "社員人件費", "アルバイト人件費", "人件費計", "人件費率(%)", "目標人件費率(%)", "FL率(%)",
  ...MONTHLY_CATS.map((k) => CATS[k] + "(月額)"), "経費合計", "利益", "利益率(%)", "社員勤務時間", "アルバイト勤務時間"];
export function monthlyRows(list: StoreMonth[]): Cell[][] {
  return list.map(({ id, name, S, has }) => {
    const c = calc(S), t = c.t, [y, m] = S.month.split("-").map(Number), D = S.data[S.month];
    const labor = t.staff + t.ab, mon = MONTHLY_CATS.map((k) => monthlyTotal(D, k)), cost = t.cost - MONTHLY_CATS.reduce((q, k) => q + t[k], 0) + mon.reduce((a, b) => a + b, 0);
    if (!has) return [id, name, S.month, y, m, c.n, c.N, 0, ...Array(MONTHLY_HEAD.length - 8).fill("")];
    return [id, name, S.month, y, m, c.n, c.N, c.last,
      t.ac, S.custT, t.inc, t.as, S.salesT, pct(t.as, S.salesT), t.ac ? r0(t.as / t.ac) : "", S.unitT, c.hasLy ? r0(t.ly) : "", c.hasLy ? pct(t.as, t.ly) : "",
      t.food, pct(t.food, t.as), S.foodT, r0(t.staff), r0(t.ab), r0(labor), pct(labor, t.as), S.laborT, pct(t.food + labor, t.as),
      ...mon, r0(cost), r0(t.as - cost), pct(t.as - cost, t.as), r2(t.staffH), r2(t.partH)];
  });
}

/* ---------- 取引先別の経費 ---------- */
export const EXPENSE_HEAD = ["店舗ID", "店舗名", "年月", "日付", "曜日", "分類コード", "分類", "区分", "取引先", "支払方法", "金額"];
export function expenseRows(list: StoreMonth[]): Cell[][] {
  const out: Cell[][] = [];
  list.forEach(({ id, name, S }) => {
    const D = S.data[S.month];
    if (!D) return;
    const [y, m] = S.month.split("-").map(Number), n = new Date(y, m, 0).getDate();
    Object.keys(CATS).forEach((cat) => {
      const vs = (D.vends?.[cat] ?? []) as Vendor[];
      const kind = MONTHLY_CATS.includes(cat) ? "月額" : cat.startsWith("c") ? "現金" : "掛け払い";
      if (MONTHLY_CATS.includes(cat)) {
        vs.forEach((v) => { const amt = D.monthly?.[cat + "_" + v.id]; if (amt !== undefined && amt !== null && num(amt) !== 0) out.push([id, name, S.month, "", "", cat, CATS[cat], kind, v.n, v.pm ?? "", num(amt)]); });
        return;
      }
      for (let d = 1; d <= n; d++) {
        const a = D.days[d] ?? {};
        vs.forEach((v) => { const amt = num(a[cat + "_" + v.id]); if (amt) out.push([id, name, S.month, dateOf(S.month, d), DOW[new Date(y, m - 1, d).getDay()], cat, CATS[cat], kind, v.n, v.pm ?? (kind === "現金" ? "現金" : ""), amt]); });
      }
    });
  });
  return out;
}

/* ---------- 人別の勤怠 ---------- */
export const ATTEND_HEAD = ["店舗ID", "店舗名", "日付", "曜日", "区分", "氏名", "開始", "終了", "勤務時間(休憩除く)", "前半(22時まで)", "後半(22時以降)", "休憩時間", "時給", "人件費"];
export function attendanceRows(list: StoreMonth[]): Cell[][] {
  const out: Cell[][] = [];
  list.forEach(({ id, name, S }) => {
    const D = S.data[S.month];
    if (!D) return;
    const c = calc(S), [y, m] = S.month.split("-").map(Number);
    c.rows.forEach((r) => {
      const a = r.a as Record<string, unknown>;
      const one = (pre: "s" | "p", p: { id: number; n: string; w?: number }, cost: number) => {
        const ws = num(a[pre + p.id + "st"]), we = num(a[pre + p.id + "en"]);
        if (!(we > ws) && !a[pre + p.id + "st"]) return;
        const sh = splitHours(ws, we), brs = parseBreaks(a[pre + p.id + "br"]), bs = breakSplit(brs, ws, we);
        const f = Math.max(0, sh.f - bs.f), b = Math.max(0, sh.b - bs.b);
        out.push([id, name, dateOf(S.month, r.d), DOW[r.w], pre === "s" ? "社員" : "アルバイト", p.n, hhmm(ws), hhmm(we), r2(f + b), r2(f), r2(b), r2(breakTotal(brs)), pre === "p" ? p.w ?? "" : "", r0(cost)]);
      };
      S.staffs.forEach((p) => one("s", p, r.sc[p.id] ?? 0));
      S.parts.forEach((p) => one("p", p, (r.pcs[p.id]?.f ?? 0) + (r.pcs[p.id]?.b ?? 0)));
    });
  });
  return out;
}

export function buildExport(kind: ExportKind, list: StoreMonth[]): string {
  if (kind === "daily") return toCsv(DAILY_HEAD, dailyRows(list));
  if (kind === "monthly") return toCsv(MONTHLY_HEAD, monthlyRows(list));
  if (kind === "expense") return toCsv(EXPENSE_HEAD, expenseRows(list));
  return toCsv(ATTEND_HEAD, attendanceRows(list));
}
/** from〜to の "YYYY-MM"（最大36か月） */
export function monthsBetween(from: string, to: string): string[] {
  const [fy, fm] = from.split("-").map(Number), [ty, tm] = to.split("-").map(Number);
  const out: string[] = [];
  for (let y = fy, m = fm; (y < ty || (y === ty && m <= tm)) && out.length < 36; m === 12 ? (y++, m = 1) : m++) out.push(`${y}-${String(m).padStart(2, "0")}`);
  return out;
}
