import { json } from "@/lib/server/http";
import { readSession, renew, revoke, secret, sessionCookie } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 店舗のログアウト。この Cookie は取り消し（コピーされていても使えない）、残りのログインは新しい sid で出し直す */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!secret()) return json({ ok: true });
  const { id } = await params;
  const old = await readSession(req);
  try { await revoke(old); } catch { return json({ error: "redis_error" }, 502); }
  const s = renew(old);
  if (s.stores) delete s.stores[id];
  if (s.staff) delete s.staff[id];
  if (s.g) delete s.g[id];
  return json({ ok: true }, 200, [sessionCookie(s)]);
}
