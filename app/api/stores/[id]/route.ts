import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 店舗ページの見出し用に、店舗名だけを返す（ログイン前でも見える） */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  try {
    const s = await getStore(id);
    return s ? json({ id: s.id, name: s.name }) : json({ error: "not_found" }, 404);
  } catch { return json({ error: "redis_error" }, 502); }
}
