import { Employee, checkEmpAllowances } from "@/lib/employees";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { EMP } from "@/lib/server/employees";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ eid: string }> };
const ID = /^e\d{1,9}$/;

/** 社員に付ける手当を保存する（本部のみ）。{ allow: [{ aid, amount }] }（一覧ごと置きかえる） */
export async function PUT(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  if (!isAdmin(req)) return json({ error: "unauthorized" }, 401);
  const { eid } = await ctx.params;
  if (!ID.test(eid)) return json({ error: "not_found" }, 404);
  const allow = checkEmpAllowances((await readJson(req))?.allow);
  if (!allow) return json({ error: "invalid" }, 400);
  try {
    const cur = (await redis(["HGET", EMP, eid])) as string | null;
    if (!cur) return json({ error: "not_found" }, 404);
    const { allowances: _old, ...rest } = JSON.parse(cur) as Employee & { allowances?: unknown }; void _old; // 以前の形の手当は消す
    const emp: Employee = { ...rest, allow };
    await redis(["HSET", EMP, eid, JSON.stringify(emp)]);
    return json({ ok: true, employee: emp });
  } catch { return json({ error: "redis_error" }, 502); }
}
