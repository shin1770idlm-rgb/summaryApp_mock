import { checkAllowanceTypes } from "@/lib/employees";
import { configError } from "@/lib/server/guard";
import { auditReq } from "@/lib/server/audit";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { ALLOW_TYPES } from "@/lib/server/employees";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 用意している手当の一覧を保存する（本部のみ）。{ types: [{ id?, name, amount }] }（並び順のまま、一覧ごと置きかえる） */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const r = checkAllowanceTypes((await readJson(req))?.types);
  if (!r.ok) return json({ error: "invalid", message: r.error }, 400);
  try { await redis(["SET", ALLOW_TYPES, JSON.stringify(r.value)]); await auditReq(req, "用意している手当を変更"); return json({ ok: true, types: r.value }); } catch { return json({ error: "redis_error" }, 502); }
}
