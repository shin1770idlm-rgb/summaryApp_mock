import { VENDOR_MAX, VendorRec, checkVendor, vendorKey } from "@/lib/vendors";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { readIngredients } from "@/lib/server/ingredients";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { VEND, VEND_IGNORE, readVendors, syncDailyVendors } from "@/lib/server/vendors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 業者の一覧（本部のみ）。suggest：食材管理にあって、まだ業者一覧にない業者名（追加の候補） */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try {
    await syncDailyVendors().catch(() => 0); // 日計表に入力がある取引先を自動で追加
    const [vendors, ings] = await Promise.all([readVendors(), readIngredients().catch(() => [])]);
    const have = new Set(vendors.map((v) => vendorKey(v.name)));
    const suggest = [...new Set(ings.map((g) => g.vendor.trim()).filter((n) => n && !have.has(vendorKey(n))))].sort((a, b) => a.localeCompare(b, "ja"));
    return json({ vendors, suggest });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 業者の追加（本部のみ）。同じ業者名（表記ゆれを除いて同じ）は追加できない */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const r = checkVendor(await readJson(req));
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    const list = await readVendors();
    if (list.length >= VENDOR_MAX) return json({ error: "invalid", errors: { name: `取引先は${VENDOR_MAX}件まで登録できます。` } }, 400);
    const dup = list.find((v) => vendorKey(v.name) === vendorKey(r.value.name));
    if (dup) return json({ error: "invalid", errors: { name: `「${dup.name}」がすでに登録されています。` } }, 409);
    const n = (await redis(["INCR", VEND + ":seq"])) as number, now = Date.now();
    const v: VendorRec = { id: "v" + n, ...r.value, createdAt: now, updatedAt: now };
    await redis(["HSET", VEND, v.id, JSON.stringify(v)]);
    await redis(["SREM", VEND_IGNORE, vendorKey(v.name)]); // 手で追加したら、自動追加しない名前から外す
    await auditReq(req, "取引先を追加", v.name);
    return json({ ok: true, vendor: v }, 201);
  } catch { return json({ error: "redis_error" }, 502); }
}
