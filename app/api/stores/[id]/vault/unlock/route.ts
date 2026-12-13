import { createHash, timingSafeEqual } from "crypto";
import { UNLOCK_TTL } from "@/lib/vault";
import { audit, actorOf } from "@/lib/server/audit";
import { json, readJson } from "@/lib/server/http";
import { verifyPassword } from "@/lib/server/password";
import { Limit, clearFails, clientIp, lockedFor, lockedMsg, recordFail } from "@/lib/server/ratelimit";
import { redis } from "@/lib/server/redis";
import { readSession } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";
import { sidTag, unlockKey, vaultGuard } from "@/lib/server/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** ロック解除の状態（店長・本部）：unlocked・残り秒数・解除に使うもの（店長用パスワード／管理者コード） */
export async function GET(req: Request, { params }: Ctx) {
  const g = await vaultGuard(req, params, false);
  if (g instanceof Response) return g;
  return json({ unlocked: g.ttl > 0, ttl: g.ttl, by: g.role === "admin" ? "admin" : "manager", name: g.name });
}

/**
 * ロック解除：店長は店長用パスワード、本部は管理者コードをもう一度入れる（ログインしたまま離れた端末で見られないように）。
 * 総当たり対策：同じログイン・同じ接続元から、15分に5回まで失敗できる
 */
export async function POST(req: Request, { params }: Ctx) {
  const g = await vaultGuard(req, params, false);
  if (g instanceof Response) return g;
  const ip = clientIp(req);
  const limits: Limit[] = [{ key: `vault:${g.id}:ip:${ip}`, max: 5 }, { key: `vault:${g.id}:sid:${sidTag(g.sid)}`, max: 5 }];
  try { const wait = await lockedFor(limits); if (wait) return json(lockedMsg(wait), 429); } catch { return json({ error: "redis_error" }, 502); }
  const b = await readJson(req);
  const pw = typeof b?.password === "string" ? b.password.slice(0, 200) : "";
  const same = (a: string, c: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(c).digest());
  try {
    let ok = false;
    if (g.role === "admin") {
      const code = process.env.ACCESS_CODE;
      ok = code ? same(pw, code) : process.env.NODE_ENV !== "production";
    } else {
      const st = await getStore(g.id);
      ok = !!st && verifyPassword(pw, st.pass);
    }
    const who = actorOf(await readSession(req), g.id);
    if (!ok) {
      await recordFail(limits);
      await audit(req, who, "パスワード管理：ロック解除の失敗", g.id);
      return json({ error: "invalid" }, 401);
    }
    await clearFails([`vault:${g.id}:sid:${sidTag(g.sid)}`]);
    await redis(["SET", unlockKey(g.sid, g.id), "1", "EX", UNLOCK_TTL]);
    await audit(req, who, "パスワード管理：ロック解除", g.id);
    return json({ ok: true, ttl: UNLOCK_TTL });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** すぐにロックする */
export async function DELETE(req: Request, { params }: Ctx) {
  const g = await vaultGuard(req, params, false);
  if (g instanceof Response) return g;
  try { await redis(["DEL", unlockKey(g.sid, g.id)]); return json({ ok: true }); } catch { return json({ error: "redis_error" }, 502); }
}
