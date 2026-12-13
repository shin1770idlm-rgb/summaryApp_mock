import { createHash, timingSafeEqual } from "crypto";
import { UNLOCK_TTL } from "@/lib/vault";
import { auditReq } from "@/lib/server/audit";
import { json, readJson } from "@/lib/server/http";
import { Limit, clearFails, clientIp, lockedFor, lockedMsg, recordFail } from "@/lib/server/ratelimit";
import { redis } from "@/lib/server/redis";
import { HQ, hqVaultGuard, sidTag, unlockKey } from "@/lib/server/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 本部のパスワード管理のロック解除の状態 */
export async function GET(req: Request) {
  const g = await hqVaultGuard(req, false);
  if (g instanceof Response) return g;
  return json({ unlocked: g.ttl > 0, ttl: g.ttl, by: "admin" });
}

/** ロック解除：管理者コードをもう一度入れる。同じログイン・同じ接続元から15分に5回まで失敗できる */
export async function POST(req: Request) {
  const g = await hqVaultGuard(req, false);
  if (g instanceof Response) return g;
  const limits: Limit[] = [{ key: `vault:hq:ip:${clientIp(req)}`, max: 5 }, { key: `vault:hq:sid:${sidTag(g.sid)}`, max: 5 }];
  try { const wait = await lockedFor(limits); if (wait) return json(lockedMsg(wait), 429); } catch { return json({ error: "redis_error" }, 502); }
  const b = await readJson(req);
  const pw = typeof b?.password === "string" ? b.password.slice(0, 200) : "";
  const code = process.env.ACCESS_CODE;
  const same = (a: string, c: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(c).digest());
  const ok = code ? same(pw, code) : process.env.NODE_ENV !== "production";
  try {
    if (!ok) {
      await recordFail(limits);
      await auditReq(req, "パスワード管理（本部）：ロック解除の失敗");
      return json({ error: "invalid" }, 401);
    }
    await clearFails([`vault:hq:sid:${sidTag(g.sid)}`]);
    await redis(["SET", unlockKey(g.sid, HQ), "1", "EX", UNLOCK_TTL]);
    await auditReq(req, "パスワード管理（本部）：ロック解除");
    return json({ ok: true, ttl: UNLOCK_TTL });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** すぐにロックする */
export async function DELETE(req: Request) {
  const g = await hqVaultGuard(req, false);
  if (g instanceof Response) return g;
  try { await redis(["DEL", unlockKey(g.sid, HQ)]); return json({ ok: true }); } catch { return json({ error: "redis_error" }, 502); }
}
