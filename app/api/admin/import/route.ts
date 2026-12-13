import { emptyMonth } from "@/lib/logic";
import { checkImportDays, hasSales, mergeDay } from "@/lib/registerCsv";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { ID_RE, dataBase, getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_BYTES = 900_000;
// 版（rev）が合っているときだけ書き込む（日計表の保存と同じ。同時に開いている画面の保存を上書きしない）
const CAS = `
local rev = tonumber(redis.call('GET', KEYS[2]) or '0')
if rev ~= tonumber(ARGV[1]) then return {0, rev} end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('SET', KEYS[2], rev + 1)
return {1, rev + 1}
`;
const daysIn = (m: string) => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo, 0).getDate(); };

/** 取り込み前の確認（本部のみ）：?store&month → その月の日計表で、売上・来客の入力がすでにある日 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const q = new URL(req.url).searchParams, store = q.get("store") ?? "", month = q.get("month") ?? "";
  if (!ID_RE.test(store) || !MONTH.test(month)) return json({ error: "bad_request" }, 400);
  try {
    if (!(await getStore(store))) return json({ error: "not_found" }, 404);
    const raw = (await redis(["GET", dataBase(store) + "d:month:" + month])) as string | null;
    const days = raw ? (JSON.parse(raw).days ?? {}) : {};
    return json({ filled: Object.keys(days).map(Number).filter((d) => hasSales(days[d])).sort((a, b) => a - b) });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}

/**
 * 取り込み（本部のみ）：{ store, month, mode: "empty"|"overwrite", days: { 日: { c1, g1, x1, t10, t8 } } }
 * その月の日計表の、売上・来客の欄だけを入れ直す（経費・勤怠などほかの入力はそのまま）。
 * mode=empty のときは、売上・来客の入力がない日だけに入れる
 */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  let b: { store?: unknown; month?: unknown; mode?: unknown; days?: unknown };
  try { b = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const store = String(b.store ?? ""), month = String(b.month ?? ""), mode = b.mode === "overwrite" ? "overwrite" : "empty";
  if (!ID_RE.test(store) || !MONTH.test(month)) return json({ error: "bad_request" }, 400);
  const days = checkImportDays(b.days, daysIn(month));
  if (!days) return json({ error: "bad_days" }, 400);
  try {
    const st = await getStore(store);
    if (!st) return json({ error: "not_found" }, 404);
    const P = dataBase(store), dk = P + "d:month:" + month, rk = P + "r:month:" + month;
    for (let tries = 0; tries < 4; tries++) {
      const [raw, rv] = (await pipeline([["GET", dk], ["GET", rk]])) as [string | null, string | null];
      const m = raw ? JSON.parse(raw) : emptyMonth();
      m.days ??= {};
      let done = 0, skipped = 0;
      for (const [k, v] of Object.entries(days)) {
        const d = Number(k);
        if (mode === "empty" && hasSales(m.days[d])) { skipped++; continue; }
        m.days[d] = mergeDay(m.days[d], v);
        done++;
      }
      if (!done) return json({ ok: true, done, skipped });
      const text = JSON.stringify(m);
      if (text.length > MAX_BYTES) return json({ error: "too_large" }, 413);
      const [ok] = (await redis(["EVAL", CAS, 2, dk, rk, Number(rv ?? 0), text])) as [number, number];
      if (ok !== 1) continue; // ほかの保存と重なったら、読み直してもう一度
      await redis(["SADD", P + "months", month]);
      await auditReq(req, "レジCSVの取り込み", `${st.name} ${month}：${done}日分${skipped ? `（${skipped}日は入力済みのため飛ばした）` : ""}${mode === "overwrite" ? "・上書き" : ""}`, store);
      return json({ ok: true, done, skipped });
    }
    return json({ error: "conflict" }, 409);
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
