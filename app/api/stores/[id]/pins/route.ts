import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { hashPassword } from "@/lib/server/password";
import { PIN_RE, memberKeys, pinKey } from "@/lib/server/pins";
import { redis } from "@/lib/server/redis";
import { canManage, storeRole } from "@/lib/server/session";
import { dataBase, getStore } from "@/lib/server/stores";
import { auditReq } from "@/lib/server/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };
/** 店長・本部だけ通す。通すときは、データの接頭辞を返す */
async function guard(req: Request, ctx: Ctx): Promise<Response | string> {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  const role = (await storeRole(req, id));
  if (!role) return json({ error: "unauthorized" }, 401);
  if (!canManage(role)) return json({ error: "forbidden" }, 403);
  try { if (!(await getStore(id))) return json({ error: "unauthorized" }, 401); } catch { return json({ error: "redis_error" }, 502); }
  return dataBase(id);
}

/** 暗証番号を設定しているスタッフのキーの一覧（暗証番号そのものは返さない） */
export async function GET(req: Request, ctx: Ctx) {
  const P = await guard(req, ctx);
  if (typeof P !== "string") return P;
  try { const keys = (await redis(["HKEYS", pinKey(P)])) as string[] | null; return json({ set: keys ?? [] }); }
  catch { return json({ error: "redis_error" }, 502); }
}

/** スタッフの暗証番号を設定する（{ staffKey, pin }。pin が空なら解除） */
export async function PUT(req: Request, ctx: Ctx) {
  const P = await guard(req, ctx);
  if (typeof P !== "string") return P;
  const b = await readJson(req);
  const staffKey = typeof b?.staffKey === "string" ? b.staffKey : "", pin = typeof b?.pin === "string" ? b.pin : "";
  if (!/^[sp]\d{1,9}$/.test(staffKey) || (pin !== "" && !PIN_RE.test(pin))) return json({ error: "bad_request" }, 400);
  try {
    if (!(await memberKeys(P)).has(staffKey)) return json({ error: "no_staff" }, 400);
    await redis(pin === "" ? ["HDEL", pinKey(P), staffKey] : ["HSET", pinKey(P), staffKey, hashPassword(pin)]);
    const { id } = await ctx.params;
    await auditReq(req, pin === "" ? "シフト希望の暗証番号を解除" : "シフト希望の暗証番号を設定", staffKey, id);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}
