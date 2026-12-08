import { json } from "@/lib/server/http";
import { readSession, renew, revoke, secret, sessionCookie } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 本部のログアウト。この Cookie は取り消し（コピーされていても使えない）、残りのログインは新しい sid で出し直す */
export async function POST(req: Request) {
  if (!secret()) return json({ ok: true });
  const old = await readSession(req);
  try { await revoke(old); } catch { return json({ error: "redis_error" }, 502); }
  const s = renew(old);
  delete s.admin; delete s.ak;
  return json({ ok: true }, 200, [sessionCookie(s)]);
}
