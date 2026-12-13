import { VAULT_MAX, VaultEntry, checkEntry, toPublic } from "@/lib/vault";
import { auditReq } from "@/lib/server/audit";
import { dataKeyFromEnv } from "@/lib/server/crypto";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { readEntries, vaultGuard, vaultKey, vaultSeq, writeEntry } from "@/lib/server/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** パスワード管理の一覧（ロック解除中の店長・本部）。パスワードそのものは返さない */
export async function GET(req: Request, { params }: Ctx) {
  const g = await vaultGuard(req, params);
  if (g instanceof Response) return g;
  try {
    const list = await readEntries(g.id);
    return json({ entries: list.map(toPublic), ttl: g.ttl, dataKey: dataKeyFromEnv() });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 追加（ロック解除中の店長・本部） */
export async function POST(req: Request, { params }: Ctx) {
  const g = await vaultGuard(req, params);
  if (g instanceof Response) return g;
  const r = checkEntry(await readJson(req));
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    if (((await redis(["HLEN", vaultKey(g.id)])) as number) >= VAULT_MAX) return json({ error: "invalid", errors: { service: `${VAULT_MAX}件まで登録できます。` } }, 400);
    const n = (await redis(["INCR", vaultSeq(g.id)])) as number, now = Date.now();
    const e: VaultEntry = { id: "e" + n, password: "", ...r.value, createdAt: now, updatedAt: now };
    await writeEntry(g.id, e);
    await auditReq(req, "パスワード管理：追加", e.service, g.id); // 値は記録しない
    return json({ ok: true, entry: toPublic(e) }, 201);
  } catch { return json({ error: "redis_error" }, 502); }
}
