import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { hashPassword } from "@/lib/server/password";
import { saveCred } from "@/lib/server/storecred";
import { bumpStore, isAdmin } from "@/lib/server/session";
import { auditReq } from "@/lib/server/audit";
import { StorePatch, clashes, getStore, parseStoreType, updateStore } from "@/lib/server/stores";
import { COMPANY_MAX, normCompany, parseFiscalEnd } from "@/lib/fiscal";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 店舗名・店長用パスワード・スタッフ用パスワード・区分（直営店／フランチャイズ）・非表示・運営会社・決算月の変更（本部のみ）。送られた項目だけ変える */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const { id } = await params;
  const b = await readJson(req);
  const patch: StorePatch = {};
  if (b?.company !== undefined) {
    if (typeof b.company !== "string") return json({ error: "bad_company" }, 400);
    const c = normCompany(b.company);
    if (!c || c.length > COMPANY_MAX) return json({ error: "bad_company" }, 400);
    patch.company = c;
  }
  if (b?.fiscalEnd !== undefined) {
    const f = parseFiscalEnd(b.fiscalEnd);
    if (!f) return json({ error: "bad_fiscal" }, 400);
    patch.fiscalEnd = f;
  }
  if (b?.hidden !== undefined) {
    if (typeof b.hidden !== "boolean") return json({ error: "bad_request" }, 400);
    patch.hidden = b.hidden;
  }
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
    await auditReq(req, "店舗を変更", `${id}${patch.name ? " 名前" : ""}${patch.pass ? " 店長用パスワード" : ""}${patch.staffPass !== undefined ? " スタッフ用パスワード" : ""}${patch.type ? ` 区分→${patch.type === "fc" ? "フランチャイズ" : "直営店"}` : ""}${patch.hidden === true ? " 非表示にした" : patch.hidden === false ? " 表示に戻した" : ""}${patch.company ? ` 運営会社→${patch.company}` : ""}${patch.fiscalEnd ? ` 決算月→${patch.fiscalEnd}月` : ""}`);
    return json({ ok: true });
  } catch { return json({ error: "redis_error" }, 502); }
}

/**
 * 店舗の削除はできない（データを残すため、本部の店舗一覧では「非表示」にする）。
 * 以前の画面などから DELETE が来ても、何も消さずに断る
 */
export async function DELETE() {
  return json({ error: "use_hide" }, 405);
}
