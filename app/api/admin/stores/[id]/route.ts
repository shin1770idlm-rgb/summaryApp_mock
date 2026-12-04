import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { isAdmin } from "@/lib/server/session";
import { deleteStore, getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 店舗の削除（管理者のみ）。その店舗の日計表データも消える */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  if (!isAdmin(req)) return json({ error: "unauthorized" }, 401);
  const { id } = await params;
  try {
    if (!(await getStore(id))) return json({ error: "not_found" }, 404);
    await deleteStore(id);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}
