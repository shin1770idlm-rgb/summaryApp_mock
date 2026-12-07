import { IngRef, Ingredient, calcUnitPrice } from "@/lib/ingredients";
import { redis } from "./redis";
import { P } from "./stores";

/** 食材管理（会社共通）：食材ごとに1つのフィールド（ハッシュ）に保存する。本部だけが変更できる */
export const ING = P + "ingredients";

export async function readIngredients(): Promise<Ingredient[]> {
  const raw = await redis(["HGETALL", ING]);
  const vals: string[] = Array.isArray(raw) ? raw.filter((_, i) => i % 2 === 1).map(String) : Object.values((raw ?? {}) as Record<string, string>);
  return vals.map((v) => JSON.parse(v) as Ingredient).sort((a, b) => a.order - b.order);
}
/** 店舗の画面に渡す形（棚卸に必要な項目だけ） */
export const toRef = (g: Ingredient): IngRef => ({ id: g.id, active: g.active, vendor: g.vendor, name: g.name, detail: g.detail, orderUnit: g.orderUnit, useUnit: g.useUnit, price: g.price, unitPrice: g.unitPrice ?? calcUnitPrice(g) });
export async function readIngredientRefs(): Promise<IngRef[]> { return (await readIngredients()).map(toRef); }
