import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { storeRole } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** この店舗にログイン済みかどうかと、その役割（admin=本部 / manager=店長 / staff=スタッフ） */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  try {
    const role = (await storeRole(req, id));
    const s = role ? await getStore(id) : null;
    return json({ ok: !!s, name: s?.name ?? null, role: s ? role : null, hasStaff: !!s?.staffPass });
  } catch { return json({ error: "redis_error" }, 502); }
}
