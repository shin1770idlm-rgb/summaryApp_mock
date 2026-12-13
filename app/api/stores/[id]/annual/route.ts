import { auditView } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { readAnnual } from "@/lib/server/annual";
import { canManage, storeRole } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
type Ctx = { params: Promise<{ id: string }> };

/** 店舗の年間一覧（店長・本部のみ。人件費・利益を含むためスタッフは不可）：?start=YYYY-MM から12か月の、この店舗の月ごとの集計 */
export async function GET(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  const role = await storeRole(req, id);
  if (!role) return json({ error: "unauthorized" }, 401);
  if (!canManage(role)) return json({ error: "forbidden" }, 403);
  const start = new URL(req.url).searchParams.get("start") ?? "";
  if (!MONTH.test(start)) return json({ error: "bad_month" }, 400);
  try {
    const st = await getStore(id);
    if (!st) return json({ error: "unauthorized" }, 401);
    const r = await readAnnual([{ id: st.id, name: st.name }], start);
    await auditView(req, "年間一覧（店舗）", `${st.name} ${start}`, id);
    return json({ start, ...r });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
