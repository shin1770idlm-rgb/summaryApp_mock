import type { VendorRec } from "@/lib/vendors";
import { redis } from "./redis";
import { P } from "./stores";

/** 業者一覧（会社共通）：業者ごとに1つのフィールド（ハッシュ）に保存する。本部だけが見る・変える */
export const VEND = P + "vendors";
const coll = new Intl.Collator("ja", { numeric: true, sensitivity: "base" });

export async function readVendors(): Promise<VendorRec[]> {
  const raw = await redis(["HGETALL", VEND]);
  const vals: string[] = Array.isArray(raw) ? raw.filter((_, i) => i % 2 === 1).map(String) : Object.values((raw ?? {}) as Record<string, string>);
  return vals.map((v) => JSON.parse(v) as VendorRec).sort((a, b) => coll.compare(a.name, b.name));
}
