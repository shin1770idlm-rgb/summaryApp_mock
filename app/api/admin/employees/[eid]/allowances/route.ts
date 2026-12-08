import { Employee, checkEmpAllowances } from "@/lib/employees";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { isAdmin } from "@/lib/server/session";
import { readEmployee, writeEmployee } from "@/lib/server/employees";
import { auditReq } from "@/lib/server/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ eid: string }> };
const ID = /^e\d{1,9}$/;

/** 社員に付ける手当を保存する（本部のみ）。{ allow: [{ aid, amount }] }（一覧ごと置きかえる） */
export async function PUT(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { eid } = await ctx.params;
  if (!ID.test(eid)) return json({ error: "not_found" }, 404);
  const allow = checkEmpAllowances((await readJson(req))?.allow);
  if (!allow) return json({ error: "invalid" }, 400);
  try {
    const cur = await readEmployee(eid);
    if (!cur) return json({ error: "not_found" }, 404);
    const { allowances: _old, ...rest } = cur as Employee & { allowances?: unknown }; void _old; // 以前の形の手当は消す
    const emp: Employee = { ...rest, allow };
    await writeEmployee(emp);
    await auditReq(req, "手当の支給を変更", `${eid} ${emp.name}`);
    return json({ ok: true, employee: emp });
  } catch { return json({ error: "redis_error" }, 502); }
}
