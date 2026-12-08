import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { storeRole } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 店舗名を返す（その店舗にログインしている人だけ。ログイン前は、店舗があってもなくても同じ 401 を返す） */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  try {
    if (!(await storeRole(req, id))) return json({ error: "unauthorized" }, 401);
    const s = await getStore(id);
    return s ? json({ id: s.id, name: s.name }) : json({ error: "unauthorized" }, 401);
  } catch { return json({ error: "redis_error" }, 502); }
}
