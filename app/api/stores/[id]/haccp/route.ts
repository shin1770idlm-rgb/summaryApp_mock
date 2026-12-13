import { DEFAULT_CFG, HaccpCfg, HaccpDay, HaccpSign, checkCfg, checkDay } from "@/lib/haccp";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { Role, canManage, storeRole } from "@/lib/server/session";
import { dataBase, getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
// 保存先：設定は "haccp:cfg"、記録は月ごとのハッシュ "haccp:YYYY-MM"（日 → 1日分の記録、"sign" → 責任者の確認）。日計表の保存とは別
const cfgKey = (P: string) => P + "haccp:cfg";
const monKey = (P: string, m: string) => P + "haccp:" + m;
const daysIn = (m: string) => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo, 0).getDate(); };

/** この店舗にログインしていれば（スタッフも）通す */
async function guard(req: Request, ctx: Ctx): Promise<Response | { P: string; role: Role; id: string; name: string }> {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  const role = await storeRole(req, id);
  if (!role) return json({ error: "unauthorized" }, 401);
  try {
    const st = await getStore(id);
    if (!st) return json({ error: "unauthorized" }, 401);
    return { P: dataBase(id), role, id, name: st.name };
  } catch { return json({ error: "redis_error" }, 502); }
}
const parse = <T,>(v: unknown): T | null => { try { return v ? (JSON.parse(String(v)) as T) : null; } catch { return null; } };

/** HACCPの記録：?month=YYYY-MM → 設定・その月の記録・責任者の確認 */
export async function GET(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g instanceof Response) return g;
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
  try {
    const [rc, rm] = await pipeline([["GET", cfgKey(g.P)], ["HGETALL", monKey(g.P, month)]]);
    const cfg = parse<HaccpCfg>(rc) ?? DEFAULT_CFG;
    const pairs: [string, unknown][] = Array.isArray(rm) ? rm.flatMap((x, k) => (k % 2 === 0 ? [[String(x), rm[k + 1]] as [string, unknown]] : [])) : Object.entries((rm ?? {}) as Record<string, unknown>);
    const days: Record<number, HaccpDay> = {};
    let sign: HaccpSign | null = null;
    pairs.forEach(([k, v]) => { if (k === "sign") sign = parse<HaccpSign>(v); else { const d = parse<HaccpDay>(v); if (d) days[Number(k)] = d; } });
    return json({ month, cfg, days, sign, canManage: canManage(g.role) });
  } catch { return json({ error: "redis_error" }, 502); }
}

/**
 * 保存：
 * - { kind: "day", month, day, rec }：1日分の記録（スタッフも可）。月末の責任者の確認がある月は、店長・本部だけが直せる
 * - { kind: "sign", month, by, note } / { kind: "unsign", month }：責任者の確認（店長・本部）
 * - { kind: "cfg", cfg }：確認項目・冷蔵冷凍庫・温度の記録回数（店長・本部）
 */
export async function PUT(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g instanceof Response) return g;
  const b = await readJson(req);
  const kind = b?.kind;
  try {
    if (kind === "cfg") {
      if (!canManage(g.role)) return json({ error: "forbidden" }, 403);
      const cfg = checkCfg(b?.cfg);
      if (!cfg) return json({ error: "bad_cfg" }, 400);
      await redis(["SET", cfgKey(g.P), JSON.stringify(cfg)]);
      await auditReq(req, "HACCPの設定", `${g.name}：確認項目 ${cfg.items.length}・冷蔵冷凍庫 ${cfg.fridges.length}・温度 1日${cfg.times}回`, g.id);
      return json({ ok: true, cfg });
    }
    const month = String(b?.month ?? "");
    if (!MONTH.test(month)) return json({ error: "bad_month" }, 400);
    const K = monKey(g.P, month);
    if (kind === "day") {
      const day = Number(b?.day);
      if (!Number.isInteger(day) || day < 1 || day > daysIn(month)) return json({ error: "bad_day" }, 400);
      const rec = checkDay(b?.rec);
      if (!rec) return json({ error: "bad_rec" }, 400);
      if (!canManage(g.role) && (await redis(["HEXISTS", K, "sign"]))) return json({ error: "signed" }, 409);
      const v: HaccpDay = { ...rec, at: new Date().toISOString() };
      await redis(["HSET", K, String(day), JSON.stringify(v)]);
      return json({ ok: true, rec: v });
    }
    if (kind === "sign" || kind === "unsign") {
      if (!canManage(g.role)) return json({ error: "forbidden" }, 403);
      if (kind === "unsign") { await redis(["HDEL", K, "sign"]); await auditReq(req, "HACCPの責任者確認の取り消し", `${g.name} ${month}`, g.id); return json({ ok: true, sign: null }); }
      const by = typeof b?.by === "string" ? b.by.trim().slice(0, 20) : "", note = typeof b?.note === "string" ? b.note.trim().slice(0, 300) : "";
      if (!by) return json({ error: "no_name" }, 400);
      const sign: HaccpSign = { by, at: new Date().toISOString(), ...(note ? { note } : {}) };
      await redis(["HSET", K, "sign", JSON.stringify(sign)]);
      await auditReq(req, "HACCPの責任者確認", `${g.name} ${month}：${by}`, g.id);
      return json({ ok: true, sign });
    }
    return json({ error: "bad_request" }, 400);
  } catch { return json({ error: "redis_error" }, 502); }
}
