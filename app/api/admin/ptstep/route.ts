import { PT_STEPS, PT_STEP_DEFAULT, ptStepOf } from "@/lib/logic";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// 版（rev）が合っているときだけ書き込む（日計表の保存と同じ。同時に開いている画面の保存を上書きしない）
const CAS = `
local rev = tonumber(redis.call('GET', KEYS[2]) or '0')
if rev ~= tonumber(ARGV[1]) then return {0, rev} end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('SET', KEYS[2], rev + 1)
return {1, rev + 1}
`;

/** 店舗の設定から、時給を加算する単位（分）を読む。設定がまだない店舗は null */
const stepOf = (raw: string | null): number | null => {
  if (!raw) return null;
  try { return ptStepOf(JSON.parse(raw) ?? {}); } catch { return null; }
};

/** 全店舗の、アルバイトの時給を加算する単位（本部のみ）：{ stores: { 店舗ID: 分 | null（日計表をまだ開いていない） }, steps, def } */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try {
    const stores = await listStores();
    const raws = stores.length ? ((await pipeline(stores.map((s) => ["GET", dataBase(s.id) + "d:settings"]))) as (string | null)[]) : [];
    return json({ stores: Object.fromEntries(stores.map((s, i) => [s.id, stepOf(raws[i])])), steps: PT_STEPS, def: PT_STEP_DEFAULT });
  } catch { return json({ error: "redis_error" }, 502); }
}

/**
 * アルバイトの時給を加算する単位の変更（本部のみ）：{ store, step: 1 | 5 | 10 | 15 | 30 | 60 }
 * 店舗の設定（日計表と同じ保存場所）の ptStep だけを書き換える。その店舗の全部の月（日計表のアルバイト人件費・FL・アルバイト給与）に効く
 */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const store = typeof b?.store === "string" ? b.store : "", step = Number(b?.step);
  if (!(PT_STEPS as readonly number[]).includes(step)) return json({ error: "bad_step" }, 400);
  try {
    const st = (await listStores()).find((s) => s.id === store);
    if (!st) return json({ error: "not_found" }, 404);
    const P = dataBase(store), dk = P + "d:settings", rk = P + "r:settings";
    for (let tries = 0; tries < 4; tries++) {
      const [raw, rv] = (await pipeline([["GET", dk], ["GET", rk]])) as [string | null, string | null];
      if (!raw) return json({ error: "no_settings" }, 409); // 店舗の設定がまだない（日計表を一度も開いていない）
      const set = JSON.parse(raw);
      const before = ptStepOf(set);
      if (before === step && (set.ptStep !== undefined || step === PT_STEP_DEFAULT)) return json({ ok: true, step });
      if (step === PT_STEP_DEFAULT) delete set.ptStep; else set.ptStep = step;
      const [r] = (await redis(["EVAL", CAS, 2, dk, rk, Number(rv ?? 0), JSON.stringify(set)])) as [number, number];
      if (r !== 1) continue; // ほかの保存と重なったら、読み直してもう一度
      await auditReq(req, "アルバイトの時給の計算単位を変更", `${st.name}：${before}分ごと → ${step}分ごと`, store);
      return json({ ok: true, step });
    }
    return json({ error: "conflict" }, 409);
  } catch { return json({ error: "redis_error" }, 502); }
}
