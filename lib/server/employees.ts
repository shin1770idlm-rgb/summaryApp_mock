import type { Employee } from "@/lib/employees";
import { redis } from "./redis";
import { P } from "./stores";

/** 社員の台帳：社員ごとに1つのフィールド（ハッシュ）に保存する。本部だけが読み書きできる */
export const EMP = P + "employees";

export async function readEmployees(): Promise<Employee[]> {
  const raw = await redis(["HGETALL", EMP]);
  const vals: string[] = Array.isArray(raw) ? raw.filter((_, i) => i % 2 === 1).map(String) : Object.values((raw ?? {}) as Record<string, string>);
  return vals.map((v) => JSON.parse(v) as Employee).sort((a, b) => a.createdAt - b.createdAt);
}
