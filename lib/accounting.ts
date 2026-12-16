/**
 * 経理管理画面（本部）：
 * - 月次の経費（固定費・光熱費・広告費・店舗衛生管理費）の取引先と請求金額
 * - 掛け払いの取引先（食材・飲料・その他）の、日計表の月合計と請求書の金額の照合
 */
import { isExpr, sumExpr } from "./logic";
import { CATS, MonthData, MONTHLY_CATS, PAY, PM_CATS } from "./logic";

export const ACC_CATS = MONTHLY_CATS.map((k) => ({ key: k, name: CATS[k] }));
export const needsPm = (cat: string) => PM_CATS.includes(cat);
export { PAY };
export type AccRow = {
  store: string; storeName: string; cat: string; catName: string;
  vid: number; name: string; pm: string; amount: number | null;
  none: boolean; // 請求なし
};
export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
/** 金額の入力を整数（円）に直す。空は null、読めなければ NaN */
export function parseAmount(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const s = String(v).normalize("NFKC").replace(/[,\s円¥]/g, "");
  if (s === "") return null;
  const n = isExpr(s) ? sumExpr(s) ?? NaN : Number(s); // 「1200+850」のような足し算も受け付ける
  return Number.isInteger(n) && n >= 0 && n <= 100_000_000 ? n : NaN;
}

/** 掛け払いの分類（請求書と照合する） */
export const CREDIT_CATS = ["rf", "rd", "ro"].map((k) => ({ key: k, name: CATS[k] }));
/** 現金で払う経費の分類（日計表に日ごとに入力する） */
export const CASH_CATS = ["cf", "cd", "cs", "ch", "co"].map((k) => ({ key: k, name: CATS[k] }));
export type CreditRow = {
  store: string; storeName: string; cat: string; catName: string;
  vid: number; name: string; pm: string;
  daily: number;          // 日計表に入力された、その月の合計
  days: number;           // 金額が入っている日数
  invoice: number | null; // 経理が入力した請求書の金額
  none: boolean;          // 請求なし（請求書が来ない月）
};
/** 日計表に入力された、取引先のその月の合計と入力日数 */
export function vendorMonthTotal(m: MonthData | null | undefined, cat: string, vid: number) {
  const k = cat + "_" + vid;
  let sum = 0, days = 0;
  Object.values(m?.days ?? {}).forEach((a) => { const v = +(a[k] as number) || 0; if (v) { sum += v; days++; } });
  return { sum, days };
}
/** 差異（請求書 − 日計表）。請求なしは請求書0円として比べる。請求書が未入力なら null */
export const creditDiff = (r: Pick<CreditRow, "daily" | "invoice"> & { none?: boolean }) =>
  r.none ? -r.daily : r.invoice === null ? null : r.invoice - r.daily;
/** 掛け払いの状態 */
export function creditState(r: CreditRow): "未入力" | "一致" | "差異あり" | "請求なし" {
  if (r.none) return r.daily === 0 ? "請求なし" : "差異あり";
  const d = creditDiff(r);
  return d === null ? "未入力" : d === 0 ? "一致" : "差異あり";
}
/** 現金経費の取引先（日計表に日ごとに入力した支払いの月合計と、経理が算出した金額を照合する） */
export type CashRow = {
  store: string; storeName: string; cat: string; catName: string;
  vid: number; name: string;
  daily: number;          // 日計表に入力された、その月の合計
  days: number;           // 金額が入っている日数
  acc: number | null;     // 経理が算出した金額（領収書などから）
};
/** 差異（経理の金額 − 日計表）。経理の金額が未入力なら null */
export const cashDiff = (r: Pick<CashRow, "daily" | "acc">) => (r.acc === null ? null : r.acc - r.daily);
/** 現金経費の状態。日計表に支払いがなく、経理の金額も未入力なら「支払いなし」（照合の対象外） */
export function cashState(r: CashRow): "未入力" | "一致" | "差異あり" | "支払いなし" {
  const d = cashDiff(r);
  if (d === null) return r.daily === 0 ? "支払いなし" : "未入力";
  return d === 0 ? "一致" : "差異あり";
}
export const pendingCash = (r: CashRow) => r.acc === null && r.daily !== 0;
/** 経理部の入力が済んでいないもの（金額も「請求なし」も入っていない） */
export const pendingMonthly = (r: AccRow) => r.amount === null && !r.none;
export const pendingCredit = (r: CreditRow) => r.invoice === null && !r.none;

