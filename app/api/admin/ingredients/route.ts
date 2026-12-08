import { Ingredient, calcUnitPrice, checkIngredient } from "@/lib/ingredients";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { ING, readIngCats, readIngredients } from "@/lib/server/ingredients";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 食材の一覧（本部のみ） */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try { const [ingredients, cats] = await Promise.all([readIngredients(), readIngCats()]); return json({ ingredients, cats }); } catch { return json({ error: "redis_error" }, 502); }
}

/** 食材の追加（本部のみ）。使用単位あたりの価格は自動で計算する */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const r = checkIngredient(await readJson(req));
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    const [n, list] = await Promise.all([redis(["INCR", ING + ":seq"]) as Promise<number>, readIngredients()]);
    const no = list.reduce((m, x) => Math.max(m, x.no ?? 0), 0) + 1; // No は自動で付ける（今ある一番大きい No の次）
    const g: Ingredient = { id: "n" + n, ...r.value, no, unitPrice: calcUnitPrice(r.value), order: 100000 + n };
    if (((await redis(["HLEN", ING])) as number) >= 3000) return json({ error: "invalid", errors: { name: "食材は3000品目まで登録できます。" } }, 400);
    await redis(["HSET", ING, g.id, JSON.stringify(g)]);
    return json({ ok: true, ingredient: g }, 201);
  } catch { return json({ error: "redis_error" }, 502); }
}
