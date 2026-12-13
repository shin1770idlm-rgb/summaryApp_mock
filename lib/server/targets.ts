import { State, calc, ensureMonth, initialState, targetsOf } from "@/lib/logic";
import { TgCell, TgStore, shiftMonth } from "@/lib/targets";
import { pipeline } from "./redis";
import { dataBase } from "./stores";

/** 目標設定のデータ：対象の月 month について、店舗ごとの 昨年同月・前月・昨年の前月・一昨年同月・一昨年の前月 の実績と、今の目標 */
export async function readTargets(stores: { id: string; name: string }[], month: string): Promise<TgStore[]> {
  if (!stores.length) return [];
  const ly = shiftMonth(month, -12), pm = shiftMonth(month, -1), lypm = shiftMonth(month, -13), lyly = shiftMonth(month, -24), lylypm = shiftMonth(month, -25);
  const units = ["settings", "month:" + ly, "month:" + pm, "month:" + lypm, "month:" + lyly, "month:" + lylypm];
  const res = await pipeline(stores.flatMap((s) => units.map((u) => ["GET", dataBase(s.id) + "d:" + u]))); // 売上・来客だけなので給与は読まない
  return stores.map((s, i) => {
    const get = (j: number) => { const r = res[i * units.length + j] as string | null; return r ? JSON.parse(r) : null; };
    const set = get(0), D: Record<string, unknown> = {};
    [ly, pm, lypm, lyly, lylypm].forEach((m, k) => { const v = get(1 + k); if (v) D[m] = v; });
    const base = { ...initialState(), ...(set ?? {}), data: D } as State;
    // 1か月分（昨年同月のデータがあれば、同じ日数までの昨年も出す）
    const one = (m: string): TgCell => {
      if (!D[m]) return null;
      const S = structuredClone({ ...base, month: m }) as State;
      Object.keys(S.data).forEach((k) => ensureMonth(S, k));
      S.month = m;
      const c = calc(S);
      return { sales: c.t.as, cust: c.t.ac, days: c.last, n: c.n, lySales: c.hasLy ? c.t.doneLy : 0, lyCust: c.hasLy ? c.t.doneLyc : 0 };
    };
    const T = targetsOf(base, month);
    return { id: s.id, name: s.name, ly: one(ly), pm: one(pm), lypm: one(lypm), ly2: one(lyly), ly2pm: one(lylypm), cur: { s: T.salesT, c: T.custT, u: T.unitT, set: T.set } };
  });
}
