import { checkIngCats } from "@/lib/ingredients";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { ING_CATS } from "@/lib/server/ingredients";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 食材の分類の一覧を保存する（本部のみ）。{ cats: string[] }（並び順のまま） */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const cats = checkIngCats((await readJson(req))?.cats);
  if (!cats) return json({ error: "bad_request" }, 400);
  try { await redis(["SET", ING_CATS, JSON.stringify(cats)]); return json({ ok: true, cats }); } catch { return json({ error: "redis_error" }, 502); }
}
