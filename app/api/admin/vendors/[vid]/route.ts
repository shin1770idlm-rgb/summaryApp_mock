import { VendorRec, checkVendor, vendorKey } from "@/lib/vendors";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { VEND, VEND_IGNORE, readVendors } from "@/lib/server/vendors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const ID = /^v\d{1,9}$/;

/** 業者の変更（本部のみ） */
export async function PUT(req: Request, { params }: { params: Promise<{ vid: string }> }) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { vid } = await params;
  if (!ID.test(vid)) return json({ error: "not_found" }, 404);
  const r = checkVendor(await readJson(req));
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    const list = await readVendors();
    const cur = list.find((v) => v.id === vid);
    if (!cur) return json({ error: "not_found" }, 404);
    const dup = list.find((v) => v.id !== vid && vendorKey(v.name) === vendorKey(r.value.name));
    if (dup) return json({ error: "invalid", errors: { name: `「${dup.name}」がすでに登録されています。` } }, 409);
    const next: VendorRec = { ...cur, ...r.value, updatedAt: Date.now(), ...(cur.auto ? { auto: { ...cur.auto, done: true } } : {}) }; // 自動で追加した取引先は、保存したら「情報の入力済み」
    await redis(["HSET", VEND, vid, JSON.stringify(next)]);
    await auditReq(req, "取引先を変更", cur.name === next.name ? next.name : `${cur.name} → ${next.name}`);
    return json({ ok: true, vendor: next });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 業者の削除（本部のみ） */
export async function DELETE(req: Request, { params }: { params: Promise<{ vid: string }> }) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { vid } = await params;
  if (!ID.test(vid)) return json({ error: "not_found" }, 404);
  try {
    const raw = (await redis(["HGET", VEND, vid])) as string | null;
    if (!raw) return json({ error: "not_found" }, 404);
    const old = JSON.parse(raw) as VendorRec;
    await redis(["HDEL", VEND, vid]);
    if (old.auto) await redis(["SADD", VEND_IGNORE, vendorKey(old.name)]); // 自動で追加した取引先を消したら、もう自動では追加しない
    await auditReq(req, "取引先を削除", old.name);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}
