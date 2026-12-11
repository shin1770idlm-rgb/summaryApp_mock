/**
 * 年間一覧（本部）：全店舗の、月ごとの売上・来客・原価・人件費・利益。
 * 計算は日計表・ダッシュボードと同じ（売上は税抜、原価は現金＋掛け払いの仕入れ、利益＝売上−経費合計）
 */
import { State, calc } from "./logic";

export type AnnualCell = { sales: number; inc: number; cust: number; food: number; shoku: number; drink: number; labor: number; cost: number } | null; // null：その月の日計表がない
export type AnnualStore = { id: string; name: string; cells: AnnualCell[] };

/** 1店舗・1か月（S.month）の集計 */
export function annualCell(S: State): AnnualCell {
  const c = calc(S), t = c.t;
  // 税込売上：8%・10%（税込）を入力した日はその合計、ほかの日は 売上計＋外売り（税抜の計算と同じ元の金額）
  const inc = c.rows.reduce((q, r) => q + (r.hasT ? (+r.t8 || 0) + (+r.t10 || 0) : +r.inc || 0), 0);
  return { sales: t.as, inc, cust: t.ac, food: t.food, shoku: t.cf + t.rf, drink: t.cd + t.rd, labor: t.staff + t.ab, cost: t.cost };
}

export type AnnualSum = { sales: number; inc: number; cust: number; food: number; shoku: number; drink: number; labor: number; cost: number; n: number };
/** セルを足し合わせる（日計表のない月は数えない） */
export function sumCells(cells: AnnualCell[]): AnnualSum {
  const s: AnnualSum = { sales: 0, inc: 0, cust: 0, food: 0, shoku: 0, drink: 0, labor: 0, cost: 0, n: 0 };
  cells.forEach((c) => { if (!c) return; s.n++; (["sales", "inc", "cust", "food", "shoku", "drink", "labor", "cost"] as const).forEach((k) => (s[k] += c[k])); });
  return s;
}
