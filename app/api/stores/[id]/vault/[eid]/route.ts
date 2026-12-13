import { checkEntry, toPublic } from "@/lib/vault";
import { auditReq } from "@/lib/server/audit";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { readEntry, vaultGuard, vaultKey, writeEntry } from "@/lib/server/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string; eid: string }> };
const EID = /^e\d{1,9}$/;

/** 変更（ロック解除中の店長・本部）。password を送らなければ、今のパスワードのまま */
export async function PUT(req: Request, { params }: Ctx) {
  const g = await vaultGuard(req, params);
  if (g instanceof Response) return g;
  const { eid } = await params;
  if (!EID.test(eid)) return json({ error: "not_found" }, 404);
  const b = await readJson(req);
  const r = checkEntry(b, { keepPw: b?.password === undefined || b?.password === null });
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    const cur = await readEntry(g.id, eid);
    if (!cur) return json({ error: "not_found" }, 404);
    const next = { ...cur, ...r.value, updatedAt: Date.now() };
    await writeEntry(g.id, next);
    await auditReq(req, "パスワード管理：変更", `${next.service}${r.value.password !== undefined ? "（パスワードを変更）" : ""}`, g.id);
    return json({ ok: true, entry: toPublic(next) });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 削除（ロック解除中の店長・本部） */
export async function DELETE(req: Request, { params }: Ctx) {
  const g = await vaultGuard(req, params);
  if (g instanceof Response) return g;
  const { eid } = await params;
  if (!EID.test(eid)) return json({ error: "not_found" }, 404);
  try {
    const cur = await readEntry(g.id, eid);
    if (!cur) return json({ error: "not_found" }, 404);
    await redis(["HDEL", vaultKey(g.id), eid]);
    await auditReq(req, "パスワード管理：削除", cur.service, g.id);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}
