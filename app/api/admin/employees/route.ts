import { Employee, checkEmployee } from "@/lib/employees";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { EMP, readAllowanceTypes, readEmployees, writeEmployee } from "@/lib/server/employees";
import { auditReq } from "@/lib/server/audit";
import { later } from "@/lib/server/later";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 社員の一覧（本部のみ） */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try {
    const [employees, allowTypes] = await Promise.all([readEmployees(), readAllowanceTypes()]);
    later(() => auditReq(req, "社員給与を閲覧", `${employees.length}人`)); // 記録は返したあとで（待たせない）
    return json({ employees, allowTypes });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 社員の追加（本部のみ） */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const r = checkEmployee(await readJson(req));
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    if (!(await getStore(r.value.store!))) return json({ error: "invalid", errors: { store: "選んだ在籍店舗が見つかりません。" } }, 400);
    const n = (await redis(["INCR", EMP + ":seq"])) as number;
    const emp: Employee = { id: "e" + n, ...r.value, createdAt: Date.now() };
    const count = (await redis(["HLEN", EMP])) as number;
    if (count >= 500) return json({ error: "invalid", errors: { name: "社員は500人まで登録できます。" } }, 400);
    await writeEmployee(emp);
    await auditReq(req, "社員を追加", `${emp.id} ${emp.name}`);
    return json({ ok: true, employee: emp }, 201);
  } catch { return json({ error: "redis_error" }, 502); }
}
