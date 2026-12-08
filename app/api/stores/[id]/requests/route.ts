import { openPeriod, pkey, range, iso, validShift } from "@/lib/shift";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { Role, canManage, storeRole } from "@/lib/server/session";
import { verifyPassword } from "@/lib/server/password";
import { memberKeys, pinKey } from "@/lib/server/pins";
import { Limit, clearFails, clientIp, lockedFor, lockedMsg, recordFail } from "@/lib/server/ratelimit";
import { dataBase, getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const KEY = /^\d{4}-([1-9]|1[0-2])-[01]$/; // 期間のキー（例: 2026-12-0 = 12月前半）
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

/**
 * スタッフ本人の確認（なりすまし防止）。スタッフのログインは店舗で共通のため、スタッフごとの暗証番号で本人を確かめる。
 * 総当たり対策：同じスタッフで15分に5回、同じ接続元から15分に10回失敗すると、15分間は受け付けない。
 * 確認できれば null、できなければ返事を返す
 */
async function checkPin(req: Request, P: string, id: string, staffKey: string, pin: unknown): Promise<Response | null> {
  const ip = clientIp(req);
  const limits: Limit[] = [{ key: `pin:${id}:${staffKey}`, max: 5 }, { key: `pin:${id}:ip:${ip}`, max: 10 }];
  const wait = await lockedFor(limits);
  if (wait) return json(lockedMsg(wait), 429);
  const hash = (await redis(["HGET", pinKey(P), staffKey])) as string | null;
  if (!hash) return json({ error: "no_pin" }, 400);
  if (typeof pin !== "string" || !verifyPassword(pin, hash)) { await recordFail(limits); return json({ error: "bad_pin" }, 401); }
  await clearFails([`pin:${id}:${staffKey}`]);
  return null;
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
 * シフト希望の提出（ログインしていれば、スタッフも店長も提出できる）。
 * スタッフは、本人の暗証番号（pin）が必要。店長・本部は暗証番号なしで、だれの分でも出せる。
 * { mode: "mine" } なら提出せず、本人の前回の提出内容を返す（暗証番号の確認は同じ）。
 * 受け付けるのは、いま提出期間中の半月だけ。同じ人が出し直すと、最後の内容が有効になる
 */
export async function POST(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g instanceof Response) return g;
  const { P, role, id } = g;
  const b = await readJson(req);
  if (b?.mode === "mine") {
    const staffKey = typeof b.staffKey === "string" ? b.staffKey : "", key = typeof b.key === "string" ? b.key : "";
    if (!/^[sp]\d+$/.test(staffKey) || !KEY.test(key)) return json({ error: "bad_request" }, 400);
    try {
      if (!canManage(role)) { const bad = await checkPin(req, P, id, staffKey, b.pin); if (bad) return bad; }
      const raw = (await redis(["HGET", P + "req:" + key, staffKey])) as string | null;
      return json({ ok: true, mine: raw ? JSON.parse(raw) : null });
    } catch { return json({ error: "redis_error" }, 502); }
  }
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
    if (!(await memberKeys(P)).has(staffKey)) return json({ error: "no_staff" }, 400);
    if (!canManage(role)) { const bad = await checkPin(req, P, id, staffKey, b?.pin); if (bad) return bad; }
    const rec: Req = { at: new Date().toISOString(), days: clean };
    await pipeline([["HSET", P + "req:" + key, staffKey, JSON.stringify(rec)], ["SADD", P + "reqkeys", key]]);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}
