import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { verifyPassword } from "@/lib/server/password";
import { STORE_TTL, readSession, sessionCookie } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 店舗ページのログイン：店舗IDとパスワードが、この店舗のものと合っていれば入れる */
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
    if (!s || gotId !== s.id || !verifyPassword(pw, s.pass)) return json({ error: "invalid" }, 401);
    const sess = readSession(req);
    (sess.stores ??= {})[id] = Math.floor(Date.now() / 1000) + STORE_TTL;
    return json({ ok: true, name: s.name }, 200, [sessionCookie(sess)]);
  } catch { return json({ error: "redis_error" }, 502); }
}
