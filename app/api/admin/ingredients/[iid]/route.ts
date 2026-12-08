import { Ingredient, calcUnitPrice, checkIngredient } from "@/lib/ingredients";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { ING } from "@/lib/server/ingredients";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ iid: string }> };
const ID = /^[a-z][a-z0-9-]{0,20}$/;

/** 食材の変更（本部のみ）。すべての項目を送る。使用単位あたりの価格は計算し直す */
export async function PUT(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { iid } = await ctx.params;
  if (!ID.test(iid)) return json({ error: "not_found" }, 404);
  const r = checkIngredient(await readJson(req));
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    const cur = (await redis(["HGET", ING, iid])) as string | null;
    if (!cur) return json({ error: "not_found" }, 404);
    const old = JSON.parse(cur) as Ingredient;
    const g: Ingredient = { ...old, ...r.value, id: old.id, no: old.no, order: old.order, unitPrice: calcUnitPrice(r.value) };
    await redis(["HSET", ING, iid, JSON.stringify(g)]);
    return json({ ok: true, ingredient: g });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 食材の削除（本部のみ）。棚卸でつながっている品目は、最後の単価のまま残る */
export async function DELETE(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { iid } = await ctx.params;
  if (!ID.test(iid)) return json({ error: "not_found" }, 404);
  try {
    const n = (await redis(["HDEL", ING, iid])) as number;
    return n ? json({ ok: true }) : json({ error: "not_found" }, 404);
  } catch { return json({ error: "redis_error" }, 502); }
}
