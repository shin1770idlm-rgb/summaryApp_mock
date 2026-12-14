import type { PayExtra } from "@/lib/employees";
import { decrypt, encrypt } from "./crypto";
import { redis } from "./redis";
import { P } from "./stores";

/**
 * 月ごとの給与計算の、登録手当以外の支給（インセンティブなど）。
 * 月ごとのハッシュ nikkei:v1:payextra:<YYYY-MM> に、社員IDごとに暗号化して保存する（本部だけが読み書きできる）
 */
export const extraKey = (month: string) => `${P}payextra:${month}`;

export async function readExtras(month: string): Promise<Record<string, PayExtra[]>> {
  const raw = await redis(["HGETALL", extraKey(month)]);
  const pairs: [string, string][] = Array.isArray(raw)
    ? raw.flatMap((x, i) => (i % 2 === 0 ? [[String(x), String(raw[i + 1])] as [string, string]] : []))
    : Object.entries((raw ?? {}) as Record<string, string>);
  const out: Record<string, PayExtra[]> = {};
  for (const [k, v] of pairs) { try { out[k] = JSON.parse(decrypt(v)) as PayExtra[]; } catch { /* 読めないものは飛ばす */ } }
  return out;
}
export async function writeExtras(month: string, eid: string, items: PayExtra[]) {
  if (!items.length) await redis(["HDEL", extraKey(month), eid]);
  else await redis(["HSET", extraKey(month), eid, encrypt(JSON.stringify(items))]);
}
