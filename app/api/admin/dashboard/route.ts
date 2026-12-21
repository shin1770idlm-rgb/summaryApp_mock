import { applyExt } from "@/lib/company";
import { State, emptyMonth, ensureMonth, initialState } from "@/lib/logic";
import { readExt } from "@/lib/server/company";
import { applyIngredients } from "@/lib/ingredients";
import { readIngredientRefs } from "@/lib/server/ingredients";
import { prevMonth, storeKpi } from "@/lib/ops";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * 本部ダッシュボード（本部のみ）：全店舗の、指定した月の売上・原価率・人件費率などを返す。
 * 給与の明細は返さず、店舗ごとの合計だけを返す
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
  const [y, mm] = month.split("-");
  const ly = `${+y - 1}-${mm}`, pm = prevMonth(month);
  try {
    const stores = await listStores();
    if (!stores.length) return json({ month, stores: [] });
    // 店舗ごとに：設定・当月・昨年同月・前月（棚卸の月初在庫に使う）を1回の通信で読む
    const units = ["settings", "month:" + month, "month:" + ly, "month:" + pm];
    const [res, ext, ings] = await Promise.all([pipeline(stores.flatMap((s) => units.map((u) => ["GET", dataBase(s.id) + "d:" + u]))), readExt(true, [month, ly, pm]), readIngredientRefs()]);
    const out = stores.map((s, i) => {
      const [set, cur, last, prev] = units.map((_, j) => res[i * units.length + j] as string | null).map((r) => (r ? JSON.parse(r) : null));
      const S = { ...initialState(), ...(set ?? {}), month, data: {} } as State;
      if (cur) S.data[month] = cur;
      if (last) S.data[ly] = last;
      if (prev) S.data[pm] = prev;
      Object.keys(S.data).forEach((k) => ensureMonth(S, k));
      if (!S.data[month]) S.data[month] = emptyMonth();
      return { id: s.id, name: s.name, hasData: !!cur, ...storeKpi(applyIngredients(applyExt(S, ext), ings)) }; // 会社設定・社員給与ページの給与・食材管理の単価で計算
    });
    return json({ month, stores: out });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
