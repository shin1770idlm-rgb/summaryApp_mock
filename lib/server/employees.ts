import type { AllowanceType, Employee } from "@/lib/employees";
import { redis } from "./redis";
import { P } from "./stores";

/** 社員の台帳：社員ごとに1つのフィールド（ハッシュ）に保存する。本部だけが読み書きできる */
export const EMP = P + "employees";

export async function readEmployees(): Promise<Employee[]> {
  const raw = await redis(["HGETALL", EMP]);
  const vals: string[] = Array.isArray(raw) ? raw.filter((_, i) => i % 2 === 1).map(String) : Object.values((raw ?? {}) as Record<string, string>);
  return vals.map((v) => JSON.parse(v) as Employee).sort((a, b) => a.createdAt - b.createdAt);
}

/** 用意している手当（会社共通。並び順のまま保存する） */
export const ALLOW_TYPES = P + "allowtypes";
export async function readAllowanceTypes(): Promise<AllowanceType[]> {
  const raw = (await redis(["GET", ALLOW_TYPES])) as string | null;
  try { const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v : []; } catch { return []; }
}
