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

/**
 * 基本給だけの変更（本部のみ）：{ base }。社員給与ページの給与計算のカードの「✎ 編集」から使う。
 * ほかの項目はそのまま（生年月日などが未登録の社員でも変えられる）
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { eid } = await ctx.params;
  if (!ID.test(eid)) return json({ error: "not_found" }, 404);
  const b = await readJson(req);
  const raw = b?.base;
  const base = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw.normalize("NFKC").replace(/[,\s円¥]/g, "")) : NaN;
  if (!Number.isInteger(base) || base < 0 || base > 10_000_000) return json({ error: "invalid", errors: { base: "基本給は0〜10,000,000円の整数で入力してください。" } }, 400);
  try {
    const old = await readEmployee(eid);
    if (!old) return json({ error: "not_found" }, 404);
    if (old.base === base) return json({ ok: true, employee: old });
    const emp: Employee = { ...old, base };
    await writeEmployee(emp);
    await auditReq(req, "社員の基本給を変更", `${eid} ${emp.name}（基本給 ${old.base}→${base}）`);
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
