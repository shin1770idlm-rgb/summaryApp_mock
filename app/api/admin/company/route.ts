import { checkCompany } from "@/lib/company";
import { COMPANY, readCompany } from "@/lib/server/company";
import { configError } from "@/lib/server/guard";
import { auditReq } from "@/lib/server/audit";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 会社設定（本部のみ） */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try { return json({ company: await readCompany() }); } catch { return json({ error: "redis_error" }, 502); }
}

/** 会社設定の保存（本部のみ）。全店舗の日計表・シフト表の計算に使われる */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const r = checkCompany(await readJson(req));
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try { await redis(["SET", COMPANY, JSON.stringify(r.value)]); await auditReq(req, "会社設定を変更"); return json({ ok: true, company: r.value }); }
  catch { return json({ error: "redis_error" }, 502); }
}
