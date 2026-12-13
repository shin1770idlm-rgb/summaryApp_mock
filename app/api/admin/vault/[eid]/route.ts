import { checkEntry, toPublic } from "@/lib/vault";
import { auditReq } from "@/lib/server/audit";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { HQ, hqVaultGuard, readEntry, vaultKey, writeEntry } from "@/lib/server/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ eid: string }> };
const EID = /^e\d{1,9}$/;

/** 本部のパスワードの変更（ロック解除中の本部だけ）。password を送らなければ、今のパスワードのまま。店舗のものはここでは変えない */
export async function PUT(req: Request, { params }: Ctx) {
  const g = await hqVaultGuard(req);
  if (g instanceof Response) return g;
  const { eid } = await params;
  if (!EID.test(eid)) return json({ error: "not_found" }, 404);
  const b = await readJson(req);
  const r = checkEntry(b, { keepPw: b?.password === undefined || b?.password === null });
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    const cur = await readEntry(HQ, eid);
    if (!cur) return json({ error: "not_found" }, 404);
    const next = { ...cur, ...r.value, updatedAt: Date.now() };
    await writeEntry(HQ, next);
    await auditReq(req, "パスワード管理（本部）：変更", `${next.service}${r.value.password !== undefined ? "（パスワードを変更）" : ""}`);
    return json({ ok: true, entry: toPublic(next) });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 本部のパスワードの削除（ロック解除中の本部だけ） */
export async function DELETE(req: Request, { params }: Ctx) {
  const g = await hqVaultGuard(req);
  if (g instanceof Response) return g;
  const { eid } = await params;
  if (!EID.test(eid)) return json({ error: "not_found" }, 404);
  try {
    const cur = await readEntry(HQ, eid);
    if (!cur) return json({ error: "not_found" }, 404);
    await redis(["HDEL", vaultKey(HQ), eid]);
    await auditReq(req, "パスワード管理（本部）：削除", cur.service);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}
