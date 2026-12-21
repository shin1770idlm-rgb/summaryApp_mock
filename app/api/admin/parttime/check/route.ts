import { PT_CHK_KEY, type PtChk } from "@/lib/parttime";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const n = (v: unknown, max: number) => { const x = Number(v); return Number.isFinite(x) && x >= 0 && x <= max ? x : null; };

/**
 * アルバイト給与の経理の確認（本部のみ）。
 * PUT { store, month, on: true, items: [{ pid, pay, h, hb }] } で確認済みにする（確認したときの給与・総時間・深夜時間を残す）。
 * PUT { store, month, on: false, items: [{ pid }] } で確認を外す
 */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = (await readJson(req)) as { store?: unknown; month?: unknown; on?: unknown; items?: unknown } | null;
  const store = typeof b?.store === "string" ? b.store : "", month = typeof b?.month === "string" ? b.month : "";
  if (!MONTH.test(month) || !Array.isArray(b?.items) || b.items.length === 0 || b.items.length > 200) return json({ error: "bad_request" }, 400);
  const on = b.on === true, at = Date.now();
  const items: { pid: number; v?: PtChk }[] = [];
  for (const it of b.items as Record<string, unknown>[]) {
    const pid = Number(it?.pid);
    if (!Number.isInteger(pid) || pid < 1 || pid > 100000) return json({ error: "bad_request" }, 400);
    if (!on) { items.push({ pid }); continue; }
    const pay = n(it.pay, 1e9), h = n(it.h, 1000), hb = n(it.hb, 1000);
    if (pay === null || h === null || hb === null) return json({ error: "bad_request" }, 400);
    items.push({ pid, v: { pay: Math.round(pay), h, hb, at } });
  }
  try {
    const st = await getStore(store);
    if (!st) return json({ error: "not_found" }, 404);
    const key = PT_CHK_KEY(month);
    await pipeline(on
      ? [["HSET", key, ...items.flatMap((x) => [`${store}:${x.pid}`, JSON.stringify(x.v)])]]
      : items.map((x) => ["HDEL", key, `${store}:${x.pid}`]));
    await auditReq(req, on ? "アルバイト給与を確認済みに" : "アルバイト給与の確認を外す", `${st.name} ${month} ${items.length}人`);
    return json({ ok: true, at });
  } catch { return json({ error: "redis_error" }, 502); }
}
