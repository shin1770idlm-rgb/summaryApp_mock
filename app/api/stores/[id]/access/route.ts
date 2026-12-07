import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { hashPassword } from "@/lib/server/password";
import { canManage, storeRole } from "@/lib/server/session";
import { clashes, getStore, updateStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * パスワードの変更（本部・店長のみ）。
 * kind: "manager"（店長用） / "staff"（スタッフ用。空文字ならスタッフのログインを止める）
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  if (!canManage(storeRole(req, id))) return json({ error: "forbidden" }, 403);
  const b = await readJson(req);
  const kind = b?.kind;
  const pw = typeof b?.password === "string" ? b.password : "";
  if (kind !== "manager" && kind !== "staff") return json({ error: "bad_request" }, 400);
  const off = kind === "staff" && pw === "";
  if (!off && (pw.length < 6 || pw.length > 100)) return json({ error: "bad_password" }, 400);
  try {
    const cur = await getStore(id);
    if (!cur) return json({ error: "not_found" }, 404);
    if (clashes(cur, kind, pw)) return json({ error: "same_password" }, 400);
    const ok = await updateStore(id, kind === "manager" ? { pass: hashPassword(pw) } : { staffPass: off ? "" : hashPassword(pw) });
    return ok ? json({ ok: true }) : json({ error: "not_found" }, 404);
  } catch { return json({ error: "redis_error" }, 502); }
}
