import { auditView } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { readAnnual } from "@/lib/server/annual";
import { isAdmin } from "@/lib/server/session";
import { listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 年間一覧（本部のみ）：?start=YYYY-MM から12か月の、全店舗の月ごとの売上・来客・原価・人件費・経費 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const start = new URL(req.url).searchParams.get("start") ?? "";
  if (!MONTH.test(start)) return json({ error: "bad_month" }, 400);
  try {
    const r = await readAnnual(await listStores(), start);
    await auditView(req, "年間一覧（全店舗）", start);
    return json({ start, ...r });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
