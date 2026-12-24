/**
 * 年間一覧（本部）：全店舗の、月ごとの売上・来客・原価・人件費・利益。
 * 計算は日計表・ダッシュボードと同じ（売上は税抜、原価は現金＋掛け払いの仕入れ、利益＝売上−経費合計）
 */
import { type Calc, State, calc } from "./logic";

/**
 * 1店舗・1か月の集計。null：その月の日計表がない。
 * lySales・lyCust：昨年同月の、今年入力済みの日までの売上（税抜）・来客（日計表の「昨年同日」と同じ。月の途中でも同じ日数で比べる）。昨年のデータがなければ 0
 */
export type AnnualCell = { sales: number; inc: number; cust: number; food: number; shoku: number; drink: number; labor: number; cost: number; lySales: number; lyCust: number } | null;
/** cells：その年の12か月、prev：その1年前の12か月（昨年の線・昨年の月合計に使う） */
export type AnnualStore = { id: string; name: string; cells: AnnualCell[]; prev: AnnualCell[] };

/** 1店舗・1か月（S.month）の集計 */
export function annualCell(S: State): AnnualCell { return annualCellOf(calc(S)); }
/** 計算済みの結果から年間一覧のセルにする */
export function annualCellOf(c: Calc): AnnualCell {
  const t = c.t;
  // 税込売上：実績売上（税抜）を入力した日は 税抜＋消費税額、8%・10%（税込）を入力した日はその合計、ほかの日は 現計＋信計＋外売り（税抜の計算と同じ元の金額）
  const inc = c.rows.reduce((q, r) => q + (+r.inc || 0), 0); // 実績売上（税込）。税率別の入力がある日は 8%税込＋10%税込
  return { sales: t.as, inc, cust: t.ac, food: t.food, shoku: t.cf + t.rf, drink: t.cd + t.rd, labor: t.staff + t.ab, cost: t.cost, lySales: c.hasLy ? t.doneLy : 0, lyCust: c.hasLy ? t.doneLyc : 0 };
}

/** lySales・lyCust は昨年のデータがある月だけの合計。対比は、昨年のデータがある月の今年の数字（lyBaseSales・lyBaseCust）で割る */
export type AnnualSum = { sales: number; inc: number; cust: number; food: number; shoku: number; drink: number; labor: number; cost: number; lySales: number; lyCust: number; lyBaseSales: number; lyBaseCust: number; n: number };
/** セルを足し合わせる（日計表のない月は数えない） */
export function sumCells(cells: AnnualCell[]): AnnualSum {
  const s: AnnualSum = { sales: 0, inc: 0, cust: 0, food: 0, shoku: 0, drink: 0, labor: 0, cost: 0, lySales: 0, lyCust: 0, lyBaseSales: 0, lyBaseCust: 0, n: 0 };
  cells.forEach((c) => {
    if (!c) return;
    s.n++;
    (["sales", "inc", "cust", "food", "shoku", "drink", "labor", "cost", "lySales", "lyCust"] as const).forEach((k) => (s[k] += c[k] || 0));
    if (c.lySales) s.lyBaseSales += c.sales;
    if (c.lyCust) s.lyBaseCust += c.cust;
  });
  return s;
}

/** 昨年比（%）。昨年がなければ NaN */
export const yoy = (cur: number, ly: number) => (ly ? (cur / ly) * 100 : NaN);
/** 合計の昨年比：売上・来客・客単価（昨年のデータがある月どうしで比べる） */
export function yoySum(s: AnnualSum) {
  const unitCur = s.lyBaseCust ? s.lyBaseSales / s.lyBaseCust : NaN, unitLy = s.lyCust ? s.lySales / s.lyCust : NaN;
  return { sales: yoy(s.lyBaseSales, s.lySales), cust: yoy(s.lyBaseCust, s.lyCust), unit: Number.isFinite(unitCur) && Number.isFinite(unitLy) ? yoy(unitCur, unitLy) : NaN, unitLy };
}
