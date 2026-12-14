import { Employee, checkEmployee } from "@/lib/employees";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { EMP, readEmployee, writeEmployee } from "@/lib/server/employees";
import { auditReq } from "@/lib/server/audit";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ eid: string }> };
const ID = /^e\d{1,9}$/;

/** 社員情報の変更（本部のみ）。すべての項目を送る */
export async function PUT(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { eid } = await ctx.params;
  if (!ID.test(eid)) return json({ error: "not_found" }, 404);
  const r = checkEmployee(await readJson(req));
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    if (!(await getStore(r.value.store!))) return json({ error: "invalid", errors: { store: "選んだ在籍店舗が見つかりません。" } }, 400);
    const old = await readEmployee(eid);
    if (!old) return json({ error: "not_found" }, 404);
    const emp: Employee = { ...old, ...r.value, id: old.id, createdAt: old.createdAt };
    await writeEmployee(emp);
    await auditReq(req, "社員情報を変更", `${eid} ${emp.name}${old.base !== emp.base ? `（基本給 ${old.base}→${emp.base}）` : ""}${old.store !== emp.store ? `（在籍店舗 ${old.store ?? "未設定"}→${emp.store}）` : ""}`);
    return json({ ok: true, employee: emp });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 社員の削除（本部のみ） */
export async function DELETE(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { eid } = await ctx.params;
  if (!ID.test(eid)) return json({ error: "not_found" }, 404);
  try {
    const n = (await redis(["HDEL", EMP, eid])) as number;
    if (n) await auditReq(req, "社員を削除", eid);
    return n ? json({ ok: true }) : json({ error: "not_found" }, 404);
  } catch { return json({ error: "redis_error" }, 502); }
}
