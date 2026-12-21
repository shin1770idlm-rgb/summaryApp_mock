import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { storeRole } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";
import { readVendors } from "@/lib/server/vendors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 業者一覧（本部が登録した、会社共通の業者）を店舗で見る。この店舗にログインしていれば（スタッフも）読める。変更は本部だけ */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  try {
    const role = await storeRole(req, id);
    if (!role || !(await getStore(id))) return json({ error: "unauthorized" }, 401);
    // 店舗には連絡先だけを渡す（支払い・振込先・登録番号・作成日時などは渡さない）
    const vendors = (await readVendors()).map(({ id: vid, name, contact, phone, contactPhone, note }) => ({ id: vid, name, contact, phone, contactPhone, note }));
    return json({ vendors, role });
  } catch { return json({ error: "redis_error" }, 502); }
}
