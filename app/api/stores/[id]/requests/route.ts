import { members, openPeriod, pkey, range, iso, validShift } from "@/lib/shift";
import { State, initialState } from "@/lib/logic";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { storeRole } from "@/lib/server/session";
import { dataBase, getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const KEY = /^\d{4}-([1-9]|1[0-2])-[01]$/; // 期間のキー（例: 2026-12-0 = 12月前半）
type Ctx = { params: Promise<{ id: string }> };
export type Req = { at: string; days: Record<string, string> };

/** この店舗にログインしていれば（役割は問わない）、データの接頭辞を返す */
async function guard(req: Request, ctx: Ctx): Promise<Response | string> {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  if (!storeRole(req, id)) return json({ error: "unauthorized" }, 401);
  try { if (!(await getStore(id))) return json({ error: "unauthorized" }, 401); } catch { return json({ error: "redis_error" }, 502); }
  return dataBase(id);
}

/** 期間のシフト希望（スタッフの key → 提出内容）。?key=2026-12-0 */
export async function GET(req: Request, ctx: Ctx) {
  const P = await guard(req, ctx);
  if (typeof P !== "string") return P;
  const key = new URL(req.url).searchParams.get("key") ?? "";
  if (!KEY.test(key)) return json({ error: "bad_request" }, 400);
  try {
    const raw = await redis(["HGETALL", P + "req:" + key]);
    const out: Record<string, Req> = {};
    if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = JSON.parse(String(raw[i + 1]));
    else if (raw && typeof raw === "object") Object.entries(raw as Record<string, string>).forEach(([k, v]) => (out[k] = JSON.parse(v)));
    return json({ key, requests: out });
  } catch { return json({ error: "redis_error" }, 502); }
}

/**
 * シフト希望の提出（ログインしていれば、スタッフも店長も提出できる）。
 * 受け付けるのは、いま提出期間中の半月だけ。同じ人が出し直すと、最後の内容が有効になる
 */
export async function POST(req: Request, ctx: Ctx) {
  const P = await guard(req, ctx);
  if (typeof P !== "string") return P;
  const b = await readJson(req);
  const staffKey = typeof b?.staffKey === "string" ? b.staffKey : "";
  const key = typeof b?.key === "string" ? b.key : "";
  const days = b?.days && typeof b.days === "object" ? (b.days as Record<string, unknown>) : null;
  if (!/^[sp]\d+$/.test(staffKey) || !KEY.test(key) || !days) return json({ error: "bad_request" }, 400);
  const p = openPeriod();
  if (!p || key !== pkey(p.y, p.m, p.h)) return json({ error: "closed" }, 400);
  const allowed = new Set(range(p.y, p.m, p.h).map(iso));
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(days)) {
    if (!allowed.has(k) || typeof v !== "string" || !validShift(v)) return json({ error: "bad_time" }, 400);
    const [a, c] = v.split("-").map(Number);
    clean[k] = `${a}-${c}`;
  }
  try {
    const set = (await redis(["GET", P + "d:settings"])) as string | null;
    const S = { ...initialState(), ...(set ? JSON.parse(set) : {}), data: {} } as State;
    if (!members(S).some((x) => x.key === staffKey)) return json({ error: "no_staff" }, 400);
    const rec: Req = { at: new Date().toISOString(), days: clean };
    await pipeline([["HSET", P + "req:" + key, staffKey, JSON.stringify(rec)], ["SADD", P + "reqkeys", key]]);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}
