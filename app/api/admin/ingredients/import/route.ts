import { Ingredient, calcUnitPrice } from "@/lib/ingredients";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { ING, readIngredients } from "@/lib/server/ingredients";
import SEED from "@/lib/server/ingredientsSeed.json";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 初期データ（最新版_食材価格一覧表.xlsx の「食材一覧表」シート、502品目）の取り込み（本部のみ）。
 * mode: "missing"（まだ無い食材だけ加える。既存の食材は変えない）／"replace"（一覧表の内容で上書きする。自分で追加した食材は残る）
 */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  if (!isAdmin(req)) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const mode = b?.mode === "replace" ? "replace" : "missing";
  try {
    const have = new Set((await readIngredients()).map((g) => g.id));
    const list = (SEED as Ingredient[]).filter((g) => mode === "replace" || !have.has(g.id))
      .map((g) => ({ ...g, unitPrice: g.unitPrice ?? calcUnitPrice(g) }));
    if (list.length) await redis(["HSET", ING, ...list.flatMap((g) => [g.id, JSON.stringify(g)])]);
    return json({ ok: true, added: list.filter((g) => !have.has(g.id)).length, updated: list.filter((g) => have.has(g.id)).length, total: (SEED as Ingredient[]).length });
  } catch { return json({ error: "redis_error" }, 502); }
}
