import { AnnualStore, annualCell } from "@/lib/annual";
import { yearMonths } from "@/lib/accounting";
import { applyExt } from "@/lib/company";
import { applyIngredients } from "@/lib/ingredients";
import { State, ensureMonth, initialState } from "@/lib/logic";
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
  const units = ["settings", ...months.map((m) => "month:" + m)];
  const [res, ext, ings] = await Promise.all([pipeline(stores.flatMap((s) => units.map((u) => ["GET", dataBase(s.id) + "d:" + u]))), readExt(true), readIngredientRefs()]);
  return {
    months,
    stores: stores.map((s, i) => {
      const get = (j: number) => { const r = res[i * units.length + j] as string | null; return r ? JSON.parse(r) : null; };
      const set = get(0);
      return {
        id: s.id, name: s.name,
        cells: months.map((mo, k) => {
          const cur = get(1 + k);
          if (!cur) return null;
          const S = { ...initialState(), ...(set ?? {}), month: mo, data: { [mo]: cur } } as State;
          ensureMonth(S, mo);
          return annualCell(applyIngredients(applyExt(S, ext), ings)); // 会社設定・社員給与ページの給与・食材管理の単価で計算
        }),
      };
    }),
  };
}
