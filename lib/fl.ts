/**
 * FL確認（店舗の管理ページ）：F（原価：食材・飲料）と L（人件費）の、売上（税抜）に対する比率。
 * - 日計表のコスト：日計表に入力された食材・飲料の仕入れ（現金・掛け払い）と、日計表の人件費
 * - 請求金額：掛け払いの食材・飲料は、経理管理で入力した請求書の金額（請求なしは0円）。
 *   現金の仕入れは請求書がないため日計表の金額、人件費も日計表の金額を使う
 */
import { vendorMonthTotal } from "./accounting";
import type { Calc, State } from "./logic";

export type FLLine = { key: string; label: string; daily: number; invoice: number; source: string; pending: number; vendors: number };
export type FL = { sales: number; F: number; L: number; FL: number; fRate: number; lRate: number; flRate: number; lines: FLLine[] };

const rate = (a: number, s: number) => (s > 0 ? a / s : NaN);
function make(sales: number, F: number, L: number, lines: FLLine[]): FL {
  return { sales, F, L, FL: F + L, fRate: rate(F, sales), lRate: rate(L, sales), flRate: rate(F + L, sales), lines };
}

/** 日計表のコストと、請求金額のそれぞれで FL を出す（同じ行の並びで、比べられるようにする） */
export function flCompare(S: State, c: Calc) {
  const t = c.t, m = S.data[S.month];
  const credit = (cat: string) => {
    let daily = 0, invoice = 0, pending = 0;
    const vv = m?.vends?.[cat] ?? [];
    vv.forEach((v) => {
      const k = cat + "_" + v.id, d = vendorMonthTotal(m, cat, v.id).sum, inv = m?.invoices?.[k];
      daily += d;
      if (m?.noBill?.[k]) return;                         // 請求なし：0円
      if (inv === undefined || inv === null) { invoice += d; if (d) pending++; return; } // 請求書が未入力：日計表の金額で仮に計算
      invoice += +inv;
    });
    return { daily, invoice, pending, vendors: vv.length };
  };
  const rf = credit("rf"), rd = credit("rd");
  const lines: FLLine[] = [
    { key: "rf", label: "食材（掛け払い）", daily: rf.daily, invoice: rf.invoice, source: "請求書", pending: rf.pending, vendors: rf.vendors },
    { key: "rd", label: "飲料（掛け払い）", daily: rd.daily, invoice: rd.invoice, source: "請求書", pending: rd.pending, vendors: rd.vendors },
    { key: "cf", label: "食材（現金）", daily: t.cf, invoice: t.cf, source: "日計表（現金は請求書なし）", pending: 0, vendors: 0 },
    { key: "cd", label: "飲料（現金）", daily: t.cd, invoice: t.cd, source: "日計表（現金は請求書なし）", pending: 0, vendors: 0 },
    { key: "staff", label: "社員人件費", daily: t.staff, invoice: t.staff, source: "日計表", pending: 0, vendors: 0 },
    { key: "ab", label: "アルバイト人件費", daily: t.ab, invoice: t.ab, source: "日計表", pending: 0, vendors: 0 },
  ];
  const sum = (keys: string[], f: "daily" | "invoice") => lines.filter((l) => keys.includes(l.key)).reduce((a, l) => a + l[f], 0);
  const FK = ["rf", "rd", "cf", "cd"], LK = ["staff", "ab"];
  const daily = make(t.as, sum(FK, "daily"), sum(LK, "daily"), lines);
  const invoice = make(t.as, sum(FK, "invoice"), sum(LK, "invoice"), lines);
  const pending = rf.pending + rd.pending;
  return { daily, invoice, pending, target: { f: S.foodT, l: S.laborT, fl: S.foodT + S.laborT } };
}
