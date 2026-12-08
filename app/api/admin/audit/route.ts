import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { readAudit } from "@/lib/server/audit";
import { isAdmin } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 操作ログ（本部のみ）：新しい順に最大500件 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try { return json({ entries: await readAudit(500) }); } catch { return json({ error: "redis_error" }, 502); }
}
