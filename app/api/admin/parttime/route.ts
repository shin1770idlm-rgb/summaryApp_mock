import { applyExt } from "@/lib/company";
import { State, calc, ensureMonth, initialState, ptStepOf, wageAt } from "@/lib/logic";
import { yearMonths } from "@/lib/accounting";
import { PT_CHK_KEY, type PtChk, type PtData, type PtRow, type PtStore } from "@/lib/parttime";
import { auditReq } from "@/lib/server/audit";
import { later } from "@/lib/server/later";
import { readExt } from "@/lib/server/company";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * アルバイト給与の年間一覧（本部のみ）：?start=YYYY-MM から12か月、店舗ごと・アルバイトごとの各月の給与と年間合計。
 * 給与は日計表の「アルバイト勤怠」から、日計表のアルバイト人件費と同じ計算（店舗ごとに決めた分ごとに時給を加算・22時以降1.25倍・休憩を引く）で出す。
 * アルバイトは店舗の設定のアルバイト（今の一覧）。時給は今の時給で計算する（日計表と同じ）
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const start = new URL(req.url).searchParams.get("start") ?? "";
  if (!MONTH.test(start)) return json({ error: "bad_month" }, 400);
  const months = yearMonths(start);
  try {
    const stores = await listStores();
    const units = ["settings", ...months.map((m) => "month:" + m)];
    const [res, ext, chkRaw] = await Promise.all([
      stores.length ? pipeline(stores.flatMap((s) => units.map((u) => ["GET", dataBase(s.id) + "d:" + u]))) as Promise<(string | null)[]> : Promise.resolve([] as (string | null)[]),
      readExt(true),
      pipeline(months.map((m) => ["HGETALL", PT_CHK_KEY(m)])) as Promise<(string[] | Record<string, string> | null)[]>,
    ]);
    // 経理の確認（月ごと。「店舗ID:アルバイトID」→ 確認したときの値）
    const chk = chkRaw.map((h) => {
      const o: Record<string, PtChk> = {};
      const ent: [string, string][] = Array.isArray(h) ? Array.from({ length: Math.floor(h.length / 2) }, (_, i) => [h[i * 2], h[i * 2 + 1]]) : Object.entries(h ?? {});
      for (const [k, v] of ent) { try { o[k] = JSON.parse(v) as PtChk; } catch { /* 読めない値は無視 */ } }
      return o;
    });
    const out: PtStore[] = stores.map((s, si) => {
      const raw = (j: number) => res[si * units.length + j];
      const set = raw(0) ? JSON.parse(raw(0)!) : null;
      const base = { ...initialState(), ...(set ?? {}) } as State;
      const parts = base.parts ?? [];
      const rows: PtRow[] = parts.map((p) => ({ pid: p.id, name: p.n || `アルバイト${p.id}`, wage: p.w || 0, wages: months.map((m) => wageAt(p, m)), cells: Array(12).fill(null), total: 0, hours: 0, night: 0 }));
      const has = months.map((_, mi) => !!raw(mi + 1));
      months.forEach((m, mi) => {
        const r = raw(mi + 1);
        if (!r) return;
        const S0 = { ...base, month: m, data: { [m]: JSON.parse(r) } } as State;
        ensureMonth(S0, m);
        const c = calc(applyExt(S0, ext));
        rows.forEach((row) => {
          const q = c.pt[row.pid];
          if (!q || !(q.h > 0 || q.cost > 0)) return;
          const pay = Math.round(q.cost);
          const k = chk[mi][`${s.id}:${row.pid}`];
          row.cells[mi] = { h: Math.round(q.h * 100) / 100, hb: Math.round((q.hb ?? 0) * 100) / 100, pay, ...(k ? { chk: k } : {}) };
          row.total += pay; row.hours += q.h; row.night += q.hb ?? 0;
        });
      });
      rows.forEach((r) => { r.hours = Math.round(r.hours * 100) / 100; r.night = Math.round(r.night * 100) / 100; });
      const monthTotal = months.map((_, mi) => rows.reduce((q, r) => q + (r.cells[mi]?.pay ?? 0), 0));
      return { id: s.id, name: s.name, hidden: !!s.hidden, rows, monthTotal, total: monthTotal.reduce((a, b) => a + b, 0), months: has, step: ptStepOf(base) };
    });
    later(() => auditReq(req, "アルバイト給与（年間）を閲覧", `${months[0]}〜${months[11]}`)); // 記録は返したあとで（待たせない）
    const data: PtData = { start, months, stores: out, total: out.reduce((q, s) => q + s.total, 0) };
    return json(data);
  } catch { return json({ error: "redis_error" }, 502); }
}
