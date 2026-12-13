import { State, calc, ensureMonth, initialState } from "@/lib/logic";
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
 * days[i] は i+1 日の送金金額。現金売上も現金経費も入っていない日は null。closed[i] は店休日
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
  const [y, m] = month.split("-").map(Number), n = new Date(y, m, 0).getDate();
  try {
    const stores = await listStores();
    const res = stores.length ? await pipeline(stores.flatMap((s) => [["GET", dataBase(s.id) + "d:settings"], ["GET", dataBase(s.id) + "d:month:" + month]])) : [];
    const out = stores.map((s, i) => {
      const set = res[i * 2] as string | null, cur = res[i * 2 + 1] as string | null;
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
      return { id: s.id, name: s.name, has: !!cur, days, closed };
    });
    return json({ month, n, stores: out });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
