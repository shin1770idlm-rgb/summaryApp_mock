import { AnnualStore, annualCell } from "@/lib/annual";
import { yearMonths } from "@/lib/accounting";
import { applyExt } from "@/lib/company";
import { applyIngredients } from "@/lib/ingredients";
import { State, ensureMonth, initialState } from "@/lib/logic";
import { readExt } from "@/lib/server/company";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { readIngredientRefs } from "@/lib/server/ingredients";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * 年間一覧（本部のみ）：?start=YYYY-MM から12か月の、全店舗の月ごとの売上・来客・原価・人件費・経費。
 * 給与の明細は返さず、店舗・月ごとの合計だけを返す
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const start = new URL(req.url).searchParams.get("start") ?? "";
  if (!MONTH.test(start)) return json({ error: "bad_month" }, 400);
  const months = yearMonths(start);
  try {
    const stores = await listStores();
    if (!stores.length) return json({ start, months, stores: [] });
    const units = ["settings", ...months.map((m) => "month:" + m)];
    const [res, ext, ings] = await Promise.all([pipeline(stores.flatMap((s) => units.map((u) => ["GET", dataBase(s.id) + "d:" + u]))), readExt(true), readIngredientRefs()]);
    const out: AnnualStore[] = stores.map((s, i) => {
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
    });
    return json({ start, months, stores: out });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
