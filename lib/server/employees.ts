import type { AllowanceType, Employee } from "@/lib/employees";
import { decrypt, encrypt, needsReencrypt } from "./crypto";
import { pipeline, redis } from "./redis";
import { P } from "./stores";

/** 社員の台帳：社員ごとに1つのフィールド（ハッシュ）に、暗号化して保存する（lib/server/crypto.ts）。本部だけが読み書きできる */
export const EMP = P + "employees";
export const encodeEmp = (e: Employee) => encrypt(JSON.stringify(e));
export const decodeEmp = (v: string) => JSON.parse(decrypt(v)) as Employee;
/** 1人を読む（いなければ null） */
export async function readEmployee(eid: string): Promise<Employee | null> {
  const v = (await redis(["HGET", EMP, eid])) as string | null;
  return v ? decodeEmp(v) : null;
}
export async function writeEmployee(e: Employee): Promise<void> { await redis(["HSET", EMP, e.id, encodeEmp(e)]); }

export async function readEmployees(): Promise<Employee[]> {
  const raw = await redis(["HGETALL", EMP]);
  const pairs: [string, string][] = Array.isArray(raw)
    ? raw.flatMap((x, i) => (i % 2 === 0 ? [[String(x), String(raw[i + 1])] as [string, string]] : []))
    : Object.entries((raw ?? {}) as Record<string, string>);
  const list = pairs.map(([, v]) => decodeEmp(v));
  // 暗号化していない、または以前の鍵で暗号化している社員は、今の鍵で保存し直す
  const old = pairs.filter(([, v]) => needsReencrypt(v));
  if (old.length) await pipeline(old.map(([k, v]) => ["HSET", EMP, k, encrypt(decrypt(v))])).catch(() => {});
  return list.sort((a, b) => a.createdAt - b.createdAt);
}

/** 用意している手当（会社共通。並び順のまま保存する） */
export const ALLOW_TYPES = P + "allowtypes";
export async function readAllowanceTypes(): Promise<AllowanceType[]> {
  const raw = (await redis(["GET", ALLOW_TYPES])) as string | null;
  try { const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v : []; } catch { return []; }
}
