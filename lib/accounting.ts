/** 経理管理画面（本部）：月次の経費（固定費・光熱費・広告費・店舗衛生管理費）の取引先と請求金額 */
import { CATS, MONTHLY_CATS, PAY, PM_CATS } from "./logic";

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
