import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { verifyPassword } from "@/lib/server/password";
import { Role, STORE_TTL, readSession, renew, revoke, sessionCookie, storeGen } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";
import { Limit, clearFails, clientIp, lockedFor, lockedMsg, recordFail, slowDown } from "@/lib/server/ratelimit";
import { audit } from "@/lib/server/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 店舗ページのログイン：店舗IDとパスワードが合っていれば入れる。
 * 店長用パスワードなら「店長」、スタッフ用パスワードなら「スタッフ」としてログインする。
 * 総当たり対策：同じ接続元から同じ店舗に15分に5回、その店舗全体で15分に30回失敗すると、15分間は受け付けない
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return json({ error: "invalid" }, 401);
  const ip = clientIp(req);
  // 同じ接続元は5回で止める。全体は30回を超えたら遅らせ、300回で止める（わざと失敗を重ねて正しい人を締め出す攻撃への対策）
  const limits: Limit[] = [{ key: `store:${id}:ip:${ip}`, max: 5 }, { key: `store:${id}:all`, max: 300 }];
  try { const wait = await lockedFor(limits); if (wait) return json(lockedMsg(wait), 429); await slowDown(`store:${id}:all`, 30); } catch { return json({ error: "redis_error" }, 502); }
  const b = await readJson(req);
  const gotId = typeof b?.id === "string" ? b.id.trim() : "";
  const pw = typeof b?.password === "string" ? b.password : "";
  try {
    const s = await getStore(id);
    // 店舗が無い・ID違い・パスワード違いは、同じ返事にする（どれが違うかを教えない）
    if (!s || gotId !== s.id) { await recordFail(limits); return json({ error: "invalid" }, 401); }
    let role: Role | null = null;
    if (verifyPassword(pw, s.pass)) role = "manager";
    else if (s.staffPass && verifyPassword(pw, s.staffPass)) role = "staff";
    if (!role) { await recordFail(limits); await audit(req, `店舗（${id}）`, "店舗ログイン失敗"); return json({ error: "invalid" }, 401); }
    await audit(req, `${role === "manager" ? "店長" : "スタッフ"}（${id}）`, "店舗ログイン");
    await clearFails([`store:${id}:ip:${ip}`]);
    const old = await readSession(req);
    await revoke(old); // ログインのたびに sid を付け替え、前の Cookie は取り消す
    const sess = renew(old);
    (sess.g ??= {})[id] = await storeGen(id);
    const exp = Math.floor(Date.now() / 1000) + STORE_TTL;
    if (sess.stores) delete sess.stores[id];
    if (sess.staff) delete sess.staff[id];
    if (role === "manager") (sess.stores ??= {})[id] = exp; else (sess.staff ??= {})[id] = exp;
    return json({ ok: true, name: s.name, role }, 200, [sessionCookie(sess)]);
  } catch { return json({ error: "redis_error" }, 502); }
}
