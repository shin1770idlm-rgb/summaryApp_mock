import { DEFAULT_COMPANY, applyExt, overtimePay } from "@/lib/company";
import { checkPayExtras } from "@/lib/employees";
import { applyIngredients } from "@/lib/ingredients";
import { State, calc, emptyMonth, ensureMonth, initialState } from "@/lib/logic";
import { storeKpi } from "@/lib/ops";
import { auditReq } from "@/lib/server/audit";
import { readExt } from "@/lib/server/company";
import { readEmployee } from "@/lib/server/employees";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { readIngredientRefs } from "@/lib/server/ingredients";
import { readExtras, writeExtras } from "@/lib/server/payroll";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 社員ごとの勤務（全店舗の日計表で、その社員とつながった行の合計） */
/**
 * 社員ごとの勤務（全店舗の日計表で、その社員とつながった行の合計）。
 * ot: 残業時間（最低勤務時間を超えた時間の合計）、otPaid: 上限をかけたあとの支払う残業時間、otPay: 残業代（円）
 */
export type PayWork = { h: number; ot: number; d: number; otPaid: number; otPay: number; stores: { id: string; h: number }[]; od?: { d: number; oh: number }[] };
/** 店舗ごとの、その月の数字 */
export type PayStore = { id: string; name: string; hidden: boolean; hasData: boolean; sales: number; foodRate: number; laborRate: number; last: number; days: number };

/**
 * 給与計算（本部のみ）：指定した月の、各店舗の売上・総飲食原価率・人件費率と、
 * 社員ごとの勤務時間（全店舗の日計表の「社員勤怠」で、社員給与ページの社員とつながった行の合計）、
 * 登録手当以外の支給（インセンティブなど）を返す
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
  try {
    const stores = await listStores();
    const units = ["settings", "month:" + month];
    const [res, ext, ings, extras] = await Promise.all([
      stores.length ? pipeline(stores.flatMap((s) => units.map((u) => ["GET", dataBase(s.id) + "d:" + u]))) : Promise.resolve([]),
      readExt(true), readIngredientRefs(), readExtras(month),
    ]);
    const work: Record<string, PayWork> = {};
    const out: PayStore[] = stores.map((s, i) => {
      const [set, cur] = units.map((_, j) => (res as (string | null)[])[i * units.length + j]).map((r) => (r ? JSON.parse(r) : null));
      const S0 = { ...initialState(), ...(set ?? {}), month, data: {} } as State;
      S0.data[month] = cur ?? emptyMonth();
      ensureMonth(S0, month);
      const S = applyIngredients(applyExt(S0, ext), ings); // 会社設定・社員給与ページの給与・食材管理の単価で計算（ダッシュボードと同じ）
      const k = storeKpi(S), c = calc(S);
      S.staffs.forEach((p) => {
        if (!p.emp) return;
        const q = c.st[p.id];
        if (!q || !(q.h || q.d)) return;
        const w = (work[p.emp] ??= { h: 0, ot: 0, d: 0, otPaid: 0, otPay: 0, stores: [], od: [] });
        w.h += q.h; w.ot += q.ot; w.d += q.d; w.od!.push(...q.od);
        const at = w.stores.find((x) => x.id === s.id);
        if (at) at.h += q.h; else w.stores.push({ id: s.id, h: q.h });
      });
      return { id: s.id, name: s.name, hidden: s.hidden, hasData: !!cur, sales: k.sales, foodRate: k.foodRate, laborRate: k.laborRate, last: k.last, days: k.days };
    });
    await auditReq(req, "給与計算を閲覧", month);
    // 残業代：全店舗の残業を日ごとにまとめ、会社設定（1日・月間の最大残業時間、残業時時給）で計算する
    const co = { ...DEFAULT_COMPANY, ...(ext.company ?? {}) };
    Object.values(work).forEach((w) => { const o = overtimePay(w.od ?? [], co); w.otPaid = o.paid; w.otPay = o.pay; delete w.od; });
    const rateT = { food: ext.company?.payFoodT ?? DEFAULT_COMPANY.payFoodT, labor: ext.company?.payLaborT ?? DEFAULT_COMPANY.payLaborT }; // 会社設定の、給与計算の判定の基準（%）
    return json({ month, stores: out, work, extras, rateT, ot: { rate: co.otRate, maxOT: co.maxOT, maxMOT: co.maxMOT, minH: co.minH, holiday: co.holiday } });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}

/** 登録手当以外の支給（インセンティブなど）を、社員1人・1か月ぶん保存する（本部のみ）。{ month, eid, items: [{ name, amount }] }（一覧ごと置きかえる） */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const month = typeof b?.month === "string" ? b.month : "", eid = typeof b?.eid === "string" ? b.eid : "";
  if (!MONTH.test(month) || !/^e\d{1,9}$/.test(eid)) return json({ error: "bad_request" }, 400);
  const r = checkPayExtras(b?.items);
  if (!r.ok) return json({ error: "invalid", message: r.error }, 400);
  try {
    const emp = await readEmployee(eid);
    if (!emp) return json({ error: "not_found" }, 404);
    await writeExtras(month, eid, r.value);
    await auditReq(req, "給与計算の追加支給を変更", `${month} ${eid} ${emp.name}（${r.value.length}件）`); // 金額は記録しない
    return json({ ok: true, items: r.value });
  } catch { return json({ error: "redis_error" }, 502); }
}
