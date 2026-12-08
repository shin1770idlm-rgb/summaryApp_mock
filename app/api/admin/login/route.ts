import { createHash, timingSafeEqual } from "crypto";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { ADMIN_TTL, readSession, sessionCookie } from "@/lib/server/session";
import { Limit, clearFails, clientIp, lockedFor, lockedMsg, recordFail } from "@/lib/server/ratelimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 全体管理画面のログイン。管理者コード（環境変数 ACCESS_CODE）を確認する。
 * 総当たり対策：同じ接続元から15分に5回、全体で15分に30回失敗すると、15分間は受け付けない
 */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  const ip = clientIp(req);
  const limits: Limit[] = [{ key: "admin:ip:" + ip, max: 5 }, { key: "admin:all", max: 30 }];
  try { const wait = await lockedFor(limits); if (wait) return json(lockedMsg(wait), 429); } catch { return json({ error: "redis_error" }, 502); }
  const b = await readJson(req);
  const code = process.env.ACCESS_CODE;
  const got = typeof b?.code === "string" ? b.code : "";
  const same = (a: string, c: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(c).digest());
  if (code ? !same(got, code) : process.env.NODE_ENV === "production") {
    try { await recordFail(limits); } catch { /* 数えられなくても、ログインは失敗のまま */ }
    return json({ error: "invalid" }, 401);
  }
  try { await clearFails(["admin:ip:" + ip]); } catch { /* 消せなくても期限で消える */ }
  const s = readSession(req);
  s.admin = Math.floor(Date.now() / 1000) + ADMIN_TTL;
  return json({ ok: true }, 200, [sessionCookie(s)]);
}
