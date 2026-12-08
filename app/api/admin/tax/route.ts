import { MONTH_RE } from "@/lib/accounting";
import type { MonthData } from "@/lib/logic";
import { buildTaxSheet } from "@/lib/tax";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { readTaxVendors } from "@/lib/server/tax";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 税理士提出シート（本部のみ）：全店舗の、指定した月の現金売上と現金の経費 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!MONTH_RE.test(month)) return json({ error: "bad_month" }, 400);
  try {
    const [stores, settings] = await Promise.all([listStores(), readTaxVendors()]);
    const res = stores.length ? await pipeline(stores.map((s) => ["GET", dataBase(s.id) + "d:month:" + month])) : [];
    return json({
      month, settings,
      stores: stores.map((s, i) => ({ id: s.id, name: s.name, hasData: !!res[i], sheet: buildTaxSheet(month, res[i] ? (JSON.parse(res[i] as string) as MonthData) : null, settings) })),
    });
  } catch { return json({ error: "redis_error" }, 502); }
}
