import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { readIngCats, readIngredientRefs } from "@/lib/server/ingredients";
import { canManage, storeRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 店舗の棚卸で使う食材の一覧（店長・本部）。単価を含むため、スタッフには返さない */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  if (!canManage((await storeRole(req, id)))) return json({ error: "forbidden" }, 403);
  try { const [ingredients, cats] = await Promise.all([readIngredientRefs(), readIngCats()]); return json({ ingredients, cats }); } catch { return json({ error: "redis_error" }, 502); }
}