/* ---------- 入力確認（年間） ---------- */
/** 1か月分の入力（取引先がその月の日計表にないときは null）。daily は掛け払いの日計表の合計 */
/** cash（現金経費）は、amount が経理が算出した金額、daily が日計表に入力された月の合計（掛け払いと同じく照合する） */
export type YearCell = { amount: number | null; none: boolean; daily?: number } | null;
export type YearRow = { store: string; storeName: string; kind: "monthly" | "credit" | "cash"; cat: string; catName: string; vid: number; name: string; cells: YearCell[] };
/** 開始月から12か月の "YYYY-MM" */
export function yearMonths(start: string): string[] {
  const [y, m] = start.split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => { const d = new Date(y, m - 1 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
}
/** セルの状態：未入力・請求なし・入力済み（掛け払いは日計表との差異も見る） */
export function yearCellState(kind: YearRow["kind"], c: YearCell): "none" | "empty" | "nobill" | "ok" | "diff" {
  if (!c) return "none";
  if (kind === "cash" && c.amount === null && !(c.daily ?? 0)) return "none"; // 支払いのない月は照合の対象外
  if (c.amount === null && !c.none) return "empty";
  if (kind === "credit" || kind === "cash") { const d = c.none ? -(c.daily ?? 0) : (c.amount ?? 0) - (c.daily ?? 0); if (d !== 0) return "diff"; }
  return c.none ? "nobill" : "ok";
}

/* ---------- 取引先別推移 ---------- */
/** 取引先を名前でまとめるためのキー（全角・半角、空白、「株式会社」などの違いを同じとみなす） */
export const vendorKey = (name: string) =>
  name.normalize("NFKC").toLowerCase().replace(/株式会社|有限会社|合同会社|\(株\)|\(有\)|㈱|㈲/g, "").replace(/[\s・.,\-ー＿_()（）]/g, "");
/** from から to までの "YYYY-MM"（両端を含む） */
export function monthsBetween(from: string, to: string): string[] {
  const [fy, fm] = from.split("-").map(Number), [ty, tm] = to.split("-").map(Number);
  const n = (ty - fy) * 12 + (tm - fm) + 1;
  return Array.from({ length: Math.max(0, n) }, (_, i) => { const d = new Date(fy, fm - 1 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
}
/**
 * 1か月の支払い金額。src：amount＝経理が入力した請求金額（月次の経費）、invoice＝請求書の金額（掛け払い）、
 * daily＝請求書が未入力のため日計表の合計（掛け払い）、cash＝日計表に入力した現金の支払い、nobill＝請求なし（0円）、empty＝未入力（0円として数える）
 */
export type TrendCell = { pay: number; src: "amount" | "invoice" | "daily" | "cash" | "nobill" | "empty" } | null;
export type TrendRow = { store: string; storeName: string; kind: YearRow["kind"]; cat: string; catName: string; vid: number; name: string; key: string; cells: TrendCell[] };
/** 入力確認（年間）の1か月分から、支払い金額を決める */
export function trendCell(kind: YearRow["kind"], c: YearCell): TrendCell {
  if (!c) return null;
  if (kind === "cash") return { pay: c.amount ?? 0, src: "cash" };
  if (c.none) return { pay: 0, src: "nobill" };
  if (c.amount !== null) return { pay: c.amount, src: kind === "credit" ? "invoice" : "amount" };
  if (kind === "credit") return { pay: c.daily ?? 0, src: "daily" };
  return { pay: 0, src: "empty" };
}

/** 1店舗・1か月分の、経理管理の行（月次の経費・掛け払い・現金経費）。経理管理の一覧と本部の「要対応」で共通 */
export function accRowsOf(s: { id: string; name: string }, m: MonthData | null): { rows: AccRow[]; credit: CreditRow[]; cash: CashRow[] } {
  const rows: AccRow[] = [], credit: CreditRow[] = [], cash: CashRow[] = [];
  ACC_CATS.forEach(({ key, name }) => (m?.vends?.[key] ?? []).forEach((v) => {
    const a = m?.monthly?.[key + "_" + v.id];
    rows.push({ store: s.id, storeName: s.name, cat: key, catName: name, vid: v.id, name: v.n, pm: v.pm ?? "", amount: a === undefined || a === null ? null : +a, none: (a === undefined || a === null) && !!m?.noBill?.[key + "_" + v.id] }); // 日計表で金額が入れられたら、金額を優先
  }));
  CREDIT_CATS.forEach(({ key, name }) => (m?.vends?.[key] ?? []).forEach((v) => {
    const t = vendorMonthTotal(m, key, v.id), inv = m?.invoices?.[key + "_" + v.id];
    credit.push({ store: s.id, storeName: s.name, cat: key, catName: name, vid: v.id, name: v.n, pm: v.pm ?? "", daily: t.sum, days: t.days, invoice: inv === undefined || inv === null ? null : +inv, none: !!m?.noBill?.[key + "_" + v.id] });
  }));
  CASH_CATS.forEach(({ key, name }) => (m?.vends?.[key] ?? []).forEach((v) => {
    const t = vendorMonthTotal(m, key, v.id), acc = m?.cashAcc?.[key + "_" + v.id];
    cash.push({ store: s.id, storeName: s.name, cat: key, catName: name, vid: v.id, name: v.n, daily: t.sum, days: t.days, acc: acc === undefined || acc === null ? null : +acc });
  }));
  return { rows, credit, cash };
}
