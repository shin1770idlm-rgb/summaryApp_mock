import { auditReq } from "@/lib/server/audit";
import { json, readJson } from "@/lib/server/http";
import { lockedFor, lockedMsg, recordFail } from "@/lib/server/ratelimit";
import { getStore } from "@/lib/server/stores";
import { readCred } from "@/lib/server/storecred";
import { HQ, hqVaultGuard, readEntry, sidTag } from "@/lib/server/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * パスワードを1件だけ取り出す（ロック解除中の本部だけ）：{ scope: "hq" | 店舗ID, eid, purpose: "show" | "copy" }。
 * 店舗のログイン情報は { scope: "login", store: 店舗ID, field: "pass" | "staffPass" }。
 * 取り出すたびに操作ログに記録する（値は記録しない）。1回のログインで15分に60回まで
 */
export async function POST(req: Request) {
  const g = await hqVaultGuard(req);
  if (g instanceof Response) return g;
  const b = await readJson(req);
  if (b?.scope === "login") return revealLogin(req, g.sid, b);
  const scope = b?.scope === "hq" ? HQ : typeof b?.scope === "string" && /^[a-z0-9-]{1,40}$/.test(b.scope) ? b.scope : null;
  const eid = typeof b?.eid === "string" && /^e\d{1,9}$/.test(b.eid) ? b.eid : null;
  if (!scope || !eid) return json({ error: "not_found" }, 404);
  const why = b?.purpose === "copy" ? "コピー" : "表示";
  const limits = [{ key: `vaultreveal:${sidTag(g.sid)}`, max: 60 }];
  try {
    const wait = await lockedFor(limits);
    if (wait) return json(lockedMsg(wait), 429);
    if (scope !== HQ && !(await getStore(scope))) return json({ error: "not_found" }, 404);
    const e = await readEntry(scope, eid);
    if (!e) return json({ error: "not_found" }, 404);
    await recordFail(limits);
    await auditReq(req, `パスワード管理（本部）：パスワードを${why}`, `${scope === HQ ? "本部" : scope}：${e.service}`);
    return json({ password: e.password });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 店舗のログイン情報（店長用・スタッフ用パスワードの控え）を1つ取り出す。回数の制限と操作ログは、ほかのパスワードと同じ */
async function revealLogin(req: Request, sid: string, b: Record<string, unknown>) {
  const id = typeof b.store === "string" && /^[a-z0-9-]{1,40}$/.test(b.store) ? b.store : null;
  const field = b.field === "pass" || b.field === "staffPass" ? b.field : null;
  if (!id || !field) return json({ error: "not_found" }, 404);
  const why = b.purpose === "copy" ? "コピー" : "表示";
  const limits = [{ key: `vaultreveal:${sidTag(sid)}`, max: 60 }];
  try {
    const wait = await lockedFor(limits);
    if (wait) return json(lockedMsg(wait), 429);
    if (!(await getStore(id))) return json({ error: "not_found" }, 404);
    const c = await readCred(id), pw = c?.[field];
    if (!pw) return json({ error: "not_found" }, 404);
    await recordFail(limits);
    await auditReq(req, `パスワード管理（本部）：店舗のログイン情報を${why}`, `${id}：${field === "pass" ? "店長用" : "スタッフ用"}パスワード`);
    return json({ password: pw });
  } catch { return json({ error: "redis_error" }, 502); }
}
