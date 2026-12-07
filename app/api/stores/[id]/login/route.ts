import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { verifyPassword } from "@/lib/server/password";
import { Role, STORE_TTL, readSession, sessionCookie } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 店舗ページのログイン：店舗IDとパスワードが合っていれば入れる。
 * 店長用パスワードなら「店長」、スタッフ用パスワードなら「スタッフ」としてログインする
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  const b = await readJson(req);
  const gotId = typeof b?.id === "string" ? b.id.trim() : "";
  const pw = typeof b?.password === "string" ? b.password : "";
  try {
    const s = await getStore(id);
    // 店舗が無い・ID違い・パスワード違いは、同じ返事にする（どれが違うかを教えない）
    if (!s || gotId !== s.id) return json({ error: "invalid" }, 401);
    let role: Role | null = null;
    if (verifyPassword(pw, s.pass)) role = "manager";
    else if (s.staffPass && verifyPassword(pw, s.staffPass)) role = "staff";
    if (!role) return json({ error: "invalid" }, 401);
    const sess = readSession(req);
    const exp = Math.floor(Date.now() / 1000) + STORE_TTL;
    if (sess.stores) delete sess.stores[id];
    if (sess.staff) delete sess.staff[id];
    if (role === "manager") (sess.stores ??= {})[id] = exp; else (sess.staff ??= {})[id] = exp;
    return json({ ok: true, name: s.name, role }, 200, [sessionCookie(sess)]);
  } catch { return json({ error: "redis_error" }, 502); }
}
