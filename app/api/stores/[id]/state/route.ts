import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline, redis } from "@/lib/server/redis";
import { Role, canManage, storeRole } from "@/lib/server/session";
import { extCmds, extFrom } from "@/lib/server/company";
import { dataBase, getStore, stripForStaff } from "@/lib/server/stores";
import { staffMonth } from "@/lib/server/staffMonth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UNIT = /^(settings|month:\d{4}-(0[1-9]|1[0-2]))$/;
const MAX_BYTES = 900_000;

// 版（rev）が合っているときだけ書き込む。確認と書き込みを1つの処理にして、同時の書き込みで上書きしないようにする
const CAS = `
local rev = tonumber(redis.call('GET', KEYS[2]) or '0')
if rev ~= tonumber(ARGV[1]) then return {0, rev} end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('SET', KEYS[2], rev + 1)
return {1, rev + 1}
`;

type Ctx = { params: Promise<{ id: string }> };

/** 設定が足り、この店舗にログインしていて、店舗が存在するときだけ通す。通すときは、データの接頭辞と役割を返す */
async function guard(req: Request, ctx: Ctx): Promise<Response | { P: string; role: Role }> {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  const role = (await storeRole(req, id));
  if (!role) return json({ error: "unauthorized" }, 401);
  try { if (!(await getStore(id))) return json({ error: "unauthorized" }, 401); } catch { return json({ error: "redis_error" }, 502); }
  return { P: dataBase(id), role };
}
/** スタッフには、給与・時給を取り除いた設定を返す */
const view = (role: Role, unit: string, v: unknown) => (unit === "settings" && !canManage(role) ? stripForStaff(v) : v);

/** 設定と月のデータ（または版だけ）を返す。?from・?to で月の範囲を絞れる */
export async function GET(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  const role = await storeRole(req, id);
  if (!role) return json({ error: "unauthorized" }, 401);
  const P = dataBase(id);
  try {
    const sp = new URL(req.url).searchParams;
    const revsOnly = sp.get("revs") === "1";
    // 読む月の範囲（?from=YYYY-MM&to=YYYY-MM）。指定がなければ全部の月。データが増えても速く読めるように、画面は必要な月だけを読む
    const ym = (v: string | null) => (v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : "");
    const from = ym(sp.get("from")), to = ym(sp.get("to"));
    // 店舗があるかの確認と、月の一覧は同時に読む（通信の往復を減らす）
    const [st, mAll] = await Promise.all([getStore(id), redis(["SMEMBERS", P + "months"]) as Promise<string[]>]);
    if (!st) return json({ error: "unauthorized" }, 401);
    const months = (mAll ?? []).filter((m) => (!from || m >= from) && (!to || m <= to)).sort();
    const units = ["settings", ...months.map((m) => "month:" + m)];
    const cmds: (string | number)[][] = units.map((u) => ["GET", P + "r:" + u]);
    if (!revsOnly) units.forEach((u) => cmds.push(["GET", P + "d:" + u]));
    // 会社設定と社員の一覧も同じ通信で読む（全体のときだけ。版の確認では読まない）
    const xc = revsOnly ? [] : extCmds(canManage(role), months), n0 = cmds.length;
    const res = await pipeline([...cmds, ...xc]);
    const revs: Record<string, number> = {};
    const data: Record<string, unknown> = {};
    units.forEach((u, i) => {
      revs[u] = Number(res[i] ?? 0);
      const raw = revsOnly ? null : (res[units.length + i] as string | null);
      if (raw) data[u] = view(role, u, JSON.parse(raw));
    });
    const ext = revsOnly ? undefined : extFrom(canManage(role), months, res.slice(n0)); // 読んだ月の、その月だけの手当の変更も
    return json({ revs, data, role, ext });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}

/** 1つの単位（設定、または1か月分）を保存する。設定（目標・給与・品目など）は本部・店長だけが保存できる */
export async function PUT(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g instanceof Response) return g;
  const { P, role } = g;
  let b: { unit?: unknown; baseRev?: unknown; value?: unknown };
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES * 2) return json({ error: "too_large" }, 413); // 読む前に、大きすぎる送信を断る
  try { b = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  if (typeof b.unit !== "string" || !UNIT.test(b.unit) || typeof b.baseRev !== "number" || !b.value || typeof b.value !== "object")
    return json({ error: "bad_request" }, 400);
  if (b.unit === "settings" && !canManage(role)) return json({ error: "forbidden" }, 403);
  let value: unknown = b.value;
  // 売上の入力タイプ（salesInput）は本部だけが「全店舗設定」で、時給の加算単位（ptStep）は本部だけが「アルバイト給与」で決める。店長が設定を保存しても、保存済みの値のままにする
  if (b.unit === "settings" && role !== "admin") {
    try {
      const curRaw = (await redis(["GET", P + "d:settings"])) as string | null;
      const cur = curRaw ? (JSON.parse(curRaw) as Record<string, unknown>) : null;
      const v = { ...(b.value as Record<string, unknown>) };
      if (cur && "salesInput" in cur) v.salesInput = cur.salesInput; else delete v.salesInput;
      if (cur && "ptStep" in cur) v.ptStep = cur.ptStep; else delete v.ptStep; // アルバイトの時給の加算単位も本部だけが決める
      if (cur && "dayStart" in cur) v.dayStart = cur.dayStart; else delete v.dayStart; // 営業日の切り替え時刻も本部だけが決める
      if (cur && "exec" in cur) v.exec = cur.exec; else delete v.exec; // 役員報酬も本部だけが決める
      value = v;
    } catch { return json({ error: "redis_error" }, 502); }
  }
  if (!canManage(role)) {
    // スタッフ：日々の入力・休業日・取引先・棚卸の数量だけを受け取り、ほかは保存済みの値のまま残す
    try {
      const curRaw = (await redis(["GET", P + "d:" + b.unit])) as string | null;
      value = staffMonth(curRaw ? JSON.parse(curRaw) : null, b.value);
    } catch { return json({ error: "redis_error" }, 502); }
    if (!value) return json({ error: "bad_request" }, 400);
  }
  const text = JSON.stringify(value);
  if (text.length > MAX_BYTES) return json({ error: "too_large" }, 413);
  try {
    const [ok, rev] = (await redis(["EVAL", CAS, 2, P + "d:" + b.unit, P + "r:" + b.unit, b.baseRev, text])) as [number, number];
    if (ok !== 1) {
      const latest = (await redis(["GET", P + "d:" + b.unit])) as string | null;
      return json({ ok: false, rev, value: latest ? view(role, b.unit, JSON.parse(latest)) : null }, 409);
    }
    if (b.unit.startsWith("month:")) await redis(["SADD", P + "months", b.unit.slice(6)]);
    return json({ ok: true, rev });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
