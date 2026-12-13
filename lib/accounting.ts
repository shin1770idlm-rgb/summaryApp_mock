/**
 * 経理管理画面（本部）：
 * - 月次の経費（固定費・光熱費・広告費・店舗衛生管理費）の取引先と請求金額
 * - 掛け払いの取引先（食材・飲料・その他）の、日計表の月合計と請求書の金額の照合
 */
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
  const n = Number(s);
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
/** 経理部の入力が済んでいないもの（金額も「請求なし」も入っていない） */
export const pendingMonthly = (r: AccRow) => r.amount === null && !r.none;
export const pendingCredit = (r: CreditRow) => r.invoice === null && !r.none;

/* ---------- 入力確認（年間） ---------- */
/** 1か月分の入力（取引先がその月の日計表にないときは null）。daily は掛け払いの日計表の合計 */
/** cash（現金経費）は、日計表に入力された、その月の取引先ごとの合計（amount）。入力する欄がないので「未入力」はない */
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
  if (kind === "cash") return "ok";
  if (c.amount === null && !c.none) return "empty";
  if (kind === "credit") { const d = c.none ? -(c.daily ?? 0) : (c.amount ?? 0) - (c.daily ?? 0); if (d !== 0) return "diff"; }
  return c.none ? "nobill" : "ok";
}
