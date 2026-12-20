import { Ingredient, calcUnitPrice, checkIngredient } from "@/lib/ingredients";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { ING, readIngCats, readIngredientRefs, readIngredients, toRef } from "@/lib/server/ingredients";
import { redis } from "@/lib/server/redis";
import { canManage, storeRole } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** 店舗の棚卸で使う食材の一覧（店長・本部）。単価を含むため、スタッフには返さない */
export async function GET(req: Request, { params }: Ctx) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  if (!canManage((await storeRole(req, id)))) return json({ error: "forbidden" }, 403);
  try { const [ingredients, cats] = await Promise.all([readIngredientRefs(), readIngCats()]); return json({ ingredients, cats }); } catch { return json({ error: "redis_error" }, 502); }
}

/**
 * 店舗の棚卸画面からの食材の登録（店長・本部）。会社共通の食材管理に追加する。
 * 必ず入れるのは商品名と棚卸単位（発注単位）。業者・分類・保存方法のほか、金額・使用単位なども、入力があればそのまま登録する。
 * 未入力の項目は、本部が全体管理・食材管理の「未入力のある食材」で確認して入力する。登録した店舗と日時を残す
 */
export async function POST(req: Request, { params }: Ctx) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  if (!canManage((await storeRole(req, id)))) return json({ error: "forbidden" }, 403);
  const b = await readJson(req);
  const r = checkIngredient(b ? { ...b, active: true, no: null } : null); // 使用フラグは使用中、No は自動
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  if (!r.value.orderUnit) return json({ error: "invalid", errors: { orderUnit: "棚卸単位（発注単位）を入力してください。" } }, 400); // 店舗からの登録は棚卸単位が必須
  try {
    const [st, cats] = await Promise.all([getStore(id), readIngCats()]);
    if (!st) return json({ error: "not_found" }, 404);
    if (r.value.cat && !cats.includes(r.value.cat)) return json({ error: "invalid", errors: { cat: "分類を選び直してください。" } }, 400);
    if (((await redis(["HLEN", ING])) as number) >= 3000) return json({ error: "invalid", errors: { name: "食材は3000品目まで登録できます。" } }, 400);
    const [n, list] = await Promise.all([redis(["INCR", ING + ":seq"]) as Promise<number>, readIngredients()]);
    const no = list.reduce((m, x) => Math.max(m, x.no ?? 0), 0) + 1;
    const g: Ingredient = { id: "n" + n, ...r.value, no, unitPrice: calcUnitPrice(r.value), order: 100000 + n, src: { store: id, storeName: st.name, at: new Date().toISOString() } };
    await redis(["HSET", ING, g.id, JSON.stringify(g)]);
    await auditReq(req, "食材を登録（棚卸）", `${g.name}${g.vendor ? `（${g.vendor}）` : ""}${g.price === null ? "・金額未入力" : ""}`, id);
    return json({ ok: true, ingredient: toRef(g) }, 201);
  } catch { return json({ error: "redis_error" }, 502); }
}
