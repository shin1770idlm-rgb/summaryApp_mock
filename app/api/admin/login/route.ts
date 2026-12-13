import { createHash, timingSafeEqual } from "crypto";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { ADMIN_TTL, adminTag, readSession, renew, revoke, sessionCookie } from "@/lib/server/session";
import { Limit, clearFails, clientIp, lockedFor, lockedMsg, recordFail, slowDown } from "@/lib/server/ratelimit";
import { audit } from "@/lib/server/audit";
import { cleanupOnce } from "@/lib/server/cleanup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 全体管理画面のログイン。管理者コード（環境変数 ACCESS_CODE）を確認する。
 * 総当たり対策：同じ接続元から15分に5回失敗すると15分間は受け付けない。全体で30回を超えると1回ごとに待たせ、300回で15分間止める
 */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  const ip = clientIp(req);
  // 同じ接続元は5回で止める。全体は30回を超えたら遅らせ、300回で止める（わざと失敗を重ねて正しい人を締め出す攻撃への対策）
  const limits: Limit[] = [{ key: "admin:ip:" + ip, max: 5 }, { key: "admin:all", max: 300 }];
  try { const wait = await lockedFor(limits); if (wait) return json(lockedMsg(wait), 429); await slowDown("admin:all", 30); } catch { return json({ error: "redis_error" }, 502); }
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
    await cleanupOnce(); // 使わなくなったデータの片付け（1回だけ）
    return json({ ok: true }, 200, [sessionCookie(s)]);
  } catch { return json({ error: "redis_error" }, 502); }
}
