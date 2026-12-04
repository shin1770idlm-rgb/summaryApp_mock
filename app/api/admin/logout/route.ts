import { json } from "@/lib/server/http";
import { readSession, secret, sessionCookie } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!secret()) return json({ ok: true });
  const s = readSession(req);
  delete s.admin;
  return json({ ok: true }, 200, [sessionCookie(s)]);
}
