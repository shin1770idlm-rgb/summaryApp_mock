import { createHash, timingSafeEqual } from "crypto";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { ADMIN_TTL, adminTag, readSession, renew, revoke, sessionCookie } from "@/lib/server/session";
import { Limit, clearFails, clientIp, lockedFor, lockedMsg, recordFail } from "@/lib/server/ratelimit";
import { audit } from "@/lib/server/audit";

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
  const name = typeof b?.name === "string" ? b.name.trim().slice(0, 20) : "";
  const same = (a: string, c: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(c).digest());
  if (code ? !same(got, code) : process.env.NODE_ENV === "production") {
    try { await recordFail(limits); } catch { /* 数えられなくても、ログインは失敗のまま */ }
    await audit(req, `本部（${name || "担当者名なし"}）`, "本部ログイン失敗");
    return json({ error: "invalid" }, 401);
  }
  try { await clearFails(["admin:ip:" + ip]); } catch { /* 消せなくても期限で消える */ }
  try {
    // ログインのたびに sid を付け替え、前の Cookie は取り消す（セッション固定の対策）
    const old = await readSession(req);
    await revoke(old);
    const s = renew(old);
    s.admin = Math.floor(Date.now() / 1000) + ADMIN_TTL; s.ak = adminTag(); s.an = name || "担当者名なし";
    await audit(req, `本部（${s.an}）`, "本部ログイン");
    return json({ ok: true }, 200, [sessionCookie(s)]);
  } catch { return json({ error: "redis_error" }, 502); }
}
