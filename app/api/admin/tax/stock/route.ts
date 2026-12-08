import { MONTH_RE } from "@/lib/accounting";
import { State, ensureMonth, initialState } from "@/lib/logic";
import { applyIngredients } from "@/lib/ingredients";
import { stockSheet } from "@/lib/ops";
import { readIngredientRefs } from "@/lib/server/ingredients";
import { configError } from "@/lib/server/guard";
import { auditReq } from "@/lib/server/audit";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 棚卸表（本部のみ。税理士提出用）：?month=YYYY-MM&store=<店舗ID>（store=all で全店舗）。
 * 品目ごとに、その月の最後の棚卸の数量と金額。単価は食材管理の単価（食材管理とつながった品目）を使う
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const q = new URL(req.url).searchParams, month = q.get("month") ?? "", store = q.get("store") ?? "";
  if (!MONTH_RE.test(month)) return json({ error: "bad_month" }, 400);
  try {
    const all = await listStores();
    const stores = store === "all" ? all : all.filter((s) => s.id === store);
    if (!stores.length) return json({ error: "not_found" }, 404);
    const [res, ings] = await Promise.all([
      pipeline(stores.flatMap((s) => [["GET", dataBase(s.id) + "d:settings"], ["GET", dataBase(s.id) + "d:month:" + month]])),
      readIngredientRefs(),
    ]);
    await auditReq(req, "棚卸表を出力", `${month} ${store}`);
    return json({
      month,
      stores: stores.map((s, i) => {
        const set = res[i * 2] as string | null, cur = res[i * 2 + 1] as string | null;
        const S = { ...initialState(), ...(set ? JSON.parse(set) : {}), month, data: {} } as State;
        if (cur) { S.data[month] = JSON.parse(cur); ensureMonth(S, month); }
        return { id: s.id, name: s.name, ...stockSheet(applyIngredients(S, ings), month) };
      }),
    });
  } catch { return json({ error: "redis_error" }, 502); }
}
