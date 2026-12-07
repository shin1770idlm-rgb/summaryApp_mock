import { DEFAULT_ING_CATS, IngRef, Ingredient, calcUnitPrice } from "@/lib/ingredients";
import SEED from "./ingredientsSeed.json";
import { redis } from "./redis";
import { P } from "./stores";

/** 食材管理（会社共通）：食材ごとに1つのフィールド（ハッシュ）に保存する。本部だけが変更できる */
export const ING = P + "ingredients";

/**
 * 食材価格一覧表（最新版_食材価格一覧表.xlsx の「食材一覧表」シート、502品目）は、最初に使うときに1回だけ自動で入れる。
 * 入れたことは印のキーで覚えるので、そのあと食材を全部削除しても入れ直さない
 */
async function seedOnce() {
  if ((await redis(["SET", ING + ":seeded", "1", "NX"])) === null) return;
  const list = (SEED as Ingredient[]).map((g) => ({ ...g, unitPrice: g.unitPrice ?? calcUnitPrice(g) }));
  await redis(["HSET", ING, ...list.flatMap((g) => [g.id, JSON.stringify(g)])]);
}

export async function readIngredients(): Promise<Ingredient[]> {
  await seedOnce();
  const raw = await redis(["HGETALL", ING]);
  const vals: string[] = Array.isArray(raw) ? raw.filter((_, i) => i % 2 === 1).map(String) : Object.values((raw ?? {}) as Record<string, string>);
  return vals.map((v) => JSON.parse(v) as Ingredient).sort((a, b) => a.order - b.order);
}
/** 食材の分類の一覧（会社共通。並び順のまま保存する）。まだ保存していなければ初期値 */
export const ING_CATS = P + "ingcats";
export async function readIngCats(): Promise<string[]> {
  const raw = (await redis(["GET", ING_CATS])) as string | null;
  try { const v = raw ? JSON.parse(raw) : null; return Array.isArray(v) ? v : DEFAULT_ING_CATS; } catch { return DEFAULT_ING_CATS; }
}
/** 店舗の画面に渡す形（棚卸に必要な項目だけ） */
export const toRef = (g: Ingredient): IngRef => ({ id: g.id, active: g.active, vendor: g.vendor, name: g.name, detail: g.detail, orderUnit: g.orderUnit, useUnit: g.useUnit, price: g.price, unitPrice: g.unitPrice ?? calcUnitPrice(g), cat: g.cat ?? "", storage: g.storage ?? "" });
export async function readIngredientRefs(): Promise<IngRef[]> { return (await readIngredients()).map(toRef); }
