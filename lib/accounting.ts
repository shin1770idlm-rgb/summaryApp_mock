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
export type CreditRow = {
  store: string; storeName: string; cat: string; catName: string;
  vid: number; name: string; pm: string;
  daily: number;          // 日計表に入力された、その月の合計
  days: number;           // 金額が入っている日数
  invoice: number | null; // 経理が入力した請求書の金額
};
/** 日計表に入力された、取引先のその月の合計と入力日数 */
export function vendorMonthTotal(m: MonthData | null | undefined, cat: string, vid: number) {
  const k = cat + "_" + vid;
  let sum = 0, days = 0;
  Object.values(m?.days ?? {}).forEach((a) => { const v = +(a[k] as number) || 0; if (v) { sum += v; days++; } });
  return { sum, days };
}
/** 差異（請求書 − 日計表）。請求書が未入力なら null */
export const creditDiff = (r: Pick<CreditRow, "daily" | "invoice">) => (r.invoice === null ? null : r.invoice - r.daily);
