import { pendingCash, pendingCredit, pendingMonthly, accRowsOf, creditState, cashState } from "@/lib/accounting";
import { applyExt } from "@/lib/company";
import { DEFAULT_CFG, HaccpCfg, HaccpDay } from "@/lib/haccp";
import { MonthData, State, calc, ensureMonth, initialState } from "@/lib/logic";
import { storeKpi } from "@/lib/ops";
import { HqItem, hqItems, jstToday, storeTodos, todoMonths } from "@/lib/todo";
import { readExt } from "@/lib/server/company";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const parse = <T,>(v: unknown): T | null => { try { return v ? (JSON.parse(String(v)) as T) : null; } catch { return null; } };
const pairsOf = (hv: unknown): [string, unknown][] => Array.isArray(hv) ? hv.flatMap((x, k) => (k % 2 === 0 ? [[String(x), hv[k + 1]] as [string, unknown]] : [])) : Object.entries((hv ?? {}) as Record<string, unknown>);

/**
 * 本部ダッシュボードの「要対応」（本部のみ）：表示中の全店舗について、日計表・HACCP・棚卸・シフトの遅れ、
 * 前月の経理の未入力と差異、入金チェックの残り（前月・今月）、前月の原価率・人件費率の目標超えをまとめて返す
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try {
    const today = jstToday(), [pm, cm, nm] = todoMonths(today);
    const stores = (await listStores()).filter((s) => !s.hidden);
    if (!stores.length) return json({ today, stores: [] });
    const per = (id: string) => {
      const P = dataBase(id);
      return [["GET", P + "d:settings"], ["GET", P + "d:month:" + pm], ["GET", P + "d:month:" + cm], ["GET", P + "d:month:" + nm],
        ["GET", P + "haccp:cfg"], ["HGETALL", P + "haccp:" + pm], ["HGETALL", P + "haccp:" + cm], ["HGETALL", P + "dep:" + pm], ["HGETALL", P + "dep:" + cm]];
    };
    const N = per("x").length;
    const [res, ext] = await Promise.all([pipeline(stores.flatMap((s) => per(s.id))), readExt(true)]);
    const out = stores.map((s, i) => {
      const r = res.slice(i * N, (i + 1) * N);
      const set = parse<Partial<State>>(r[0]);
      const months: Record<string, MonthData | null> = { [pm]: parse<MonthData>(r[1]), [cm]: parse<MonthData>(r[2]), [nm]: parse<MonthData>(r[3]) };
      const cfg = parse<HaccpCfg>(r[4]) ?? DEFAULT_CFG;
      const haccp: Record<string, Record<number, HaccpDay>> = {}, signed: Record<string, boolean> = {};
      [[pm, r[5]], [cm, r[6]]].forEach(([m, hv]) => {
        const days: Record<number, HaccpDay> = {};
        pairsOf(hv).forEach(([k, v]) => { if (k === "sign") signed[m as string] = !!parse(v); else { const d = parse<HaccpDay>(v); if (d) days[Number(k)] = d; } });
        haccp[m as string] = days;
      });
      const store = storeTodos({ today, manager: true, months, haccpCfg: cfg, haccp, haccpSigned: signed });
      // 前月の経理
      const a = accRowsOf(s, months[pm]);
      const acc = months[pm] ? {
        month: pm, monthly: a.rows.filter(pendingMonthly).length, credit: a.credit.filter(pendingCredit).length, cash: a.cash.filter(pendingCash).length,
        creditDiff: a.credit.filter((x) => creditState(x) === "差異あり").length, cashDiff: a.cash.filter((x) => cashState(x) === "差異あり").length,
      } : undefined;
      // 送金金額（日計表と同じ計算）と入金チェック
      const stateOf = (m: string) => { const S = { ...initialState(), ...(set ?? {}), month: m, data: { [m]: months[m] } } as State; ensureMonth(S, m); return S; };
      const remit = [[pm, r[7]], [cm, r[8]]].filter(([m]) => months[m as string]).map(([m, hv]) => {
        const mo = m as string, S = stateOf(mo), n = new Date(+mo.slice(0, 4), +mo.slice(5), 0).getDate();
        const days: (number | null)[] = Array(n).fill(null);
        calc(S).rows.forEach((x: { d: number; cash: number; out: number; remit: number; cl: boolean }) => { if (x.d >= 1 && x.d <= n && !x.cl && (x.cash || x.out)) days[x.d - 1] = x.remit; });
        const dep: Record<number, { ok?: true; r?: number; a?: number }> = {};
        pairsOf(hv).forEach(([k, v]) => { const d = parse<{ ok?: true; r?: number; a?: number }>(v); if (d) dep[Number(k)] = d; });
        return { month: mo, days, dep };
      });
      // 前月の原価率・人件費率（会社設定・社員給与ページの給与で計算）
      const kp = months[pm] ? storeKpi(applyExt(stateOf(pm), ext)) : null;
      const kpi = kp ? { month: pm, sales: kp.sales, foodRate: kp.foodRate, foodT: kp.foodT, laborRate: kp.laborRate, laborT: kp.laborT } : undefined;
      const items: HqItem[] = hqItems({ id: s.id, today, store, acc, remit, kpi });
      return { id: s.id, name: s.name, items };
    });
    return json({ today, stores: out });
  } catch { return json({ error: "redis_error" }, 502); }
}
