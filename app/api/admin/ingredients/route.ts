import { Ingredient, STORAGES, calcUnitPrice, checkIngredient } from "@/lib/ingredients";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { ING, readIngCats, readIngredients } from "@/lib/server/ingredients";
import { pipeline, redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 分類・保存方法の一括変更（本部のみ）：{ ids: [食材ID…], cat?: 分類 | "", storage?: 保存方法 | "" }
 * cat・storage は送ったものだけ変える（"" で未分類・未設定にする）。分類は食材管理の分類の一覧にあるものだけ
 */
export async function PATCH(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const ids = Array.isArray(b?.ids) ? [...new Set((b!.ids as unknown[]).filter((x): x is string => typeof x === "string" && /^[a-z][a-z0-9-]{0,20}$/.test(x)))] : [];
  const hasCat = typeof b?.cat === "string", hasSt = typeof b?.storage === "string";
  if (!ids.length || ids.length > 3000 || (!hasCat && !hasSt)) return json({ error: "bad_request" }, 400);
  try {
    const cats = await readIngCats();
    const cat = hasCat ? String(b!.cat) : "", st = hasSt ? String(b!.storage) : "";
    if (hasCat && cat && !cats.includes(cat)) return json({ error: "bad_cat" }, 400);
    if (hasSt && st && !STORAGES.includes(st)) return json({ error: "bad_storage" }, 400);
    const raw = (await redis(["HMGET", ING, ...ids])) as (string | null)[];
    const cmds: string[][] = [];
    raw.forEach((v, i) => {
      if (!v) return;
      const g = JSON.parse(v) as Ingredient;
      if (hasCat) g.cat = cat;
      if (hasSt) g.storage = st;
      cmds.push(["HSET", ING, ids[i], JSON.stringify(g)]);
    });
    if (cmds.length) await pipeline(cmds);
    await auditReq(req, "食材の一括変更", `${cmds.length}品目：${hasCat ? `分類→${cat || "未分類"}` : ""}${hasCat && hasSt ? "・" : ""}${hasSt ? `保存方法→${st || "未設定"}` : ""}`);
    return json({ ok: true, n: cmds.length });
  } catch { return json({ error: "redis_error" }, 502); }
}

/**
 * 食材の一括編集（本部のみ）：{ items: [{ id, 商品名・業者名・分類・…（編集ダイアログと同じ項目） }] }。
 * 1件でも入力に問題があれば、どれも保存せず、食材IDごとのエラー（{ errors: { id: { 項目: 文 } } }）を返す。
 * No・並び順・店舗登録の記録はそのまま、使用単位あたりの価格は計算し直す
 */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const raw = Array.isArray(b?.items) ? (b!.items as Record<string, unknown>[]) : [];
  if (!raw.length || raw.length > 500) return json({ error: "bad_request" }, 400);
  const ids = raw.map((x) => (typeof x?.id === "string" && /^[a-z][a-z0-9-]{0,20}$/.test(x.id) ? x.id : ""));
  if (ids.some((x) => !x) || new Set(ids).size !== ids.length) return json({ error: "bad_request" }, 400);
  const errors: Record<string, Record<string, string>> = {};
  const vals = raw.map((x, i) => { const r = checkIngredient(x); if (!r.ok) errors[ids[i]] = r.errors; return r.ok ? r.value : null; });
  try {
    const cur = (await redis(["HMGET", ING, ...ids])) as (string | null)[];
    cur.forEach((v, i) => { if (!v) errors[ids[i]] = { name: "この食材は削除されています。" }; });
    if (Object.keys(errors).length) return json({ error: "invalid", errors }, 400);
    const cmds: string[][] = cur.map((v, i) => {
      const old = JSON.parse(v!) as Ingredient, val = vals[i]!;
      const g: Ingredient = { ...old, ...val, id: old.id, no: old.no, order: old.order, unitPrice: calcUnitPrice(val) };
      return ["HSET", ING, old.id, JSON.stringify(g)];
    });
    await pipeline(cmds);
    await auditReq(req, "食材の一括編集", `${cmds.length}品目`);
    return json({ ok: true, n: cmds.length });
  } catch { return json({ error: "redis_error" }, 502); }
}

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
