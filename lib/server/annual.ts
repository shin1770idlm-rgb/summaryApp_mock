import { AnnualStore, annualCellOf } from "@/lib/annual";
import { yearMonths } from "@/lib/accounting";
import { applyExt } from "@/lib/company";
import { applyIngredients } from "@/lib/ingredients";
import { State, calc, ensureMonth, initialState } from "@/lib/logic";
import { readExt } from "./company";
import { readIngredientRefs } from "./ingredients";
import { pipeline } from "./redis";
import { dataBase } from "./stores";

/**
 * 年間一覧のデータ：start（YYYY-MM）から12か月の、店舗ごと・月ごとの売上・来客・原価・人件費・経費。
 * 給与の明細は返さず、店舗・月ごとの合計だけを返す（本部の年間一覧と、店舗の年間一覧で共通）
 */
export async function readAnnual(stores: { id: string; name: string }[], start: string): Promise<{ months: string[]; stores: AnnualStore[] }> {
  const months = yearMonths(start);
  if (!stores.length) return { months, stores: [] };
  const [sy, sm] = start.split("-");
  const pmonths = yearMonths(`${+sy - 1}-${sm}`); // 1年前の12か月（昨年同月）
  const units = ["settings", ...months.map((m) => "month:" + m), ...pmonths.map((m) => "month:" + m)];
  const [res, ext, ings] = await Promise.all([pipeline(stores.flatMap((s) => units.map((u) => ["GET", dataBase(s.id) + "d:" + u]))), readExt(true, [...months, ...pmonths]), readIngredientRefs()]);
  return {
    months,
    stores: stores.map((s, i) => {
      const get = (j: number) => { const r = res[i * units.length + j] as string | null; return r ? JSON.parse(r) : null; };
      const set = get(0);
      const cur = months.map((_, k) => get(1 + k)), prv = pmonths.map((_, k) => get(13 + k));
      // 会社設定・社員給与ページの給与・食材管理の単価で計算。昨年同月のデータも入れて、日計表と同じ「昨年同日」を出す
      const prep = (mo: string, d: unknown, ly: unknown, pk: string) => {
        const S = { ...initialState(), ...(set ?? {}), month: mo, data: { [mo]: d, ...(ly ? { [pk]: ly } : {}) } } as State;
        ensureMonth(S, mo);
        if (ly) ensureMonth(S, pk);
        S.month = mo;
        return applyIngredients(applyExt(S, ext), ings);
      };
      // 先に1年前の月を計算し、その日ごとの計算を今年の月の「昨年同日」に使う（同じ月を2回計算しない）
      const pc = pmonths.map((mo, k) => (prv[k] ? calc(prep(mo, prv[k], null, "")) : null));
      return {
        id: s.id, name: s.name,
        cells: months.map((mo, k) => (cur[k] ? annualCellOf(calc(prep(mo, cur[k], prv[k], pmonths[k]), pc[k]?.rows ?? null)) : null)),
        prev: pc.map((c) => (c ? annualCellOf(c) : null)),
      };
    }),
  };
}
