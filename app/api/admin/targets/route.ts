import { checkTargets } from "@/lib/targets";
import { auditReq, auditView } from "@/lib/server/audit";
import { later } from "@/lib/server/later";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";
import { readTargets } from "@/lib/server/targets";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
// 版（rev）が合っているときだけ書き込む（日計表の保存と同じ。同時に開いている画面の保存を上書きしない）
const CAS = `
local rev = tonumber(redis.call('GET', KEYS[2]) or '0')
if rev ~= tonumber(ARGV[1]) then return {0, rev} end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('SET', KEYS[2], rev + 1)
return {1, rev + 1}
`;

/** 目標設定（本部のみ）：?month=YYYY-MM → 店舗ごとの 昨年同月・前月・昨年の前月 の実績と、今の目標 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
  try {
    const stores = await readTargets(await listStores(), month);
    later(() => auditView(req, "目標設定", month)); // 記録は返したあとで（待たせない）
    return json({ month, stores });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}

/**
 * 目標の保存（本部のみ）：{ month, targets: { 店舗ID: { s, c, u } } }
 * 各店舗の設定の「月ごとの目標」（mt）のその月だけを書き換える。日計表・シフト表の目標にそのまま使われる
 */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  let b: { month?: unknown; targets?: unknown };
  try { b = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const month = String(b.month ?? "");
  if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
  try {
    const stores = await listStores();
    const tg = checkTargets(b.targets, new Set(stores.map((s) => s.id)));
    if (!tg) return json({ error: "bad_targets" }, 400);
    const saved: string[] = [], failed: string[] = [];
    for (const [id, t] of Object.entries(tg)) {
      const P = dataBase(id), dk = P + "d:settings", rk = P + "r:settings";
      let ok = false;
      for (let tries = 0; tries < 4 && !ok; tries++) {
        const [raw, rv] = (await pipeline([["GET", dk], ["GET", rk]])) as [string | null, string | null];
        if (!raw) break; // 店舗の設定がまだない（日計表を一度も開いていない）
        const set = JSON.parse(raw);
        set.mt = { ...(set.mt ?? {}), [month]: t };
        const [r] = (await redis(["EVAL", CAS, 2, dk, rk, Number(rv ?? 0), JSON.stringify(set)])) as [number, number];
        ok = r === 1;
      }
      (ok ? saved : failed).push(id);
    }
    const nm = (id: string) => stores.find((s) => s.id === id)?.name ?? id;
    if (saved.length) await auditReq(req, "目標の設定", `${month}：${saved.map((id) => `${nm(id)}（売上 ${tg[id].s.toLocaleString("ja-JP")}円・来客 ${tg[id].c}人・客単価 ${tg[id].u.toLocaleString("ja-JP")}円）`).join("、")}`);
    return json({ ok: failed.length === 0, saved, failed });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
