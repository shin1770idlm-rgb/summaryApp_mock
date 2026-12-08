import { checkTaxVendor } from "@/lib/tax";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { TAXV } from "@/lib/server/tax";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 取引先の税率・インボイスの設定を保存する（本部のみ）。{ key: "cf:ビックエー", rate: 8 | 10 | null, inv: boolean } */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const v = checkTaxVendor(await readJson(req));
  if (!v) return json({ error: "bad_request" }, 400);
  try {
    // 件数の上限（1000件）。すでにある取引先の変更はいつでもできる
    const [n, has] = (await Promise.all([redis(["HLEN", TAXV]), redis(["HEXISTS", TAXV, v.key])])) as [number, number];
    if (!has && n >= 1000) return json({ error: "too_many" }, 400);
    await redis(["HSET", TAXV, v.key, JSON.stringify(v.value)]); return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}
