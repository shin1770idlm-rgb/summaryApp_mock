import { applyExt } from "@/lib/company";
import { applyIngredients } from "@/lib/ingredients";
import { State, bizDateOf, dayStartOf, emptyMonth, ensureMonth, initialState } from "@/lib/logic";
import { prevMonth, storeKpi } from "@/lib/ops";
import { jstNow } from "@/lib/shift";
import { readExt } from "@/lib/server/company";
import { readIngredientRefs } from "@/lib/server/ingredients";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { canManage, storeRole } from "@/lib/server/session";
import { dataBase, getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };
const fin = (v: number) => (Number.isFinite(v) ? v : null); // NaN は JSON で null にする

/**
 * 店舗ページの「今月の目標の進み具合」（この店舗にログインしていれば、スタッフも）。
 * 月は今日の営業日（営業日の切り替え時刻より前は前の日）の月。計算は本部ダッシュボードと同じ（storeKpi。すべて税抜）。
 * スタッフには売上・来客・客単価だけを返し、原価率・人件費率・FL率は店長・本部だけに返す
 */
export async function GET(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  const role = await storeRole(req, id);
  if (!role) return json({ error: "unauthorized" }, 401);
  try {
    const st = await getStore(id);
    if (!st) return json({ error: "unauthorized" }, 401);
    const P = dataBase(id);
    const setRaw = (await redis(["GET", P + "d:settings"])) as string | null;
    const set = setRaw ? JSON.parse(setRaw) : null;
    const biz = bizDateOf(jstNow(), dayStartOf(set ?? {}));
    const month = `${biz.getFullYear()}-${String(biz.getMonth() + 1).padStart(2, "0")}`;
    const [y, mm] = month.split("-"), ly = `${+y - 1}-${mm}`, pm = prevMonth(month);
    const [res, ext, ings] = await Promise.all([pipeline([month, ly, pm].map((m) => ["GET", P + "d:month:" + m])), readExt(true, [month, ly, pm]), readIngredientRefs()]);
    const [cur, last, prev] = (res as (string | null)[]).map((r) => (r ? JSON.parse(r) : null));
    const S = { ...initialState(), ...(set ?? {}), month, data: {} } as State;
    if (cur) S.data[month] = cur;
    if (last) S.data[ly] = last;
    if (prev) S.data[pm] = prev;
    Object.keys(S.data).forEach((k) => ensureMonth(S, k));
    if (!S.data[month]) S.data[month] = emptyMonth();
    const k = storeKpi(applyIngredients(applyExt(S, ext), ings)); // 会社設定・社員給与ページの給与・食材管理の単価で計算（ダッシュボードと同じ）
    const base = {
      month, today: biz.getDate(), last: k.last, days: k.days,
      sales: k.sales, target: k.target, doneTarget: k.doneTarget, ly: k.ly,
      cust: k.cust, custT: k.custT, unit: fin(k.unit), unitT: k.unitT,
    };
    if (!canManage(role)) return json(base);
    return json({ ...base, foodRate: fin(k.foodRate), foodT: k.foodT, laborRate: fin(k.laborRate), laborT: k.laborT, flRate: fin(k.flRate), flT: k.foodT + k.laborT });
  } catch { return json({ error: "redis_error" }, 502); }
}
