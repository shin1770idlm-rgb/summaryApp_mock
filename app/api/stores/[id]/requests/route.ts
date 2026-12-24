import { PKEY_RE, jstNow, openPeriods, pkey, range, iso, validShift } from "@/lib/shift";
import { readShiftWin } from "@/lib/server/shiftwin";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { Role, canManage, storeRole } from "@/lib/server/session";
import { memberKeys } from "@/lib/server/pins";
import { dataBase, getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const KEY = PKEY_RE; // 期間のキー（例: 2026-12-0 = 12月前半、2026-12-w7 = 12月7日からの週）
type Ctx = { params: Promise<{ id: string }> };
export type Req = { at: string; days: Record<string, string> };

/** この店舗にログインしていれば（役割は問わない）、データの接頭辞・役割・店舗IDを返す */
async function guard(req: Request, ctx: Ctx): Promise<Response | { P: string; role: Role; id: string }> {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  const role = (await storeRole(req, id));
  if (!role) return json({ error: "unauthorized" }, 401);
  try { if (!(await getStore(id))) return json({ error: "unauthorized" }, 401); } catch { return json({ error: "redis_error" }, 502); }
  return { P: dataBase(id), role, id };
}

/** 期間のシフト希望（スタッフの key → 提出内容）。?key=2026-12-0。全員分は店長・本部だけが見られる（スタッフには空で返す） */
export async function GET(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g instanceof Response) return g;
  const { P } = g;
  const key = new URL(req.url).searchParams.get("key") ?? "";
  if (!KEY.test(key)) return json({ error: "bad_request" }, 400);
  if (!canManage(g.role)) return json({ key, requests: {} });
  try {
    const raw = await redis(["HGETALL", P + "req:" + key]);
    const out: Record<string, Req> = {};
    if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = JSON.parse(String(raw[i + 1]));
    else if (raw && typeof raw === "object") Object.entries(raw as Record<string, string>).forEach(([k, v]) => (out[k] = JSON.parse(v)));
    return json({ key, requests: out });
  } catch { return json({ error: "redis_error" }, 502); }
}

/**
 * シフト希望の提出（ログインしていれば、スタッフも店長も、名前を選んで提出できる）。
 * { mode: "mine" } なら提出せず、選んだスタッフの前回の提出内容を返す。
 * 受け付けるのは、いま提出期間中の半月だけ。同じ人が出し直すと、最後の内容が有効になる
 */
export async function POST(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g instanceof Response) return g;
  const { P, id } = g;
  const b = await readJson(req);
  if (b?.mode === "mine") {
    const staffKey = typeof b.staffKey === "string" ? b.staffKey : "", key = typeof b.key === "string" ? b.key : "";
    if (!/^[sp]\d+$/.test(staffKey) || !KEY.test(key)) return json({ error: "bad_request" }, 400);
    try {
      const raw = (await redis(["HGET", P + "req:" + key, staffKey])) as string | null;
      return json({ ok: true, mine: raw ? JSON.parse(raw) : null });
    } catch { return json({ error: "redis_error" }, 502); }
  }
  const staffKey = typeof b?.staffKey === "string" ? b.staffKey : "";
  const key = typeof b?.key === "string" ? b.key : "";
  const days = b?.days && typeof b.days === "object" ? (b.days as Record<string, unknown>) : null;
  if (!/^[sp]\d+$/.test(staffKey) || !KEY.test(key) || !days) return json({ error: "bad_request" }, 400);
  // この店舗の期間と提出期限（本部の全店舗設定で店舗ごとに決める）。受付中の期間のどれかだけ受け付ける
  const cfg = await readShiftWin(id), p = openPeriods(jstNow(), cfg).find((q) => pkey(q.y, q.m, q.h, cfg) === key);
  if (!p) return json({ error: "closed" }, 400);
  const allowed = new Set(range(p.y, p.m, p.h, cfg).map(iso));
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(days)) {
    if (!allowed.has(k) || typeof v !== "string" || !validShift(v)) return json({ error: "bad_time" }, 400);
    const [a, c] = v.split("-").map(Number);
    clean[k] = `${a}-${c}`;
  }
  try {
    if (!(await memberKeys(P)).has(staffKey)) return json({ error: "no_staff" }, 400);
    const rec: Req = { at: new Date().toISOString(), days: clean };
    await pipeline([["HSET", P + "req:" + key, staffKey, JSON.stringify(rec)], ["SADD", P + "reqkeys", key]]);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}
