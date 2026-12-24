import { VAULT_MAX, VaultEntry, checkEntry, toPublic } from "@/lib/vault";
import { auditReq, auditView } from "@/lib/server/audit";
import { later } from "@/lib/server/later";
import { dataKeyFromEnv } from "@/lib/server/crypto";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { listStores } from "@/lib/server/stores";
import { readCreds } from "@/lib/server/storecred";
import { HQ, hqVaultGuard, readEntries, vaultKey, vaultSeq, writeEntry } from "@/lib/server/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 本部のパスワード管理（ロック解除中の本部だけ）：
 * - entries：本部で登録したもの（店舗には出さない）
 * - stores：各店舗で登録したものの一覧（本部では見るだけ。変更は各店舗の画面で）
 * - logins：各店舗の店舗管理画面のログイン情報（店舗ID・店長用／スタッフ用パスワードの控えがあるか）。パスワードそのものは返さない
 * どちらもパスワードそのものは返さない（表示・コピーのときに1件ずつ取り出す）
 */
export async function GET(req: Request) {
  const g = await hqVaultGuard(req);
  if (g instanceof Response) return g;
  try {
    const stores = await listStores();
    const [creds, hq, ...per] = await Promise.all([readCreds(), readEntries(HQ), ...stores.map((s) => readEntries(s.id))]);
    later(() => auditView(req, "パスワード管理（本部・全店舗の一覧）")); // 記録は返したあとで（待たせない）。同じ人は30分に1回だけ記録
    return json({
      entries: hq.map(toPublic),
      stores: stores.map((s, i) => ({ id: s.id, name: s.name, entries: per[i].map(toPublic) })),
      // staff："known"（控えあり）／"off"（スタッフのログイン停止中）／"unknown"（控えがない）
      logins: stores.map((s) => {
        const c = creds[s.id];
        return { id: s.id, name: s.name, pass: !!c?.pass, staff: c?.staffPass ? "known" : !s.hasStaff ? "off" : "unknown", at: c?.at ?? 0 };
      }),
      ttl: g.ttl, dataKey: dataKeyFromEnv(),
    });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 本部のパスワードの追加（ロック解除中の本部だけ）。店舗には反映しない */
export async function POST(req: Request) {
  const g = await hqVaultGuard(req);
  if (g instanceof Response) return g;
  const r = checkEntry(await readJson(req));
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    if (((await redis(["HLEN", vaultKey(HQ)])) as number) >= VAULT_MAX) return json({ error: "invalid", errors: { service: `${VAULT_MAX}件まで登録できます。` } }, 400);
    const n = (await redis(["INCR", vaultSeq(HQ)])) as number, now = Date.now();
    const e: VaultEntry = { id: "e" + n, password: "", ...r.value, createdAt: now, updatedAt: now };
    await writeEntry(HQ, e);
    await auditReq(req, "パスワード管理（本部）：追加", e.service);
    return json({ ok: true, entry: toPublic(e) }, 201);
  } catch { return json({ error: "redis_error" }, 502); }
}
