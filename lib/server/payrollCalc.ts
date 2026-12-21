import { DEFAULT_COMPANY, applyExt, overtimePay } from "@/lib/company";
import { applyIngredients } from "@/lib/ingredients";
import { State, calc, emptyMonth, ensureMonth, initialState } from "@/lib/logic";
import { storeKpi } from "@/lib/ops";
import { readExt } from "./company";
import { readIngredientRefs } from "./ingredients";
import { readEdits, readExtras, readReg } from "./payroll";
import { pipeline } from "./redis";
import { dataBase, listStores } from "./stores";

/**
 * 社員ごとの勤務（全店舗の日計表で、その社員とつながった行の合計）。
 * ot: 残業時間（最低勤務時間を超えた時間の合計）、otPaid: 上限をかけたあとの支払う残業時間、otPay: 残業代（円）
 */
export type PayWork = { h: number; ot: number; d: number; otPaid: number; otPay: number; stores: { id: string; h: number }[]; od?: { d: number; oh: number }[] };
/** 店舗ごとの、その月の数字 */
export type PayStore = { id: string; name: string; hidden: boolean; hasData: boolean; sales: number; foodRate: number; laborRate: number; last: number; days: number };

/**
 * 給与計算のもと（本部の画面表示と、月単位の登録で同じ計算）：各店舗の売上・総飲食原価率・人件費率、
 * 社員ごとの勤務時間・残業代（全店舗の日計表の「社員勤怠」で社員とつながった行）、追加の支給、その月の手当・備考の変更、登録した給与
 */
export async function computePayroll(month: string) {
  const stores = await listStores();
  const units = ["settings", "month:" + month];
  const [res, ext, ings, extras, edits, reg] = await Promise.all([
    stores.length ? pipeline(stores.flatMap((s) => units.map((u) => ["GET", dataBase(s.id) + "d:" + u]))) : Promise.resolve([]),
    readExt(true, [month]), readIngredientRefs(), readExtras(month), readEdits(month), readReg(month),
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
  // 残業代：全店舗の残業を日ごとにまとめ、会社設定（1日・月間の最大残業時間、残業時時給）で計算する
  const co = { ...DEFAULT_COMPANY, ...(ext.company ?? {}) };
  Object.values(work).forEach((w) => { const o = overtimePay(w.od ?? [], co); w.otPaid = o.paid; w.otPay = o.pay; delete w.od; });
  const rateT = { food: ext.company?.payFoodT ?? DEFAULT_COMPANY.payFoodT, labor: ext.company?.payLaborT ?? DEFAULT_COMPANY.payLaborT }; // 会社設定の、給与計算の判定の基準（%）
  return { month, stores: out, work, extras, edits, reg, rateT, ot: { rate: co.otRate, maxOT: co.maxOT, maxMOT: co.maxMOT, minH: co.minH, holiday: co.holiday } };
}
