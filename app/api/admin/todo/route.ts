import { pendingCash, pendingCredit, pendingMonthly, accRowsOf, creditState, cashState } from "@/lib/accounting";
import { applyExt } from "@/lib/company";
import { DEFAULT_CFG, HaccpCfg, HaccpDay } from "@/lib/haccp";
import { MonthData, State, calc, ensureMonth, initialState } from "@/lib/logic";
import { storeKpi } from "@/lib/ops";
import { HQ_PERIODS, HqItem, hqItems, jstToday, monthsBack, storeTodos, todoMonths } from "@/lib/todo";
import { readExt } from "@/lib/server/company";
import { readShiftWins } from "@/lib/server/shiftwin";
import { readIngredients } from "@/lib/server/ingredients";
import { dailyVendorUsage, readVendors, syncDailyVendors } from "@/lib/server/vendors";
import { CASH_CATS } from "@/lib/accounting";
import { unregisteredVendors, vendorKey, vendorMissing, vendorPending } from "@/lib/vendors";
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
 * 本部ダッシュボードの「要対応」（本部のみ）：表示中の全店舗について、?months=1|2|3|6|12（何か月前までさかのぼるか。既定は1＝前月から）の期間の、
 * 日計表・HACCP・棚卸の遅れ、経理の未入力と差異、入金チェックの残り、次の半月のシフトの未作成、先月の責任者の確認、前月の原価率・人件費率の目標超えをまとめて返す
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const n = Number(new URL(req.url).searchParams.get("months") ?? 1);
  if (!(HQ_PERIODS as readonly number[]).includes(n)) return json({ error: "bad_months" }, 400);
  try {
    const today = jstToday(), months = monthsBack(today, n), [pm, cm, nm] = todoMonths(today);
    // 食材管理で使っているのに、業者一覧（取引先一覧）にない業者（会社全体。期間に関係なく出す）
    // 日計表に入力がある取引先は、取引先一覧に自動で追加し、経理担当者が情報を入れるまで「入力待ち」として出す
    // （何度も開く画面なので、自動の追加の確認は1分に1回まで。取引先一覧の画面では毎回確認する）
    await syncDailyVendors(undefined, { every: 60 }).catch(() => 0);
    // ここからの読み込みは、互いに関係しないので同時に読む（通信の往復を減らす）
    const [allStores, ings, vlist, usage0] = await Promise.all([listStores(), readIngredients().catch(() => []), readVendors().catch(() => []),
      dailyVendorUsage().catch(() => ({ months: [], byKey: {} as Record<string, { cat: string }[]> }))]);
    const vendors = unregisteredVendors(ings, vlist);
    // 取引先一覧で、情報が入っていない取引先（本部が入力する対象）：自動追加して入力待ちのもの＋必要な情報が足りないもの。
    // 日計表で現金経費にだけ登録のある取引先（直近3か月）は、入力待ちでなければ出さない（担当者・振込先などがいらないことが多いため）
    const usage = usage0;
    const cashKeys = new Set(CASH_CATS.map((c) => c.key));
    const cashOnly = (name: string) => { const u = usage.byKey[vendorKey(name)] ?? []; return u.length > 0 && u.every((x) => cashKeys.has(x.cat)); };
    const vendorInfo = vlist.filter((v) => vendorPending(v) || (vendorMissing(v).length > 0 && !cashOnly(v.name)))
      .map((v) => ({ id: v.id, name: v.name, src: v.auto?.src ?? "", pending: vendorPending(v), missing: vendorMissing(v) }))
      .sort((a, b) => Number(b.pending) - Number(a.pending) || a.name.localeCompare(b.name, "ja"));
    const stores = allStores.filter((s) => !s.hidden);
    if (!stores.length) return json({ today, months, stores: [], vendors, vendorInfo });
    const dm = [...months, nm]; // 日計表は期間の月と翌月（次の半月のシフト）
    const per = (id: string) => {
      const P = dataBase(id);
      return [["GET", P + "d:settings"], ["GET", P + "haccp:cfg"],
        ...dm.map((m) => ["GET", P + "d:month:" + m]), ...months.map((m) => ["HGETALL", P + "haccp:" + m]), ...months.map((m) => ["HGETALL", P + "dep:" + m])];
    };
    const N = per("x").length;
    // シフト希望の提出期間（店舗ごと。本部の全店舗設定）も同時に読む
    const [res, ext, shiftWins] = await Promise.all([pipeline(stores.flatMap((s) => per(s.id))), readExt(true, [pm]), readShiftWins(stores.map((s) => s.id))]);
    const out = stores.map((s, i) => {
      const r = res.slice(i * N, (i + 1) * N);
      const set = parse<Partial<State>>(r[0]);
      const cfg = parse<HaccpCfg>(r[1]) ?? DEFAULT_CFG;
      const data: Record<string, MonthData | null> = {};
      dm.forEach((m, k) => (data[m] = parse<MonthData>(r[2 + k])));
      const haccp: Record<string, Record<number, HaccpDay>> = {}, signed: Record<string, boolean> = {};
      months.forEach((m, k) => {
        const days: Record<number, HaccpDay> = {};
        pairsOf(r[2 + dm.length + k]).forEach(([kk, v]) => { if (kk === "sign") signed[m] = !!parse(v); else { const d = parse<HaccpDay>(v); if (d) days[Number(kk)] = d; } });
        haccp[m] = days;
      });
      // 次の半月のシフト・先月の責任者の確認・今月末のHACCP（店舗の「今日やること」と同じ判定）
      const store = storeTodos({ today, manager: true, shiftWin: shiftWins[s.id], months: { [pm]: data[pm] ?? null, [cm]: data[cm] ?? null, [nm]: data[nm] ?? null }, haccpCfg: cfg, haccp: { [pm]: haccp[pm] ?? {}, [cm]: haccp[cm] ?? {} }, haccpSigned: signed });
      // 終わった月の経理
      const acc = months.slice(0, -1).filter((m) => data[m]).map((m) => {
        const a = accRowsOf(s, data[m]);
        return { month: m, monthly: a.rows.filter(pendingMonthly).length, credit: a.credit.filter(pendingCredit).length, cash: a.cash.filter(pendingCash).length,
          creditDiff: a.credit.filter((x) => creditState(x) === "差異あり").length, cashDiff: a.cash.filter((x) => cashState(x) === "差異あり").length };
      });
      // 送金金額（日計表と同じ計算）と入金チェック
      const stateOf = (m: string) => { const S = { ...initialState(), ...(set ?? {}), month: m, data: { [m]: data[m] } } as State; ensureMonth(S, m); return S; };
      const remit = months.filter((m) => data[m]).map((m) => {
        const S = stateOf(m), nd = new Date(+m.slice(0, 4), +m.slice(5), 0).getDate();
        const days: (number | null)[] = Array(nd).fill(null);
        calc(S).rows.forEach((x: { d: number; cash: number; out: number; remit: number; cl: boolean }) => { if (x.d >= 1 && x.d <= nd && !x.cl && (x.cash || x.out)) days[x.d - 1] = x.remit; });
        const dep: Record<number, { ok?: true; r?: number; a?: number }> = {};
        pairsOf(r[2 + dm.length + months.length + months.indexOf(m)]).forEach(([kk, v]) => { const d = parse<{ ok?: true; r?: number; a?: number }>(v); if (d) dep[Number(kk)] = d; });
        return { month: m, days, dep };
      });
      // 前月の原価率・人件費率（会社設定・社員給与ページの給与で計算）
      const kp = data[pm] ? storeKpi(applyExt(stateOf(pm), ext)) : null;
      const kpi = kp ? { month: pm, sales: kp.sales, foodRate: kp.foodRate, foodT: kp.foodT, laborRate: kp.laborRate, laborT: kp.laborT } : undefined;
      const items: HqItem[] = hqItems({ id: s.id, today, months, data, store, haccpCfg: cfg, haccp, haccpSigned: signed, acc, remit, kpi });
      return { id: s.id, name: s.name, items };
    });
    return json({ today, months, stores: out, vendors, vendorInfo });
  } catch { return json({ error: "redis_error" }, 502); }
}
