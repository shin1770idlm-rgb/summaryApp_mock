import { json } from "@/lib/server/http";
import { readSession, secret, sessionCookie } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!secret()) return json({ ok: true });
  const { id } = await params;
  const s = readSession(req);
  if (s.stores) delete s.stores[id];
  if (s.staff) delete s.staff[id];
  return json({ ok: true }, 200, [sessionCookie(s)]);
}
