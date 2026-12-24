import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { storeRole } from "@/lib/server/session";
import { readShiftWin } from "@/lib/server/shiftwin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** この店舗のシフト希望の提出期間の設定（本部が店舗ごとに決める。店舗にログインしていれば読める。提出画面・シフト表で使う） */
export async function GET(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  if (!(await storeRole(req, id))) return json({ error: "unauthorized" }, 401);
  return json({ win: await readShiftWin(id) });
}
