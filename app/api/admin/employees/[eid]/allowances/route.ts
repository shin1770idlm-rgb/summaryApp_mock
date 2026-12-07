import { Employee, checkAllowances } from "@/lib/employees";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { EMP } from "@/lib/server/employees";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ eid: string }> };
const ID = /^e\d{1,9}$/;

/** 社員の手当の一覧を保存する（本部のみ）。{ allowances: [{ id?, name, amount }] }（一覧ごと置きかえる） */
export async function PUT(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  if (!isAdmin(req)) return json({ error: "unauthorized" }, 401);
  const { eid } = await ctx.params;
  if (!ID.test(eid)) return json({ error: "not_found" }, 404);
  const r = checkAllowances((await readJson(req))?.allowances);
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    const cur = (await redis(["HGET", EMP, eid])) as string | null;
    if (!cur) return json({ error: "not_found" }, 404);
    const emp: Employee = { ...(JSON.parse(cur) as Employee), allowances: r.value };
    await redis(["HSET", EMP, eid, JSON.stringify(emp)]);
    return json({ ok: true, employee: emp });
  } catch { return json({ error: "redis_error" }, 502); }
}
