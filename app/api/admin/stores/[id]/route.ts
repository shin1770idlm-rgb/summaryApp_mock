import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { hashPassword } from "@/lib/server/password";
import { saveCred } from "@/lib/server/storecred";
import { bumpStore, isAdmin } from "@/lib/server/session";
import { auditReq } from "@/lib/server/audit";
import { StoreRec, clashes, deleteStore, getStore, parseStoreType, updateStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 店舗名・店長用パスワード・スタッフ用パスワード・区分（直営店／フランチャイズ）の変更（本部のみ）。送られた項目だけ変える */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { id } = await params;
  const b = await readJson(req);
  const patch: Partial<Pick<StoreRec, "name" | "pass" | "staffPass" | "type">> = {};
  if (b?.type !== undefined) {
    const t = parseStoreType(b.type);
    if (!t) return json({ error: "bad_type" }, 400);
    patch.type = t;
  }
  if (typeof b?.name === "string") {
    const n = b.name.trim();
    if (!n || n.length > 40) return json({ error: "bad_name" }, 400);
    patch.name = n;
  }
  if (typeof b?.password === "string" && b.password !== "") {
    if (b.password.length < 6 || b.password.length > 100) return json({ error: "bad_password" }, 400);
    patch.pass = hashPassword(b.password);
  }
  if (typeof b?.staffPassword === "string") {
    if (b.staffPassword !== "" && (b.staffPassword.length < 6 || b.staffPassword.length > 100)) return json({ error: "bad_password" }, 400);
    patch.staffPass = b.staffPassword === "" ? "" : hashPassword(b.staffPassword);
  }
  if (!Object.keys(patch).length) return json({ error: "bad_request" }, 400);
  try {
    const cur = await getStore(id);
    if (!cur) return json({ error: "not_found" }, 404);
    if (typeof b?.password === "string" && b.password && (clashes(cur, "manager", b.password) || b.password === b?.staffPassword)) return json({ error: "same_password" }, 400);
    if (typeof b?.staffPassword === "string" && clashes(cur, "staff", b.staffPassword) && !(typeof b?.password === "string" && b.password)) return json({ error: "same_password" }, 400);
    if (!(await updateStore(id, patch))) return json({ error: "not_found" }, 404);
    if (patch.pass !== undefined || patch.staffPass !== undefined) {
      await bumpStore(id); // パスワードを変えたら、その店舗のログインをすべて無効にする
      // 本部のパスワード管理の、ログイン情報の控えも新しくする
      await saveCred(id, { ...(patch.pass !== undefined ? { pass: b!.password as string } : {}), ...(patch.staffPass !== undefined ? { staffPass: b!.staffPassword as string } : {}) }).catch(() => {});
    }
    await auditReq(req, "店舗を変更", `${id}${patch.name ? " 名前" : ""}${patch.pass ? " 店長用パスワード" : ""}${patch.staffPass !== undefined ? " スタッフ用パスワード" : ""}${patch.type ? ` 区分→${patch.type === "fc" ? "フランチャイズ" : "直営店"}` : ""}`);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}

/** 店舗の削除（本部のみ）。その店舗の日計表データも消える */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { id } = await params;
  try {
    if (!(await getStore(id))) return json({ error: "not_found" }, 404);
    await deleteStore(id);
    await bumpStore(id); // 同じIDで作り直しても、前のログインは使えないようにする
    await auditReq(req, "店舗を削除", id);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}
