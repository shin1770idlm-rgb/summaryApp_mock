import { createHash } from "crypto";
import type { VaultEntry } from "@/lib/vault";
import { decrypt, encrypt, needsReencrypt } from "./crypto";
import { configError } from "./guard";
import { json } from "./http";
import { pipeline, redis } from "./redis";
import { Role, canManage, readSession, storeRole } from "./session";
import { P, dataBase, getStore } from "./stores";

/**
 * パスワード管理の保存（店舗ごと）。1件ずつ、内容をまるごと AES-256-GCM で暗号化して Redis のハッシュに入れる。
 * 見る・変えるには「ロック解除」が必要：店長は店長用パスワード、本部は管理者コードをもう一度入れる。
 * ロック解除はログイン（sid）と店舗ごとに、UNLOCK_TTL 秒だけ有効（Redis に期限つきで記録）
 * 本部の業者・パスワード画面では、本部のパスワード（scope = HQ）と、全店舗のパスワードの一覧を、管理者コードでのロック解除のあとに扱う
 */
/** 本部のパスワード管理（本部だけが使う。店舗には出さない）の保存先を表す scope。店舗IDには "@" が使えないので重ならない */
export const HQ = "@hq";
export const vaultKey = (id: string) => (id === HQ ? P + "hq:vault" : dataBase(id) + "vault");
export const vaultSeq = (id: string) => (id === HQ ? P + "hq:vault:seq" : dataBase(id) + "vault:seq");
const sidHash = (sid: string) => createHash("sha256").update("vault:" + sid).digest("hex").slice(0, 32);
export const unlockKey = (sid: string, id: string) => `${P}vault:unlock:${sidHash(sid)}:${id}`;
export const sidTag = (sid: string) => sidHash(sid).slice(0, 16);

export async function readEntries(id: string): Promise<VaultEntry[]> {
  const raw = await redis(["HGETALL", vaultKey(id)]);
  const pairs: [string, string][] = Array.isArray(raw)
    ? raw.flatMap((x, i) => (i % 2 === 0 ? [[String(x), String(raw[i + 1])] as [string, string]] : []))
    : Object.entries((raw ?? {}) as Record<string, string>).map(([k, v]) => [k, String(v)]);
  const out: VaultEntry[] = [], again: string[][] = [];
  pairs.forEach(([k, v]) => {
    try {
      const e = JSON.parse(decrypt(v)) as VaultEntry;
      out.push(e);
      if (needsReencrypt(v)) again.push(["HSET", vaultKey(id), k, encrypt(JSON.stringify(e))]); // 以前の鍵・暗号化前の形は、今の鍵で保存し直す
    } catch { /* 読めない（鍵が変わった）ものは出さない */ }
  });
  if (again.length) await pipeline(again).catch(() => {});
  return out.sort((a, b) => a.service.localeCompare(b.service, "ja"));
}
export async function readEntry(id: string, eid: string): Promise<VaultEntry | null> {
  const v = (await redis(["HGET", vaultKey(id), eid])) as string | null;
  if (!v) return null;
  try { return JSON.parse(decrypt(v)) as VaultEntry; } catch { return null; }
}
export const writeEntry = (id: string, e: VaultEntry) => redis(["HSET", vaultKey(id), e.id, encrypt(JSON.stringify(e))]);

export type VaultCtx = { id: string; name: string; role: Role; sid: string; ttl: number };
/**
 * パスワード管理の入口の確認：設定・ログイン・役割（店長・本部だけ。スタッフは 403）・店舗。
 * needUnlock なら、ロック解除していなければ 423（locked）
 */
export async function vaultGuard(req: Request, params: Promise<{ id: string }>, needUnlock = true): Promise<Response | VaultCtx> {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return json({ error: "unauthorized" }, 401);
  try {
    const [s, role] = await Promise.all([readSession(req), storeRole(req, id)]);
    if (!role || !s.sid) return json({ error: "unauthorized" }, 401);
    if (!canManage(role)) return json({ error: "forbidden" }, 403);
    const st = await getStore(id);
    if (!st) return json({ error: "unauthorized" }, 401);
    const ttl = Number(await redis(["TTL", unlockKey(s.sid, id)])) || 0;
    if (needUnlock && ttl <= 0) return json({ error: "locked" }, 423);
    return { id, name: st.name, role, sid: s.sid, ttl: Math.max(0, ttl) };
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 本部の業者・パスワード画面の入口の確認：本部としてログインしていること。needUnlock なら、本部のロック解除（scope = HQ）が必要 */
export async function hqVaultGuard(req: Request, needUnlock = true): Promise<Response | { sid: string; ttl: number }> {
  const e = configError();
  if (e) return e;
  try {
    const s = await readSession(req);
    if (!s.admin || !s.sid) return json({ error: "unauthorized" }, 401);
    const ttl = Number(await redis(["TTL", unlockKey(s.sid, HQ)])) || 0;
    if (needUnlock && ttl <= 0) return json({ error: "locked" }, 423);
    return { sid: s.sid, ttl: Math.max(0, ttl) };
  } catch { return json({ error: "redis_error" }, 502); }
}
