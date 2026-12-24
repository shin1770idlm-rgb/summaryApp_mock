import { State, calc, ensureMonth, initialState } from "@/lib/logic";
import { Dep, checkDepItems } from "@/lib/remit";
import { auditReq, auditView } from "@/lib/server/audit";
import { later } from "@/lib/server/later";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * 送金一覧（本部のみ）：?month=YYYY-MM → 全店舗の、日ごとの送金金額（＝現金売上(税込) − 現金経費計。日計表と同じ計算）。
 * days[i] は i+1 日の送金金額。現金売上も現金経費も入っていない日は null。closed[i] は店休日。
 * dep：入金チェック（日 → { ok, r } 一致を確認 / { a } 実際の入金金額）。店舗ごとの "dep:YYYY-MM" のハッシュに持つ（日計表の保存とは別）
 */
const depKey = (id: string, month: string) => dataBase(id) + "dep:" + month;
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
  const [y, m] = month.split("-").map(Number), n = new Date(y, m, 0).getDate();
  try {
    const stores = await listStores();
    const res = stores.length ? await pipeline(stores.flatMap((s) => [["GET", dataBase(s.id) + "d:settings"], ["GET", dataBase(s.id) + "d:month:" + month], ["HGETALL", depKey(s.id, month)]])) : [];
    const out = stores.map((s, i) => {
      const set = res[i * 3] as string | null, cur = res[i * 3 + 1] as string | null;
      const hv = res[i * 3 + 2], dep: Record<number, Dep> = {};
      // HGETALL は [field, value, …] の並び（オブジェクトで返る場合にも対応）
      const pairs: [string, unknown][] = Array.isArray(hv) ? hv.flatMap((x, k) => (k % 2 === 0 ? [[String(x), hv[k + 1]] as [string, unknown]] : [])) : Object.entries((hv ?? {}) as Record<string, unknown>);
      pairs.forEach(([k, v]) => { try { dep[Number(k)] = JSON.parse(String(v)); } catch { /* 壊れた値は無視 */ } });
      const days: (number | null)[] = Array(n).fill(null), closed: boolean[] = Array(n).fill(false);
      if (cur) {
        const S = { ...initialState(), ...(set ? JSON.parse(set) : {}), month, data: { [month]: JSON.parse(cur) } } as State;
        ensureMonth(S, month);
        calc(S).rows.forEach((r) => {
          if (r.d < 1 || r.d > n) return;
          closed[r.d - 1] = !!r.cl;
          if (r.cash || r.out) days[r.d - 1] = r.remit;
        });
      }
      return { id: s.id, name: s.name, has: !!cur, days, closed, dep };
    });
    later(() => auditView(req, "送金一覧", month)); // 記録は返したあとで（待たせない）
    return json({ month, n, stores: out });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}

/**
 * 入金チェックの保存（本部のみ）：{ month, items: [{ store, day, v: { ok: true, r } | { a } | null }] }
 * v=null で取り消し。まとめて保存できる（「この日を全店舗一致」など）
 */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  let b: { month?: unknown; items?: unknown };
  try { b = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const month = String(b.month ?? "");
  if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
  const [y, m] = month.split("-").map(Number), n = new Date(y, m, 0).getDate();
  try {
    const stores = await listStores();
    const items = checkDepItems(b.items, new Set(stores.map((s) => s.id)), n);
    if (!items) return json({ error: "bad_items" }, 400);
    await pipeline(items.map((it) => (it.v ? ["HSET", depKey(it.store, month), String(it.day), JSON.stringify(it.v)] : ["HDEL", depKey(it.store, month), String(it.day)])));
    const nm = (id: string) => stores.find((s) => s.id === id)?.name ?? id;
    const desc = items.slice(0, 20).map((it) => `${nm(it.store)} ${m}/${it.day}：${it.v === null ? "取り消し" : it.v.a !== undefined ? `入金 ${it.v.a.toLocaleString("ja-JP")}円` : "一致"}`).join("、");
    await auditReq(req, "送金の入金チェック", `${desc}${items.length > 20 ? ` ほか${items.length - 20}件` : ""}`);
    return json({ ok: true });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
