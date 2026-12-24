import type { PayEdit, PayExtra, PayReg } from "@/lib/employees";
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

/** その月の手当・備考の変更（社員IDごと。暗号化して保存） nikkei:v1:payedit:<YYYY-MM> */
export const editKey = (month: string) => `${P}payedit:${month}`;
export async function readEdits(month: string): Promise<Record<string, PayEdit>> {
  return editsFrom(await redis(["HGETALL", editKey(month)]));
}
export function editsFrom(raw: unknown): Record<string, PayEdit> {
  const pairs: [string, string][] = Array.isArray(raw)
    ? raw.flatMap((x, i) => (i % 2 === 0 ? [[String(x), String(raw[i + 1])] as [string, string]] : []))
    : Object.entries((raw ?? {}) as Record<string, string>);
  const out: Record<string, PayEdit> = {};
  for (const [k, v] of pairs) { try { out[k] = JSON.parse(decrypt(v)) as PayEdit; } catch { /* 読めないものは飛ばす */ } }
  return out;
}
export async function writeEdit(month: string, eid: string, ed: PayEdit) {
  if (!ed.allow && !ed.commute && !ed.note) await redis(["HDEL", editKey(month), eid]);
  else await redis(["HSET", editKey(month), eid, encrypt(JSON.stringify(ed))]);
}
/** 月単位で登録した給与（その月の全社員分。暗号化して保存） nikkei:v1:payreg:<YYYY-MM> */
export const regKey = (month: string) => `${P}payreg:${month}`;
export async function readReg(month: string): Promise<PayReg | null> {
  const raw = (await redis(["GET", regKey(month)])) as string | null;
  if (!raw) return null;
  try { return JSON.parse(decrypt(raw)) as PayReg; } catch { return null; }
}
export async function writeReg(reg: PayReg) { await redis(["SET", regKey(reg.month), encrypt(JSON.stringify(reg))]); }
