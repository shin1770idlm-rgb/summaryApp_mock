import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { hasStore } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** この店舗にログイン済みかどうか */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  try {
    const s = hasStore(req, id) ? await getStore(id) : null;
    return json({ ok: !!s, name: s?.name ?? null });
  } catch { return json({ error: "redis_error" }, 502); }
}
