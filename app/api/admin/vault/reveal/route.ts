import { auditReq } from "@/lib/server/audit";
import { json, readJson } from "@/lib/server/http";
import { lockedFor, lockedMsg, recordFail } from "@/lib/server/ratelimit";
import { getStore } from "@/lib/server/stores";
import { HQ, hqVaultGuard, readEntry, sidTag } from "@/lib/server/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * パスワードを1件だけ取り出す（ロック解除中の本部だけ）：{ scope: "hq" | 店舗ID, eid, purpose: "show" | "copy" }。
 * 取り出すたびに操作ログに記録する（値は記録しない）。1回のログインで15分に60回まで
 */
export async function POST(req: Request) {
  const g = await hqVaultGuard(req);
  if (g instanceof Response) return g;
  const b = await readJson(req);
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
