import { auditReq } from "@/lib/server/audit";
import { json, readJson } from "@/lib/server/http";
import { lockedFor, lockedMsg, recordFail } from "@/lib/server/ratelimit";
import { readEntry, sidTag, vaultGuard } from "@/lib/server/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string; eid: string }> };

/**
 * パスワードを1件だけ取り出す（表示・コピー用。ロック解除中の店長・本部）。
 * 取り出すたびに操作ログに記録する（値は記録しない）。大量に取り出せないよう、1回のログインで15分に60回まで
 */
export async function POST(req: Request, { params }: Ctx) {
  const g = await vaultGuard(req, params);
  if (g instanceof Response) return g;
  const { eid } = await params;
  if (!/^e\d{1,9}$/.test(eid)) return json({ error: "not_found" }, 404);
  const b = await readJson(req);
  const why = b?.purpose === "copy" ? "コピー" : "表示";
  const limits = [{ key: `vaultreveal:${sidTag(g.sid)}`, max: 60 }];
  try {
    const wait = await lockedFor(limits);
    if (wait) return json(lockedMsg(wait), 429);
    const e = await readEntry(g.id, eid);
    if (!e) return json({ error: "not_found" }, 404);
    await recordFail(limits); // 回数を数える（失敗ではないが同じ仕組みを使う）
    await auditReq(req, `パスワード管理：パスワードを${why}`, e.service, g.id);
    return json({ password: e.password });
  } catch { return json({ error: "redis_error" }, 502); }
}
