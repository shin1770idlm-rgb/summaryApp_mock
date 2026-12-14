import { decrypt, encrypt } from "./crypto";
import { redis } from "./redis";
import { P } from "./stores";

/**
 * 店舗のログイン情報（店長用・スタッフ用パスワード）の控え。本部のパスワード管理で見せるためのもの。
 * ログインの確認には使わない（ログインは今までどおりハッシュで確かめる）。
 * 本部が店舗を追加したとき・パスワードを変えたとき（本部・店長のどちらが変えても）に、店舗ごとに暗号化して保存する。
 * pass／staffPass：平文（暗号化して保存）。staffPass が "" ならスタッフのログインは停止中。undefined は控えがない
 */
export const CRED = P + "hq:storecred";
export type StoreCred = { pass?: string; staffPass?: string; at: number };

export async function readCreds(): Promise<Record<string, StoreCred>> {
  const raw = await redis(["HGETALL", CRED]);
  const pairs: [string, string][] = Array.isArray(raw)
    ? raw.flatMap((x, i) => (i % 2 === 0 ? [[String(x), String(raw[i + 1])] as [string, string]] : []))
    : Object.entries((raw ?? {}) as Record<string, string>).map(([k, v]) => [k, String(v)]);
  const out: Record<string, StoreCred> = {};
  pairs.forEach(([k, v]) => { try { out[k] = JSON.parse(decrypt(v)) as StoreCred; } catch { /* 読めないものは控えなし */ } });
  return out;
}
export async function readCred(id: string): Promise<StoreCred | null> {
  const v = (await redis(["HGET", CRED, id])) as string | null;
  if (!v) return null;
  try { return JSON.parse(decrypt(v)) as StoreCred; } catch { return null; }
}
/** 控えを更新する（渡した項目だけ。staffPass に "" を渡すと停止中にする） */
export async function saveCred(id: string, patch: { pass?: string; staffPass?: string }) {
  const cur = (await readCred(id)) ?? { at: 0 };
  const next: StoreCred = { ...cur, ...patch, at: Date.now() };
  await redis(["HSET", CRED, id, encrypt(JSON.stringify(next))]);
}
