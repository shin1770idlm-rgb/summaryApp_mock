import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { isAdmin } from "@/lib/server/session";
import { dailyVendorUsage } from "@/lib/server/vendors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 取引先の、日計表での使われ方（本部のみ）：全店舗の今月から3か月分の日計表から、
 * 取引先名（表記ゆれを除いた名前）ごとに、店舗・経費の項目・支払い方法・取引先の分類・各月の金額を返す
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try { return json(await dailyVendorUsage()); }
  catch { return json({ error: "redis_error" }, 502); }
}
