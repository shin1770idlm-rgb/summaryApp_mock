import { VENDOR_MAX, VendorRec, checkVendor, vendorKey } from "@/lib/vendors";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { VEND, VEND_IGNORE, readVendors, syncDailyVendors } from "@/lib/server/vendors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 取引先の一覧（本部のみ） */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try {
    await syncDailyVendors().catch(() => 0); // 日計表に入力がある取引先を自動で追加
    return json({ vendors: await readVendors() });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 業者の追加（本部のみ）。同じ業者名（表記ゆれを除いて同じ）は追加できない */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = (await readJson(req)) as Record<string, unknown> | null;
  const r = checkVendor(b);
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    const list = await readVendors();
    if (list.length >= VENDOR_MAX) return json({ error: "invalid", errors: { name: `取引先は${VENDOR_MAX}件まで登録できます。` } }, 400);
    const dup = list.find((v) => vendorKey(v.name) === vendorKey(r.value.name));
    if (dup) return json({ error: "invalid", errors: { name: `「${dup.name}」がすでに登録されています。` } }, 409);
    const n = (await redis(["INCR", VEND + ":seq"])) as number, now = Date.now();
    // pending：経理管理で一覧にない取引先を登録したとき、名前だけで「情報の入力待ち」として追加する（src はどこで登録したか）
    const src = b?.pending === true ? (typeof b.src === "string" ? b.src.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80) : "") || "経理管理で登録" : "";
    const v: VendorRec = { id: "v" + n, ...r.value, createdAt: now, updatedAt: now, ...(src ? { auto: { src, at: now } } : {}) };
    await redis(["HSET", VEND, v.id, JSON.stringify(v)]);
    await redis(["SREM", VEND_IGNORE, vendorKey(v.name)]); // 手で追加したら、自動追加しない名前から外す
    await auditReq(req, "取引先を追加", v.name);
    return json({ ok: true, vendor: v }, 201);
  } catch { return json({ error: "redis_error" }, 502); }
}
