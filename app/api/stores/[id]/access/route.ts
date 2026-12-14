import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { hashPassword } from "@/lib/server/password";
import { bumpStore, canManage, readSession, renew, revoke, sessionCookie, storeRole } from "@/lib/server/session";
import { clashes, getStore, updateStore } from "@/lib/server/stores";
import { auditReq } from "@/lib/server/audit";
import { saveCred } from "@/lib/server/storecred";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * パスワードの変更（本部・店長のみ）。変えると、その店舗のほかの人のログインはすべて無効になる。
 * kind: "manager"（店長用） / "staff"（スタッフ用。空文字ならスタッフのログインを止める）
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  const { id } = await params;
  if (!canManage((await storeRole(req, id)))) return json({ error: "forbidden" }, 403);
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
    if (!ok) return json({ error: "not_found" }, 404);
    await saveCred(id, kind === "manager" ? { pass: pw } : { staffPass: off ? "" : pw }).catch(() => {}); // 本部のパスワード管理の控えも新しくする
    // パスワードを変えたら、この店舗のほかのログイン（店長・スタッフ）をすべて無効にする。変えた本人は新しい Cookie でそのまま使える
    const old = await readSession(req);
    const gen = await bumpStore(id);
    await auditReq(req, kind === "manager" ? "店長用パスワードを変更" : off ? "スタッフのログインを停止" : "スタッフ用パスワードを変更", id, id);
    await revoke(old);
    const sess = renew(old);
    if (sess.stores?.[id] || sess.staff?.[id]) (sess.g ??= {})[id] = gen;
    return json({ ok: true }, 200, [sessionCookie(sess)]);
  } catch { return json({ error: "redis_error" }, 502); }
}
