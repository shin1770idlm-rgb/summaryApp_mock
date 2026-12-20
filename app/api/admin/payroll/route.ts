import { checkPayEdit, checkPayExtras } from "@/lib/employees";
import { auditReq } from "@/lib/server/audit";
import { readEmployee } from "@/lib/server/employees";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { writeEdit, writeExtras } from "@/lib/server/payroll";
import { computePayroll } from "@/lib/server/payrollCalc";
import { isAdmin } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * 給与計算（本部のみ）：指定した月の、各店舗の売上・総飲食原価率・人件費率と、
 * 社員ごとの勤務時間（全店舗の日計表の「社員勤怠」で、社員給与ページの社員とつながった行の合計）・残業代、
 * 登録手当以外の支給（インセンティブなど）、その月の手当・備考の変更、月単位で登録した給与（reg）を返す
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
  try {
    const d = await computePayroll(month);
    await auditReq(req, "給与計算を閲覧", month);
    return json(d);
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}

/**
 * 社員1人・1か月ぶんの変更を保存する（本部のみ）。{ month, eid, items: [{ name, amount }], allow?: [{ name, amount }] | null, note? }
 * items：登録手当以外の支給（一覧ごと置きかえる）。allow：その月の手当（null または省略で、社員に登録している手当を使う）。note：備考
 */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const month = typeof b?.month === "string" ? b.month : "", eid = typeof b?.eid === "string" ? b.eid : "";
  if (!MONTH.test(month) || !/^e\d{1,9}$/.test(eid)) return json({ error: "bad_request" }, 400);
  const r = checkPayExtras(b?.items);
  if (!r.ok) return json({ error: "invalid", message: r.error }, 400);
  const withEdit = b && ("allow" in b || "note" in b);
  const ed = checkPayEdit(withEdit ? { allow: b.allow, note: b.note } : {});
  if (!ed.ok) return json({ error: "invalid", message: ed.error }, 400);
  try {
    const emp = await readEmployee(eid);
    if (!emp) return json({ error: "not_found" }, 404);
    await writeExtras(month, eid, r.value);
    if (withEdit) await writeEdit(month, eid, ed.value);
    await auditReq(req, "給与計算の支給・備考を変更", `${month} ${eid} ${emp.name}（追加 ${r.value.length}件${ed.value.allow ? `・手当をこの月だけ変更 ${ed.value.allow.length}件` : ""}${ed.value.note ? "・備考あり" : ""}）`); // 金額は記録しない
    return json({ ok: true, items: r.value, edit: withEdit ? ed.value : undefined });
  } catch { return json({ error: "redis_error" }, 502); }
}
