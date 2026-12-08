import { MONTH_RE } from "@/lib/accounting";
import type { MonthData } from "@/lib/logic";
import { buildTaxSheet, taxFileName, taxSheetToXlsx } from "@/lib/tax";
import { buildXlsx } from "@/lib/xlsx";
import { configError } from "@/lib/server/guard";
import { auditReq } from "@/lib/server/audit";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { readTaxVendors } from "@/lib/server/tax";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 税理士提出シートの Excel ファイル（本部のみ）。
 * ?month=YYYY-MM&store=<店舗ID> でその店舗のファイル、store=all で全店舗を店舗ごとのシートにした1つのファイル
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const q = new URL(req.url).searchParams, month = q.get("month") ?? "", store = q.get("store") ?? "";
  if (!MONTH_RE.test(month)) return json({ error: "bad_month" }, 400);
  try {
    const [all, settings] = await Promise.all([listStores(), readTaxVendors()]);
    const stores = store === "all" ? all : all.filter((s) => s.id === store);
    if (!stores.length) return json({ error: "not_found" }, 404);
    const res = await pipeline(stores.map((s) => ["GET", dataBase(s.id) + "d:month:" + month]));
    const sheets = stores.map((s, i) => taxSheetToXlsx(store === "all" ? s.name : "シート1", month, buildTaxSheet(month, res[i] ? (JSON.parse(res[i] as string) as MonthData) : null, settings)));
    const name = store === "all" ? `全店舗_${month.replace("-", "_")}税理士提出シート.xlsx` : taxFileName(stores[0].name, month);
    await auditReq(req, "税理士提出シートをダウンロード", `${month} ${store}`);
    return new Response(Buffer.from(buildXlsx(sheets)), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="tax_${month}.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch { return json({ error: "redis_error" }, 502); }
}
