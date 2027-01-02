import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";
import { DAY_STARTS, DAY_START_DEFAULT, dayStartOf, normExec, type ExecPay } from "@/lib/logic";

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

/** 売上の入力タイプ：half＝前半・後半に分けて入力、day＝1日合計で入力。none＝その店舗の設定がまだない（日計表を一度も開いていない） */
type SalesInput = "half" | "day" | "none";
const salesInputOf = (raw: string | null): SalesInput => {
  if (!raw) return "none";
  try { return JSON.parse(raw)?.salesInput === "day" ? "day" : "half"; } catch { return "none"; }
};

/** 営業日の切り替え時刻（0〜11時）。設定がまだない店舗は null */
const dayStartRaw = (raw: string | null): number | null => { if (!raw) return null; try { return dayStartOf(JSON.parse(raw) ?? {}); } catch { return null; } };

/** 役員報酬（月額）の履歴。設定がまだない店舗は null */
const execRaw = (raw: string | null): ExecPay[] | null => { if (!raw) return null; try { return normExec(JSON.parse(raw)?.exec ?? []) ?? []; } catch { return null; } };
const yen = (v: number) => v.toLocaleString("ja-JP") + "円";
const execText = (L: ExecPay[]) => (L.length ? L.map((e) => `${+e.from.slice(0, 4)}年${+e.from.slice(5)}月から${yen(e.v)}`).join("・") : "なし");

/** 全店舗の売上の入力タイプと営業日の切り替え時刻・役員報酬（本部のみ）：{ stores: { 店舗ID: "half" | "day" | "none" }, dayStart: { 店舗ID: 時 | null } } */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try {
    const stores = await listStores();
    const raws = stores.length ? ((await pipeline(stores.map((s) => ["GET", dataBase(s.id) + "d:settings"]))) as (string | null)[]) : [];
    return json({ stores: Object.fromEntries(stores.map((s, i) => [s.id, salesInputOf(raws[i])])), dayStart: Object.fromEntries(stores.map((s, i) => [s.id, dayStartRaw(raws[i])])), exec: Object.fromEntries(stores.map((s, i) => [s.id, execRaw(raws[i])])) });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}

/**
 * 売上の入力タイプの変更（本部のみ）：{ store, mode: "half" | "day" }
 * 営業日の切り替え時刻の変更（本部のみ）：{ store, dayStart: 0〜11 }（営業実績入力の「今日」と、今日やることの日計表の数え方に効く）
 * 役員報酬の変更（本部のみ）：{ store, exec: [{ from: "YYYY-MM", v: 円 }…] }（履歴をまるごと置き換える。空なら消す。利益の計算だけに使う）
 * 店舗の設定（日計表と同じ保存場所）の salesInput・dayStart・exec だけを書き換える。その店舗の全部の月に効く
 */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const store = typeof b?.store === "string" ? b.store : "", mode = b?.mode, hasDs = b?.dayStart !== undefined, ds = Number(b?.dayStart);
  const hasEx = b?.exec !== undefined, ex = hasEx ? normExec(b.exec) : null;
  if (hasEx) { if (!ex) return json({ error: "bad_exec" }, 400); }
  else if (hasDs ? !(DAY_STARTS as readonly number[]).includes(ds) : mode !== "half" && mode !== "day") return json({ error: hasDs ? "bad_day_start" : "bad_mode" }, 400);
  try {
    const st = (await listStores()).find((s) => s.id === store);
    if (!st) return json({ error: "not_found" }, 404);
    const P = dataBase(store), dk = P + "d:settings", rk = P + "r:settings";
    for (let tries = 0; tries < 4; tries++) {
      const [raw, rv] = (await pipeline([["GET", dk], ["GET", rk]])) as [string | null, string | null];
      if (!raw) return json({ error: "no_settings" }, 409); // 店舗の設定がまだない（日計表を一度も開いていない）
      const set = JSON.parse(raw);
      const before = dayStartOf(set);
      if (hasEx) {
        const old = normExec(set.exec ?? []) ?? [];
        if (JSON.stringify(old) === JSON.stringify(ex)) return json({ ok: true, exec: ex });
        if (ex!.length) set.exec = ex; else delete set.exec;
        const [r] = (await redis(["EVAL", CAS, 2, dk, rk, Number(rv ?? 0), JSON.stringify(set)])) as [number, number];
        if (r !== 1) continue;
        await auditReq(req, "役員報酬を変更", `${st.name}：${execText(old)} → ${execText(ex!)}`, store);
        return json({ ok: true, exec: ex });
      }
      if (hasDs) {
        if (before === ds && (set.dayStart !== undefined || ds === DAY_START_DEFAULT)) return json({ ok: true, dayStart: ds });
        if (ds === DAY_START_DEFAULT) delete set.dayStart; else set.dayStart = ds;
      } else {
        if ((set.salesInput === "day" ? "day" : "half") === mode) return json({ ok: true, mode });
        if (mode === "day") set.salesInput = "day"; else delete set.salesInput;
      }
      const [r] = (await redis(["EVAL", CAS, 2, dk, rk, Number(rv ?? 0), JSON.stringify(set)])) as [number, number];
      if (r !== 1) continue; // ほかの保存と重なったら、読み直してもう一度
      if (hasDs) {
        await auditReq(req, "営業日の切り替え時刻を変更", `${st.name}：${before}時 → ${ds}時`, store);
        return json({ ok: true, dayStart: ds });
      }
      await auditReq(req, "売上の入力タイプを変更", `${st.name}：${mode === "day" ? "1日合計" : "前半・後半"}`, store);
      return json({ ok: true, mode });
    }
    return json({ error: "conflict" }, 409);
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
