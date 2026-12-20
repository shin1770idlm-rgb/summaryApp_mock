import { PayReg, buildPayRows } from "@/lib/employees";
import { auditReq } from "@/lib/server/audit";
import { readAllowanceTypes, readEmployees } from "@/lib/server/employees";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { writeReg } from "@/lib/server/payroll";
import { computePayroll } from "@/lib/server/payrollCalc";
import { isAdmin } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * 月単位の給与の登録（本部のみ）：{ month }。その時点の全社員の給与（基本給・その月の手当・残業代・追加の支給・総支給・備考・勤務時間）を
 * サーバーで計算し直して、その月の給与として保存する（もう一度登録すると置きかえる）
 */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const month = typeof b?.month === "string" ? b.month : "";
  if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
  try {
    const [d, list, types] = await Promise.all([computePayroll(month), readEmployees(), readAllowanceTypes()]);
    if (!list.length) return json({ error: "no_employees" }, 400);
    const names = Object.fromEntries(d.stores.map((s) => [s.id, s.name]));
    const rows = buildPayRows(list, types, d.work, d.extras, d.edits, (id) => (id ? names[id] ?? "" : ""));
    const reg: PayReg = { month, at: new Date().toISOString(), rows, total: rows.reduce((q, r) => q + r.gross, 0) };
    await writeReg(reg);
    await auditReq(req, "給与を登録", `${month}（${rows.length}人${d.reg ? "・登録し直し" : ""}）`); // 金額は記録しない
    return json({ ok: true, reg });
  } catch { return json({ error: "redis_error" }, 502); }
}
