import { TaxVendor } from "@/lib/tax";
import { redis } from "./redis";
import { P } from "./stores";

/** 税理士提出シートの、取引先ごとの税率・インボイスの設定（会社共通。キーは「分類:取引先名」） */
export const TAXV = P + "taxvendors";
export async function readTaxVendors(): Promise<Record<string, TaxVendor>> {
  const raw = await redis(["HGETALL", TAXV]);
  const out: Record<string, TaxVendor> = {};
  if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = JSON.parse(String(raw[i + 1]));
  else Object.entries((raw ?? {}) as Record<string, string>).forEach(([k, v]) => (out[k] = JSON.parse(v)));
  return out;
}
