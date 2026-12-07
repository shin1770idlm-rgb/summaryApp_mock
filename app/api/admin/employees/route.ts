import { Employee, checkEmployee } from "@/lib/employees";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { EMP, readAllowanceTypes, readEmployees } from "@/lib/server/employees";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 社員の一覧（本部のみ） */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!isAdmin(req)) return json({ error: "unauthorized" }, 401);
  try { const [employees, allowTypes] = await Promise.all([readEmployees(), readAllowanceTypes()]); return json({ employees, allowTypes }); } catch { return json({ error: "redis_error" }, 502); }
}

/** 社員の追加（本部のみ） */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  if (!isAdmin(req)) return json({ error: "unauthorized" }, 401);
  const r = checkEmployee(await readJson(req));
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    const n = (await redis(["INCR", EMP + ":seq"])) as number;
    const emp: Employee = { id: "e" + n, ...r.value, createdAt: Date.now() };
    await pipeline([["HSET", EMP, emp.id, JSON.stringify(emp)]]);
    return json({ ok: true, employee: emp }, 201);
  } catch { return json({ error: "redis_error" }, 502); }
}
