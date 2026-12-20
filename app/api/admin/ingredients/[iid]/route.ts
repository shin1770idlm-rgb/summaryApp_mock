import { Ingredient, calcUnitPrice, checkIngredient } from "@/lib/ingredients";
import { auditReq } from "@/lib/server/audit";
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

/**
 * 金額（納品価格）だけの入力（本部のみ）：{ price }。全体管理・食材管理の「未入力のある食材」から使う。
 * ほかの項目はそのままで、使用単位あたりの価格は計算し直す
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { iid } = await ctx.params;
  if (!ID.test(iid)) return json({ error: "not_found" }, 404);
  const b = await readJson(req);
  const raw = b?.price;
  const price = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw.normalize("NFKC").replace(/[,\s円¥]/g, "")) : NaN;
  if (!Number.isFinite(price) || price < 0 || price > 10_000_000) return json({ error: "invalid", errors: { price: "0〜10,000,000の数で入力してください。" } }, 400);
  try {
    const cur = (await redis(["HGET", ING, iid])) as string | null;
    if (!cur) return json({ error: "not_found" }, 404);
    const old = JSON.parse(cur) as Ingredient;
    const g: Ingredient = { ...old, price, unitPrice: calcUnitPrice({ ...old, price }) };
    await redis(["HSET", ING, iid, JSON.stringify(g)]);
    await auditReq(req, "食材の金額を入力", `${g.name}${g.vendor ? `（${g.vendor}）` : ""}：${price.toLocaleString("ja-JP")}円${g.orderUnit ? `／${g.orderUnit}` : ""}`);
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
